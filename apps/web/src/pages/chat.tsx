import { useBackToClose } from "../lib/back";
import { PeopleYouMayKnow } from "../components/PeopleYouMayKnow";
import {
  ChatWallpaperLayer,
  WallpaperButton,
} from "../components/ChatWallpaper";
import { useWallpaper } from "../lib/wallpaper";
import { useCrop } from "../components/Cropper";
import {
  Fragment,
  type TouchEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import {
  Lightbox,
  inspectVideo,
  uploadWithProgress,
} from "../components/media";
import { useDownload } from "../components/Download";
import { compressVideo } from "../lib/compress-video";
import { VerifiedBadge } from "../components/VerifiedBadge";
import { PhotoViewer } from "../components/PhotoViewer";
import { AttachSheet } from "../components/AttachSheet";
import { type Story, SingleStoryViewer, fetchStory } from "./stories";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  type Timestamp,
  collection,
  doc,
  getCountFromServer,
  limit,
  onSnapshot,
  orderBy,
  query,
  where,
} from "firebase/firestore";
import {
  EXTRA_LIMITS,
  canModerate,
  myTowns,
  townShortName,
} from "@siwu/shared";
import { useNewLook } from "../lib/look";
import { useMe } from "../auth/AuthProvider";
import { api } from "../lib/api";
import { useTownInfo } from "../lib/towns";
import { db } from "../lib/firebase";
import { useProfileById } from "../lib/hooks";
import {
  EDIT_WINDOW_MS,
  MESSAGE_REACTIONS,
  answerMessageRequest,
  clearChat,
  deleteMessage,
  editMessage,
  markChatRead,
  openDm,
  reactToMessage,
  sendMessage,
  setTyping,
} from "../lib/ops";
import { activeLabel, isOnline } from "../lib/activity";
import { useFriendships } from "../lib/friends";
import {
  VoicePlayer,
  VoiceRecorder,
  canRecordVoice,
} from "../components/voice";
import { FriendActions } from "../components/FriendButton";
import { fetchProfile, searchPeople } from "../lib/queries";
import type { Profile } from "../lib/types";
import { friendlyError, preparePhoto, splitMessage } from "../lib/util";
import { Icon } from "../components/Icon";
import { Menu, type MenuItem } from "../components/Menu";
import { RichText } from "../components/PostCard";
import { ReportDialog } from "../components/ReportDialog";
import {
  StickerPicker,
  StickerView,
  reactionEmoji,
  useSaveSticker,
} from "../components/Stickers";
import { useToast } from "../components/Toast";
import {
  Avatar,
  Button,
  EmptyState,
  ErrorState,
  Modal,
  PageHeader,
  PageSpinner,
  TextArea,
  TextField,
} from "../components/ui";

interface Chat {
  id: string;
  type: "dm" | "room" | "group";
  members: string[];
  admins?: string[];
  name?: string;
  /** Group photo and "About" (set by a group admin). */
  photoUrl?: string | null;
  about?: string;
  townId?: string;
  lastMessage: {
    id: string;
    senderId: string;
    text: string;
    at: Date | null;
  } | null;
  updatedAt: Date | null;
  /** A message request to an official (no friendship): the official accepts or declines it. */
  request?: {
    from: string;
    status: "pending" | "accepted" | "declined";
  } | null;
  /** A private chat the Super Admin opened (no friendship needed): both sides can write. */
  byAdmin?: string;
}
interface Message {
  id: string;
  senderId: string;
  text: string;
  imageUrl: string | null;
  audioUrl?: string | null;
  audioSeconds?: number;
  replyTo?: { id: string; senderId: string; text: string };
  story?: { id: string; text: string; url: string | null };
  post?: {
    id: string;
    authorId: string;
    text: string;
    imageUrl: string | null;
  };
  sticker?: string;
  stickerUrl?: string;
  videoUrl?: string | null;
  videoPosterUrl?: string | null;
  /** Forwarded from another chat. */
  forwarded?: boolean;
  /** Set when the sender edited the text (shown as "edited"). */
  editedAt?: unknown;
  reactions?: Record<string, string>;
  status: "sent" | "deleted" | "removed";
  createdAt: Date | null;
}

interface Presence {
  uid: string;
  typingAt: Date | null;
  readAt: Date | null;
}

const toDate = (v: unknown) =>
  v && typeof (v as Timestamp).toDate === "function"
    ? (v as Timestamp).toDate()
    : null;
const ROOM_ORDER = ["all", "odomi", "mempeasem", "todzi", "adokor", "sokpo"];

function toChat(id: string, d: Record<string, unknown>): Chat {
  const lm = d.lastMessage as
    | (Omit<NonNullable<Chat["lastMessage"]>, "at"> & { at: unknown })
    | null;
  return {
    id,
    type: d.type as Chat["type"],
    members: (d.members as string[]) ?? [],
    admins: (d.admins as string[]) ?? [],
    name: d.name as string | undefined,
    photoUrl: (d.photoUrl as string | null | undefined) ?? null,
    about: (d.about as string | undefined) ?? "",
    townId: d.townId as string | undefined,
    lastMessage: lm ? { ...lm, at: toDate(lm.at) } : null,
    updatedAt: toDate(d.updatedAt),
    request: (d.request as Chat["request"]) ?? null,
    byAdmin: (d.byAdmin as string | undefined) || undefined,
  };
}

/** Live chats (rooms + my DMs) and read markers. */
export function useChats() {
  const { user, profile, role } = useMe();
  const roomIds = ["all", ...myTowns(profile.hometownId, role)]
    .map((t) => `room_${t}`)
    .join(",");
  const [rooms, setRooms] = useState<Chat[] | null>(null);
  const [dms, setDms] = useState<Chat[] | null>(null);
  const [reads, setReads] = useState<Record<string, Date | null>>({});
  const [cleared, setCleared] = useState<Record<string, Date | null>>({});
  const [error, setError] = useState<unknown>(null);
  useEffect(() => {
    // Only the rooms the member belongs to: All Akpafu and their hometown (Super Admins: every town).
    const ids = roomIds.split(",");
    const found = new Map<string, Chat>();
    const roomSubs = ids.map((id) =>
      onSnapshot(
        doc(db, "chats", id),
        (d) => {
          if (d.exists()) found.set(id, toChat(d.id, d.data()));
          else found.delete(id);
          setRooms(ids.filter((x) => found.has(x)).map((x) => found.get(x)!));
        },
        setError,
      ),
    );
    const u1 = () => roomSubs.forEach((u) => u());
    const u2 = onSnapshot(
      query(
        collection(db, "chats"),
        where("members", "array-contains", user.uid),
        orderBy("updatedAt", "desc"),
        limit(50),
      ),
      (s) => setDms(s.docs.map((d) => toChat(d.id, d.data()))),
      setError,
    );
    const u3 = onSnapshot(
      collection(db, "users", user.uid, "chatState"),
      (s) => {
        setReads(
          Object.fromEntries(
            s.docs.map((d) => [d.id, toDate(d.data().lastReadAt)]),
          ),
        );
        setCleared(
          Object.fromEntries(
            s.docs.map((d) => [d.id, toDate(d.data().clearedAt)]),
          ),
        );
      },
    );
    return () => {
      u1();
      u2();
      u3();
    };
  }, [user.uid, roomIds]);
  const isUnread = (c: Chat) =>
    !!c.lastMessage &&
    c.lastMessage.senderId !== user.uid &&
    (!reads[c.id] || (c.updatedAt?.getTime() ?? 0) > reads[c.id]!.getTime());
  // Chats I deleted stay hidden until someone writes again.
  const visibleDms =
    dms?.filter((c) => {
      const at = cleared[c.id];
      return (
        !at ||
        (c.lastMessage?.at ?? c.updatedAt ?? new Date()).getTime() >
          at.getTime()
      );
    }) ?? null;
  return { rooms, dms: visibleDms, error, isUnread, reads, cleared };
}

/** "4:32 PM" today, "Yesterday", weekday this week, else "24 Nov". */
function chatTime(d: Date | null | undefined): string {
  if (!d) return "";
  const now = new Date();
  const day = (x: Date) =>
    new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(now) - day(d)) / 86_400_000);
  if (diff === 0)
    return d.toLocaleTimeString(undefined, {
      hour: "numeric",
      minute: "2-digit",
    });
  if (diff === 1) return "Yesterday";
  if (diff < 7) return d.toLocaleDateString(undefined, { weekday: "long" });
  return d.toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

/** Date divider between messages: "Today", "Yesterday", "Monday" (this week), "12 December" or "12 December 2025". */
export function chatDay(d: Date, now: Date = new Date()): string {
  const day = (x: Date) =>
    new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(now) - day(d)) / 86_400_000);
  if (diff <= 0) return "Today";
  if (diff === 1) return "Yesterday";
  if (diff < 7) return d.toLocaleDateString(undefined, { weekday: "long" });
  return d.toLocaleDateString(undefined, {
    day: "numeric",
    month: "long",
    ...(d.getFullYear() !== now.getFullYear() ? { year: "numeric" } : {}),
  });
}

const dayKey = (d: Date | null) => {
  const x = d ?? new Date(); // a message still sending counts as today
  return `${x.getFullYear()}-${x.getMonth()}-${x.getDate()}`;
};

/** Whether the chat is scrolled (nearly) to the newest message. */
function nearBottom(): boolean {
  return (
    window.innerHeight + window.scrollY >=
    document.documentElement.scrollHeight - 160
  );
}

/** Number of new messages since you last opened the chat (shown in a blue bubble). */
function UnreadCount({
  chatId,
  since,
}: {
  chatId: string;
  since: Date | null | undefined;
}) {
  const q = useQuery({
    queryKey: ["unreadCount", chatId, since?.getTime() ?? 0],
    queryFn: async () => {
      const base = collection(db, "chats", chatId, "messages");
      const snap = await getCountFromServer(
        since
          ? query(base, where("createdAt", ">", since))
          : query(base, limit(99)),
      );
      return snap.data().count;
    },
    staleTime: 30_000,
  });
  const n = q.data ?? 0;
  return (
    <span
      className="flex h-6 min-w-6 shrink-0 items-center justify-center rounded-full bg-brand-600 px-1.5 text-xs font-bold text-white"
      aria-label={n ? `${n} unread` : "Unread"}
    >
      {n ? (n > 99 ? "99+" : n) : ""}
    </span>
  );
}

function RowShell({
  to,
  avatar,
  title,
  preview,
  time,
  unread,
  chatId,
  since,
}: {
  to: string;
  avatar: React.ReactNode;
  title: React.ReactNode;
  preview: string;
  time: Date | null | undefined;
  unread: boolean;
  chatId: string;
  since: Date | null | undefined;
}) {
  // Hold a chat (or right-click) for its menu, like WhatsApp: mark as read, delete chat.
  const [menu, setMenu] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  const held = useRef(false);
  return (
    <>
      <Link
        to={to}
        onPointerDown={() => {
          held.current = false;
          timer.current = window.setTimeout(() => {
            held.current = true;
            navigator.vibrate?.(10);
            setMenu(true);
          }, 500);
        }}
        onPointerUp={() => clearTimeout(timer.current)}
        onPointerLeave={() => clearTimeout(timer.current)}
        onPointerCancel={() => clearTimeout(timer.current)}
        onContextMenu={(e) => {
          e.preventDefault();
          setMenu(true);
        }}
        onClick={(e) => {
          if (held.current) {
            e.preventDefault();
            held.current = false;
          }
        }}
        className="flex select-none items-center gap-3 px-4 pt-3 [-webkit-touch-callout:none] hover:bg-sand-100"
      >
        {avatar}
        <span className="min-w-0 flex-1 border-b border-sand-200 pb-3">
          <span className="flex items-baseline justify-between gap-2">
            <span
              className={`truncate text-[16px] ${unread ? "font-black" : "font-bold"} text-gray-900`}
            >
              {title}
            </span>
            <span
              className={`shrink-0 text-xs ${unread ? "font-bold text-brand-600" : "text-gray-500"}`}
            >
              {chatTime(time)}
            </span>
          </span>
          <span className="mt-0.5 flex items-center justify-between gap-2">
            <span
              className={`truncate text-[15px] ${unread ? "font-semibold text-gray-900" : "text-gray-600"}`}
            >
              {preview}
            </span>
            {unread && <UnreadCount chatId={chatId} since={since} />}
          </span>
        </span>
      </Link>
      {menu && (
        <ChatRowMenu
          chatId={chatId}
          title={title}
          onClose={() => setMenu(false)}
        />
      )}
    </>
  );
}

function ChatRowMenu({
  chatId,
  title,
  onClose,
}: {
  chatId: string;
  title: React.ReactNode;
  onClose: () => void;
}) {
  const { user } = useMe();
  const toast = useToast();
  const [confirm, setConfirm] = useState(false);
  const room = chatId.startsWith("room_");
  const run = async (fn: () => Promise<void>, done: string) => {
    try {
      await fn();
      toast(done);
      onClose();
    } catch (e) {
      toast(friendlyError(e), "error");
    }
  };
  return (
    <Modal
      open
      onClose={onClose}
      title={typeof title === "string" ? title : "Chat"}
    >
      {confirm ? (
        <>
          <p className="text-sm text-gray-700">
            Delete this chat? It and its messages so far disappear from your
            Chats. The other person keeps their copy. If they write again, the
            chat comes back with the new messages.
          </p>
          <div className="mt-5 flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setConfirm(false)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              onClick={() =>
                void run(() => clearChat(db, user.uid, chatId), "Chat deleted.")
              }
            >
              Delete chat
            </Button>
          </div>
        </>
      ) : (
        <div className="-mx-2 flex flex-col">
          <button
            type="button"
            onClick={() =>
              void run(
                () => markChatRead(db, user.uid, chatId),
                "Marked as read.",
              )
            }
            className="flex items-center gap-3 rounded-xl px-3 py-3 text-left font-semibold text-gray-900 hover:bg-sand-100"
          >
            <Icon name="check" className="h-5 w-5" /> Mark as read
          </button>
          {!room && (
            <button
              type="button"
              onClick={() => setConfirm(true)}
              className="flex items-center gap-3 rounded-xl px-3 py-3 text-left font-semibold text-red-700 hover:bg-red-50"
            >
              <Icon name="trash" className="h-5 w-5" /> Delete chat
            </button>
          )}
        </div>
      )}
    </Modal>
  );
}

function DmRow({
  chat,
  unread,
  since,
}: {
  chat: Chat;
  unread: boolean;
  since: Date | null | undefined;
}) {
  const { user } = useMe();
  const other = chat.members.find((m) => m !== user.uid) ?? user.uid;
  const { data: p } = useProfileById(other);
  return (
    <RowShell
      to={`/chat/${chat.id}`}
      chatId={chat.id}
      since={since}
      unread={unread}
      time={chat.lastMessage?.at ?? chat.updatedAt}
      avatar={
        <span className="relative shrink-0">
          <Avatar url={p?.photoUrl} name={p?.displayName ?? "…"} size={54} />
          {isOnline(p?.lastActiveAt) && (
            <span
              className="absolute bottom-0.5 right-0.5 h-3.5 w-3.5 rounded-full bg-green-500 ring-2 ring-white"
              aria-label="Active now"
            />
          )}
        </span>
      }
      title={
        <>
          {p?.displayName ?? "…"}{" "}
          {(p?.verified || p?.official) && (
            <VerifiedBadge gold={!!p?.official} className="h-4 w-4" />
          )}
        </>
      }
      preview={
        chat.lastMessage
          ? `${chat.lastMessage.senderId === user.uid ? "You: " : ""}${chat.lastMessage.text}`
          : "Say hello 👋"
      }
    />
  );
}

function GroupRow({
  chat,
  unread,
  since,
}: {
  chat: Chat;
  unread: boolean;
  since: Date | null | undefined;
}) {
  const { user } = useMe();
  const last = chat.lastMessage;
  return (
    <RowShell
      to={`/chat/${chat.id}`}
      chatId={chat.id}
      since={since}
      unread={unread}
      time={last?.at ?? chat.updatedAt}
      avatar={
        chat.photoUrl ? (
          <img
            src={chat.photoUrl}
            alt=""
            className="h-[54px] w-[54px] shrink-0 rounded-full object-cover"
          />
        ) : (
          <span className="flex h-[54px] w-[54px] shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-gold-400 to-gold-600 text-lg font-black text-white">
            {(chat.name ?? "?").slice(0, 2).toUpperCase()}
          </span>
        )
      }
      title={chat.name ?? "Group"}
      preview={
        last
          ? `${last.senderId === user.uid ? "You: " : ""}${last.text}`
          : `${chat.members.length} members · say hello 👋`
      }
    />
  );
}

function RoomRow({
  chat,
  unread,
  since,
}: {
  chat: Chat;
  unread: boolean;
  since: Date | null | undefined;
}) {
  const all = chat.townId === "all";
  const townPhoto = useTownInfo().data?.[chat.townId ?? ""]?.photoUrl;
  return (
    <RowShell
      to={`/chat/${chat.id}`}
      chatId={chat.id}
      since={since}
      unread={unread}
      time={chat.lastMessage?.at ?? null}
      avatar={
        townPhoto ? (
          <img
            src={townPhoto}
            alt=""
            className="h-[54px] w-[54px] shrink-0 rounded-full object-cover"
          />
        ) : (
          <span
            className={`flex h-[54px] w-[54px] shrink-0 items-center justify-center rounded-full text-2xl ${all ? "bg-gradient-to-br from-sky-400 to-brand-700" : "bg-brand-600"}`}
          >
            {all ? "🌍" : <Icon name="towns" className="h-7 w-7 text-white" />}
          </span>
        )
      }
      title={
        all ? "All Akpafu" : `${townShortName(chat.townId ?? "")} town chat`
      }
      preview={
        chat.lastMessage ? chat.lastMessage.text : "Start the conversation"
      }
    />
  );
}

/** A town chat's header: the town picture (when the Super Admin set one) and the name. */
function RoomTitle({
  townId,
  title,
}: {
  townId: string;
  title: React.ReactNode;
}) {
  const photo = useTownInfo().data?.[townId]?.photoUrl;
  if (!photo) return <>{title}</>;
  return (
    <span className="flex min-w-0 items-center gap-2">
      <img
        src={photo}
        alt=""
        className="h-9 w-9 shrink-0 rounded-full object-cover"
      />
      <span className="truncate">{title}</span>
    </span>
  );
}

type ChatFilter = "all" | "friends" | "groups" | "requests";

export function ChatListPage() {
  const { user } = useMe();
  const navigate = useNavigate();
  const { rooms, dms, error, isUnread, reads } = useChats();
  const f = useFriendships();
  const [picking, setPicking] = useState(false);
  const [filter, setFilter] = useState<ChatFilter>("all");
  const nl = useNewLook();
  if (error) return <ErrorState message={friendlyError(error)} />;
  if (!rooms || !dms) return <PageSpinner />;
  const sortedRooms = [...rooms].sort(
    (a, b) =>
      ROOM_ORDER.indexOf(a.townId ?? "") - ROOM_ORDER.indexOf(b.townId ?? ""),
  );
  // Message requests sent to me (I'm an official) wait under Requests until I accept them.
  const isIncomingRequest = (c: Chat) =>
    !!c.request &&
    c.request.from !== user.uid &&
    c.request.status !== "accepted";
  const messageRequests = dms.filter(
    (c) =>
      isIncomingRequest(c) && c.request!.status === "pending" && c.lastMessage,
  );
  const visibleDms = dms.filter(
    (c) =>
      (c.lastMessage || c.members.includes(user.uid)) && !isIncomingRequest(c),
  );
  const time = (c: Chat) => (c.lastMessage?.at ?? c.updatedAt)?.getTime() ?? 0;
  const people = visibleDms.filter((c) => c.type === "dm");
  const groups = visibleDms.filter((c) => c.type === "group");
  const list: Chat[] =
    filter === "friends"
      ? people
      : filter === "groups"
        ? [...groups.sort((a, b) => time(b) - time(a)), ...sortedRooms]
        : [...visibleDms, ...sortedRooms].sort((a, b) => time(b) - time(a));
  const chips: { id: ChatFilter; label: string; count?: number }[] = [
    { id: "all", label: "All" },
    { id: "friends", label: "Friends" },
    { id: "groups", label: "Groups" },
    {
      id: "requests",
      label: "Requests",
      count: f.incoming.length + messageRequests.length,
    },
  ];

  return (
    <div className="-mx-4 pb-16">
      {/* New look: title, search and tabs on a dark rounded header. */}
      <div className="v2-chat-top v2:-mt-3 v2:mb-1 v2:rounded-b-[30px] v2:pb-4 v2:pt-3">
        <div className="flex items-center justify-between px-4 pb-2 pt-1">
          <h1 className="text-[30px] font-black tracking-tight text-gray-900 v2:!text-white">
            {nl ? "Chats" : "Chat"}
          </h1>
          <span className="flex items-center gap-1">
            <button
              onClick={() => navigate("/search?tab=people")}
              className="rounded-full p-2 text-gray-800 hover:bg-sand-100 v2:hidden"
              aria-label="Search people"
            >
              <Icon name="search" className="h-6 w-6" />
            </button>
            <button
              onClick={() => setPicking(true)}
              className="rounded-full p-2 text-gray-800 hover:bg-sand-100 v2:bg-gold-400 v2:!text-brand-900 v2:p-2.5"
              aria-label="Write a new message"
            >
              <Icon name="edit" className="h-6 w-6" />
            </button>
          </span>
        </div>
        {nl && (
          <button
            type="button"
            onClick={() => navigate("/search?tab=people")}
            className="mx-4 mb-3 flex h-12 w-[calc(100%-2rem)] items-center gap-2.5 rounded-2xl bg-white/10 px-4 text-left text-sm text-brand-200"
            aria-label="Search people"
          >
            <Icon name="search" className="h-5 w-5" /> Search people
          </button>
        )}
        <div
          role="tablist"
          aria-label="Show chats"
          className="flex gap-2 overflow-x-auto px-4 pb-2 [scrollbar-width:none] v2:mx-4 v2:gap-0 v2:rounded-2xl v2:bg-white/10 v2:p-1"
        >
          {chips.map((c) => (
            <button
              key={c.id}
              role="tab"
              aria-selected={filter === c.id}
              onClick={() => setFilter(c.id)}
              className={`flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-full px-5 text-sm font-semibold ${
                filter === c.id
                  ? "bg-brand-600 text-white shadow-sm v2-tab-on"
                  : "bg-sand-100 text-gray-800 hover:bg-sand-200 v2-tab"
              }`}
            >
              {c.label}
              {!!c.count && (
                <span className="rounded-full bg-red-600 px-1.5 text-[11px] font-bold text-white">
                  {c.count}
                </span>
              )}
            </button>
          ))}
        </div>
      </div>

      {filter === "requests" ? (
        <div className="px-4 pt-2">
          {messageRequests.length > 0 && (
            <section aria-label="Message requests" className="mb-4">
              <h2 className="mb-1 text-sm font-bold text-gray-900">
                Message requests
              </h2>
              <p className="mb-2 text-xs text-gray-600">
                People who wrote to you. Open one to read it, then accept or
                decline.
              </p>
              <ul className="-mx-4">
                {messageRequests.map((c) => (
                  <li key={c.id}>
                    <DmRow chat={c} unread since={reads[c.id]} />
                  </li>
                ))}
              </ul>
            </section>
          )}
          {f.incoming.length + f.outgoing.length === 0 &&
          messageRequests.length === 0 ? (
            <EmptyState title="No friend requests" icon="user">
              Find people with the search icon and tap{" "}
              <strong>Add friend</strong> on their profile.
            </EmptyState>
          ) : (
            <FriendRequests />
          )}
          <div className="mt-4">
            <PeopleYouMayKnow />
          </div>
        </div>
      ) : (
        <>
          {f.incoming.length > 0 && (
            <div className="px-4 pt-2">
              <FriendRequests />
            </div>
          )}
          {filter === "friends" && (
            <div className="px-4 pb-2 pt-1">
              <PeopleYouMayKnow />
            </div>
          )}
          {list.length === 0 ? (
            <div className="px-4">
              <EmptyState title="No chats here yet" icon="message">
                Add friends from their profile. Once they accept, tap{" "}
                <strong>New Message</strong> to chat.
              </EmptyState>
            </div>
          ) : (
            <ul className="v2-list v2:mx-3 v2:mt-3 v2:overflow-hidden v2:rounded-[26px] v2:pb-1">
              {list.map((c) => (
                <li key={c.id}>
                  {c.type === "room" ? (
                    <RoomRow
                      chat={c}
                      unread={isUnread(c)}
                      since={reads[c.id]}
                    />
                  ) : c.type === "group" ? (
                    <GroupRow
                      chat={c}
                      unread={isUnread(c)}
                      since={reads[c.id]}
                    />
                  ) : (
                    <DmRow chat={c} unread={isUnread(c)} since={reads[c.id]} />
                  )}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      <p className="px-6 pt-4 text-center text-xs text-gray-500">
        Private messages can only be read by the two of you. Town chats are
        visible to all members.
      </p>

      <button
        onClick={() => setPicking(true)}
        className="fixed bottom-[calc(84px+env(safe-area-inset-bottom))] left-1/2 z-20 flex -translate-x-1/2 items-center gap-2 whitespace-nowrap rounded-full bg-white px-6 py-3 font-bold text-brand-700 shadow-lg ring-1 ring-sand-200 sm:bottom-6"
      >
        <Icon name="message" className="h-5 w-5" /> New Message{" "}
        <Icon name="edit" className="h-5 w-5" />
      </button>
      <NewMessageDialog open={picking} onClose={() => setPicking(false)} />
    </div>
  );
}

/** Friend requests waiting for me (accept to start chatting) and ones I sent. */
export function FriendRequests() {
  const f = useFriendships();
  if (!f.incoming.length && !f.outgoing.length) return null;
  return (
    <section aria-label="Friend requests">
      <h2 className="mb-1 text-xs font-bold uppercase tracking-wide text-gray-600">
        Requests{" "}
        {f.incoming.length > 0 && (
          <span className="ml-1 rounded-full bg-red-600 px-1.5 text-[11px] text-white">
            {f.incoming.length}
          </span>
        )}
      </h2>
      <ul className="divide-y divide-sand-200 rounded-2xl bg-white shadow-sm ring-1 ring-sand-200">
        {[...f.incoming, ...f.outgoing].map((r) => (
          <RequestRow key={r.otherUid} uid={r.otherUid} incoming={r.incoming} />
        ))}
      </ul>
    </section>
  );
}

function RequestRow({ uid, incoming }: { uid: string; incoming: boolean }) {
  const { data: p } = useProfileById(uid);
  return (
    <li className="p-3">
      <Link
        to={p ? `/u/${p.username}` : "#"}
        className="flex min-w-0 items-center gap-3"
      >
        <Avatar url={p?.photoUrl} name={p?.displayName ?? "…"} size={44} />
        <span className="min-w-0">
          <span className="block truncate font-semibold text-gray-900">
            {p?.displayName ?? "…"}{" "}
            {(p?.verified || p?.official) && (
              <VerifiedBadge gold={!!p?.official} className="h-3.5 w-3.5" />
            )}
          </span>
          <span className="block text-xs text-gray-600">
            {incoming ? "Wants to be friends and chat" : "Request sent"}
          </span>
        </span>
      </Link>
      {p && (
        <span className="mt-2 flex gap-2 pl-[56px]">
          <FriendActions uid={uid} name={p.displayName} />
        </span>
      )}
    </li>
  );
}

function GroupMenu({
  chat,
  info,
  onInfo,
}: {
  chat: Chat;
  info: boolean;
  onInfo: (open: boolean) => void;
}) {
  const { user, role } = useMe();
  const toast = useToast();
  const navigate = useNavigate();
  const [adding, setAdding] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [showMembers, setShowMembers] = useState(false);
  const [name, setName] = useState(chat.name ?? "");
  // Group admins, and the Super Admin when they are in the group, can change its name, photo and About.
  const admin =
    chat.admins?.includes(user.uid) ||
    (role?.role === "super_admin" && chat.members.includes(user.uid));
  const items: MenuItem[] = [
    { label: "Group info", icon: "info", onSelect: () => onInfo(true) },
    {
      label: `Members (${chat.members.length})`,
      icon: "towns",
      onSelect: () => setShowMembers(true),
    },
    { label: "Add friends", icon: "plus", onSelect: () => setAdding(true) },
    ...(admin
      ? [
          {
            label: "Rename group",
            icon: "edit" as const,
            onSelect: () => setRenaming(true),
          },
        ]
      : []),
    {
      label: "Leave group",
      icon: "back",
      danger: true,
      onSelect: () =>
        void api(`/chats/${chat.id}/leave`, { json: {} })
          .then(() => {
            toast("You left the group.");
            navigate("/chat");
          })
          .catch((e) => toast(friendlyError(e), "error")),
    },
  ];
  return (
    <>
      <Menu items={items} label="Group options" />
      <GroupDialog
        open={adding}
        onClose={() => setAdding(false)}
        onDone={() => setAdding(false)}
        groupId={chat.id}
        existing={chat.members}
      />
      <GroupInfo
        chat={chat}
        open={info}
        onClose={() => onInfo(false)}
        admin={!!admin}
        onRename={() => setRenaming(true)}
      />
      <Modal
        open={showMembers}
        onClose={() => setShowMembers(false)}
        title={`${chat.name ?? "Group"} · members`}
      >
        <ul className="max-h-80 overflow-y-auto">
          {chat.members.map((u) => (
            <li key={u}>
              <MemberRow uid={u} admin={!!chat.admins?.includes(u)} />
            </li>
          ))}
        </ul>
      </Modal>
      <Modal
        open={renaming}
        onClose={() => setRenaming(false)}
        title="Rename group"
      >
        <TextField
          label="Group name"
          value={name}
          maxLength={40}
          onChange={(e) => setName(e.target.value)}
        />
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="ghost" onClick={() => setRenaming(false)}>
            Cancel
          </Button>
          <Button
            onClick={() =>
              void api(`/chats/${chat.id}/rename`, { json: { name } })
                .then(() => {
                  toast("Group renamed.");
                  setRenaming(false);
                })
                .catch((e) => toast(friendlyError(e), "error"))
            }
          >
            Save
          </Button>
        </div>
      </Modal>
    </>
  );
}

/** Group info: photo, name, about and members. A group admin can change the photo, the name and the about. */
function GroupInfo({
  chat,
  open,
  onClose,
  admin,
  onRename,
}: {
  chat: Chat;
  open: boolean;
  onClose: () => void;
  admin: boolean;
  onRename: () => void;
}) {
  const toast = useToast();
  const crop = useCrop();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const [about, setAbout] = useState(chat.about ?? "");
  const [viewPhoto, setViewPhoto] = useState(false);
  const save = async (
    data: { about?: string; photoUrl?: string | null },
    done: string,
  ) => {
    setBusy(true);
    try {
      await api(`/chats/${chat.id}/info`, { json: data });
      toast(done);
      return true;
    } catch (e) {
      toast(friendlyError(e), "error");
      return false;
    } finally {
      setBusy(false);
    }
  };
  const pickPhoto = async (picked: File | undefined) => {
    if (input.current) input.current.value = "";
    const file =
      picked &&
      (await crop(picked, { shapes: ["square"], title: "Group photo" }));
    if (!file) return;
    setBusy(true);
    try {
      const blob = await preparePhoto(
        file,
        EXTRA_LIMITS.imageMaxPixels,
        EXTRA_LIMITS.imageMaxBytes,
      );
      const res = await api<{ url: string }>("/uploads/image", {
        body: blob,
        contentType: blob.type,
      });
      await save({ photoUrl: res.url }, "Group photo changed.");
    } catch (e) {
      toast(friendlyError(e), "error");
      setBusy(false);
    }
  };
  return (
    <Modal open={open} onClose={onClose} title="Group info">
      {viewPhoto && chat.photoUrl && (
        <PhotoViewer
          url={chat.photoUrl}
          title={chat.name ?? "Group"}
          onClose={() => setViewPhoto(false)}
        />
      )}
      <div className="flex flex-col items-center text-center">
        <div className="relative">
          {chat.photoUrl ? (
            <button
              type="button"
              onClick={() => setViewPhoto(true)}
              aria-label="View group photo"
              className="rounded-full"
            >
              <img
                src={chat.photoUrl}
                alt="Group photo"
                className="h-28 w-28 rounded-full object-cover ring-4 ring-gold-100"
              />
            </button>
          ) : (
            <span className="flex h-28 w-28 items-center justify-center rounded-full bg-gradient-to-br from-gold-400 to-gold-600 text-4xl font-black text-white">
              {(chat.name ?? "?").slice(0, 2).toUpperCase()}
            </span>
          )}
          {admin && (
            <>
              <button
                type="button"
                disabled={busy}
                onClick={() => input.current?.click()}
                aria-label="Change group photo"
                className="absolute bottom-0 right-0 flex h-9 w-9 items-center justify-center rounded-full bg-brand-700 text-white shadow ring-2 ring-white"
              >
                <Icon name="camera" className="h-5 w-5" />
              </button>
              <input
                ref={input}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => void pickPhoto(e.target.files?.[0])}
                aria-label="Choose group photo"
              />
            </>
          )}
        </div>
        <h3 className="mt-3 flex items-center gap-1 text-lg font-extrabold text-gray-900">
          {chat.name ?? "Group"}
          {admin && (
            <button
              type="button"
              onClick={onRename}
              aria-label="Rename group"
              className="rounded-lg p-1 text-brand-700 hover:bg-sand-100"
            >
              <Icon name="edit" className="h-4 w-4" />
            </button>
          )}
        </h3>
        <p className="text-sm text-gray-600">
          Group · {chat.members.length} members
        </p>
        {admin && chat.photoUrl && (
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              void save({ photoUrl: null }, "Group photo removed.")
            }
            className="mt-1 text-xs font-semibold text-red-700"
          >
            Remove photo
          </button>
        )}
      </div>

      <section aria-label="About" className="mt-4 rounded-2xl bg-sand-100 p-3">
        <div className="mb-1 flex items-center justify-between">
          <h4 className="text-sm font-bold text-gray-900">About</h4>
          {admin && !editing && (
            <button
              type="button"
              onClick={() => {
                setAbout(chat.about ?? "");
                setEditing(true);
              }}
              className="text-xs font-bold text-brand-700"
            >
              {chat.about ? "Edit" : "Add"}
            </button>
          )}
        </div>
        {editing ? (
          <div className="space-y-2">
            <TextArea
              label="About the group"
              rows={4}
              maxLength={300}
              value={about}
              onChange={(e) => setAbout(e.target.value)}
            />
            <div className="flex justify-end gap-2">
              <Button small variant="ghost" onClick={() => setEditing(false)}>
                Cancel
              </Button>
              <Button
                small
                busy={busy}
                onClick={() =>
                  void save({ about }, "Group info saved.").then(
                    (ok) => ok && setEditing(false),
                  )
                }
              >
                Save
              </Button>
            </div>
          </div>
        ) : chat.about ? (
          <p className="whitespace-pre-wrap text-sm text-gray-800">
            {chat.about}
          </p>
        ) : (
          <p className="text-sm text-gray-600">
            {admin ? "Say what this group is for." : "No group info yet."}
          </p>
        )}
      </section>

      <h4 className="mb-1 mt-4 text-sm font-bold text-gray-900">
        {chat.members.length} members
      </h4>
      <ul className="max-h-60 overflow-y-auto">
        {chat.members.map((u) => (
          <li key={u}>
            <MemberRow uid={u} admin={!!chat.admins?.includes(u)} />
          </li>
        ))}
      </ul>
    </Modal>
  );
}

function MemberRow({ uid, admin }: { uid: string; admin: boolean }) {
  const { data: p } = useProfileById(uid);
  return (
    <Link
      to={p ? `/u/${p.username}` : "#"}
      className="flex items-center gap-3 rounded-xl p-2 hover:bg-sand-100"
    >
      <Avatar url={p?.photoUrl} name={p?.displayName ?? "…"} size={40} />
      <span className="min-w-0 flex-1 truncate font-semibold">
        {p?.displayName ?? "…"}{" "}
        {(p?.verified || p?.official) && (
          <VerifiedBadge gold={!!p?.official} className="h-3.5 w-3.5" />
        )}
      </span>
      {admin && (
        <span className="rounded-full bg-gold-100 px-2 text-xs font-bold text-gold-800">
          Admin
        </span>
      )}
    </Link>
  );
}

function FriendPickRow({
  uid,
  onPick,
  checked,
}: {
  uid: string;
  onPick: () => void;
  checked?: boolean;
}) {
  const { data: p } = useProfileById(uid);
  return (
    <li>
      <button
        onClick={onPick}
        className="flex w-full items-center gap-3 rounded-xl p-2 text-left hover:bg-sand-100"
        aria-pressed={checked}
      >
        <Avatar url={p?.photoUrl} name={p?.displayName ?? "…"} size={40} />
        <span className="min-w-0 flex-1">
          <span className="block truncate font-semibold">
            {p?.displayName ?? "…"}{" "}
            {(p?.verified || p?.official) && (
              <VerifiedBadge gold={!!p?.official} className="h-3.5 w-3.5" />
            )}
          </span>
          <span className="block text-xs text-gray-600">
            {p ? `@${p.username}` : ""}
          </span>
        </span>
        {checked !== undefined && (
          <span
            className={`flex h-6 w-6 items-center justify-center rounded-full border-2 ${checked ? "border-brand-600 bg-brand-600 text-white" : "border-sand-200"}`}
          >
            {checked && <Icon name="check" className="h-4 w-4" />}
          </span>
        )}
      </button>
    </li>
  );
}

/** Make a group with friends, or (with groupId) add more friends to a group. */
function GroupDialog({
  open,
  onClose,
  onDone,
  groupId,
  existing = [],
}: {
  open: boolean;
  onClose: () => void;
  onDone: (id: string) => void;
  groupId?: string;
  existing?: string[];
}) {
  const f = useFriendships();
  const toast = useToast();
  const [name, setName] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const choices = f.friends.filter((u) => !existing.includes(u));
  const toggle = (u: string) =>
    setPicked((p) => (p.includes(u) ? p.filter((x) => x !== u) : [...p, u]));
  const save = async () => {
    setBusy(true);
    try {
      if (groupId) {
        await api(`/chats/${groupId}/members`, { json: { add: picked } });
        toast(
          `Added ${picked.length} ${picked.length === 1 ? "friend" : "friends"}.`,
        );
        onDone(groupId);
      } else {
        const { id } = await api<{ id: string }>("/chats/groups", {
          json: { name, members: picked },
        });
        toast("Group created 🎉");
        onDone(id);
      }
      setPicked([]);
      setName("");
    } catch (e) {
      toast(friendlyError(e), "error");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={groupId ? "Add friends" : "New group"}
    >
      {!groupId && (
        <TextField
          label="Group name"
          value={name}
          maxLength={40}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g. Odomi family, Class of 2015"
        />
      )}
      <p className="mt-3 text-sm font-semibold text-gray-800">
        Choose friends ({picked.length})
      </p>
      {choices.length === 0 ? (
        <p className="py-4 text-sm text-gray-600">
          {f.friends.length === 0
            ? "Add friends first — you can only put friends in a group."
            : "All your friends are already in this group."}
        </p>
      ) : (
        <ul className="mt-1 max-h-72 overflow-y-auto">
          {choices.map((u) => (
            <FriendPickRow
              key={u}
              uid={u}
              checked={picked.includes(u)}
              onPick={() => toggle(u)}
            />
          ))}
        </ul>
      )}
      <div className="mt-4 flex justify-end gap-2">
        <Button variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button
          busy={busy}
          disabled={!picked.length || (!groupId && name.trim().length < 2)}
          onClick={save}
        >
          {groupId ? "Add" : "Create group"}
        </Button>
      </div>
    </Modal>
  );
}

function NewMessageDialog({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const { user, blocked } = useMe();
  const navigate = useNavigate();
  const toast = useToast();
  const [term, setTerm] = useState("");
  const people = useQuery({
    queryKey: ["search", "people", term],
    queryFn: () => searchPeople(term),
    enabled: term.trim().length >= 2,
  });
  const f = useFriendships();
  const start = async (uid: string) => {
    try {
      const id = await openDm(db, user.uid, uid);
      onClose();
      navigate(`/chat/${id}`);
    } catch (e) {
      toast(friendlyError(e), "error");
    }
  };
  const [grouping, setGrouping] = useState(false);
  return (
    <Modal open={open} onClose={onClose} title="New message">
      <button
        onClick={() => setGrouping(true)}
        className="mb-3 flex w-full items-center gap-3 rounded-xl bg-brand-50 p-3 text-left font-semibold text-brand-800 hover:bg-brand-100"
      >
        <span className="flex h-10 w-10 items-center justify-center rounded-full bg-brand-600 text-white">
          <Icon name="towns" className="h-5 w-5" />
        </span>
        New group
      </button>
      <GroupDialog
        open={grouping}
        onClose={() => setGrouping(false)}
        onDone={(id) => {
          setGrouping(false);
          onClose();
          navigate(`/chat/${id}`);
        }}
      />
      <TextField
        label="Search people"
        type="search"
        value={term}
        onChange={(e) => setTerm(e.target.value)}
        placeholder="Name or @username"
        autoCapitalize="none"
      />
      {term.trim().length < 2 && f.friends.length > 0 && (
        <ul className="mt-3 max-h-72 overflow-y-auto" aria-label="Your friends">
          {f.friends.map((uid) => (
            <FriendPickRow key={uid} uid={uid} onPick={() => start(uid)} />
          ))}
        </ul>
      )}
      <ul className="mt-3 max-h-72 overflow-y-auto">
        {(people.data ?? [])
          .filter((p) => p.uid !== user.uid && !blocked.has(p.uid))
          .map((p) =>
            f.get(p.uid)?.status === "accepted" ? (
              <li key={p.uid}>
                <button
                  onClick={() => start(p.uid)}
                  className="flex w-full items-center gap-3 rounded-xl p-2 text-left hover:bg-sand-100"
                >
                  <Avatar url={p.photoUrl} name={p.displayName} size={40} />
                  <span>
                    <span className="block font-semibold">{p.displayName}</span>
                    <span className="block text-xs text-gray-600">
                      @{p.username} · Friend
                    </span>
                  </span>
                </button>
              </li>
            ) : (
              <li
                key={p.uid}
                className="flex items-center gap-3 rounded-xl p-2"
              >
                <Avatar url={p.photoUrl} name={p.displayName} size={40} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold">
                    {p.displayName}
                  </span>
                  <span className="block text-xs text-gray-600">
                    @{p.username}
                  </span>
                </span>
                <span className="flex shrink-0 gap-1">
                  <FriendActions uid={p.uid} name={p.displayName} />
                </span>
              </li>
            ),
          )}
      </ul>
      <p className="mt-3 text-xs text-gray-600">
        You can message your friends. To chat with someone new, send them a
        friend request — once they accept, you can chat.
      </p>
    </Modal>
  );
}

export function ChatRoomPage() {
  const { chatId = "" } = useParams();
  const { user, profile, role, blocked } = useMe();
  const toast = useToast();
  const [chat, setChat] = useState<Chat | null | undefined>(undefined);
  const [groupInfo, setGroupInfo] = useState(false);
  const [messages, setMessages] = useState<Message[] | null>(null);
  const [messagesFresh, setMessagesFresh] = useState(false);
  const [max, setMax] = useState(60);
  const [text, setText] = useState("");
  const textRef = useRef(text);
  textRef.current = text;
  const [tagQuery, setTagQuery] = useState<string | null>(null);
  const crop = useCrop();
  const { wallpaper } = useWallpaper(chatId);
  const [picker, setPicker] = useState(false);
  useBackToClose(picker, () => setPicker(false));
  const saveSticker = useSaveSticker();
  // The message box shrinks back after sending.
  useEffect(() => {
    const el = document.getElementById("chat-input");
    if (!text && el) el.style.height = "";
    if (!text) setTagQuery(null);
  }, [text]);
  const [sending, setSending] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [reporting, setReporting] = useState<Message | null>(null);
  const friends = useFriendships();
  const bottom = useRef<HTMLDivElement>(null);
  const [replyTo, setReplyTo] = useState<Message | null>(null);
  // Editing one of my own messages: its text is in the box and Send saves the change.
  const [editing, setEditing] = useState<Message | null>(null);
  const [forwarding, setForwarding] = useState<Message | null>(null);
  const download = useDownload();
  const [attaching, setAttaching] = useState(false);
  /** A quoted message to scroll to once earlier messages have loaded. */
  const [jumping, setJumping] = useState<string | null>(null);
  /** Upload progress of a video being sent (0 to 1), or null. */
  const [videoProgress, setVideoProgress] = useState<number | null>(null);
  const [presence, setPresence] = useState<Presence[]>([]);
  const [tick, setTick] = useState(() => Date.now());
  const lastTyping = useRef(0);
  const isRoom = chatId.startsWith("room_");

  // "Delete chat": messages from before it stay hidden for me.
  const [clearedAt, setClearedAt] = useState<number>(0);
  // When I had last read this chat before opening it now (0 = never), kept from the first answer so that
  // marking it read now doesn't move the "New messages" line. `undefined` until known.
  const [readSince, setReadSince] = useState<number | undefined>(undefined);
  useEffect(() => {
    setReadSince(undefined);
    let known = false;
    const settle = (t: number) => {
      if (known) return;
      known = true;
      setReadSince(t);
    };
    // Offline with nothing saved on the phone: after a moment, open as usual (at the newest message).
    const fallback = window.setTimeout(() => settle(0), 3000);
    const stop = onSnapshot(
      doc(db, "users", user.uid, "chatState", chatId),
      { includeMetadataChanges: true },
      (d) => {
        setClearedAt(toDate(d.data()?.clearedAt)?.getTime() ?? 0);
        // Wait for the server's answer: the copy saved on the phone can be older (offline: the fallback above).
        if (d.metadata.fromCache) return;
        settle(toDate(d.data()?.lastReadAt)?.getTime() ?? 0);
      },
      () => {
        setClearedAt(0);
        settle(0);
      },
    );
    return () => {
      window.clearTimeout(fallback);
      stop();
    };
  }, [chatId, user.uid]);

  // Typing and "seen" of the other members (private and group chats).
  useEffect(() => {
    if (isRoom) return;
    return onSnapshot(
      collection(db, "chats", chatId, "presence"),
      (snap) =>
        setPresence(
          snap.docs.map((d) => ({
            uid: d.id,
            typingAt: toDate(d.data().typingAt),
            readAt: toDate(d.data().readAt),
          })),
        ),
      () => setPresence([]),
    );
  }, [chatId, isRoom]);
  // Re-check "typing…" every 2 seconds, only while someone is typing.
  const someoneTyping = presence.some(
    (p) =>
      p.uid !== user.uid &&
      p.typingAt &&
      Date.now() - p.typingAt.getTime() < 6000,
  );
  useEffect(() => {
    if (!someoneTyping) return;
    const t = setInterval(() => setTick(Date.now()), 2000);
    return () => clearInterval(t);
  }, [someoneTyping]);
  // Stop "typing…" when leaving the chat.
  useEffect(
    () => () => {
      if (lastTyping.current)
        void setTyping(db, user.uid, chatId, false).catch(() => {});
    },
    [chatId, user.uid],
  );
  // "@" in a group or town chat: who to tag is the letters typed after "@" (see TagPicker).
  const watchTag = (el: HTMLTextAreaElement) => {
    const m =
      chat && chat.type !== "dm"
        ? /(?:^|\s)@([\p{L}\p{N}_]{0,30})$/u.exec(
            el.value.slice(0, el.selectionStart ?? el.value.length),
          )
        : null;
    setTagQuery(m ? m[1]! : null);
  };
  const pickTag = (p: Profile) => {
    const el = document.getElementById(
      "chat-input",
    ) as HTMLTextAreaElement | null;
    const caret = el?.selectionStart ?? text.length;
    const before = text
      .slice(0, caret)
      .replace(/@[\p{L}\p{N}_]{0,30}$/u, `@${p.username} `);
    const next = before + text.slice(caret);
    onType(next);
    setTagQuery(null);
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(before.length, before.length);
    });
  };
  const onType = (value: string) => {
    setText(value);
    if (isRoom) return;
    const now = Date.now();
    if (value.trim() && now - lastTyping.current > 3000) {
      lastTyping.current = now;
      void setTyping(db, user.uid, chatId, true).catch(() => {});
    } else if (!value.trim() && lastTyping.current) {
      lastTyping.current = 0;
      void setTyping(db, user.uid, chatId, false).catch(() => {});
    }
  };
  const others = presence.filter((p) => p.uid !== user.uid);
  const typingUids = others
    .filter((p) => p.typingAt && tick - p.typingAt.getTime() < 6000)
    .map((p) => p.uid);

  useEffect(() => {
    const u1 = onSnapshot(
      doc(db, "chats", chatId),
      (s) => setChat(s.exists() ? toChat(s.id, s.data()) : null),
      () => setChat(null),
    );
    let first = true;
    // Offline: count the messages saved on the phone as up to date after a moment.
    const fresh = window.setTimeout(() => setMessagesFresh(true), 3000);
    const u2 = onSnapshot(
      query(
        collection(db, "chats", chatId, "messages"),
        orderBy("createdAt", "desc"),
        limit(max),
      ),
      { includeMetadataChanges: true },
      (s) => {
        // The "New messages" line waits for the server's list, not only what was saved on the phone.
        if (!s.metadata.fromCache) setMessagesFresh(true);
        if (!first && s.docChanges().length === 0) return;
        first = false;
        setMessages(
          s.docs
            .map((d) => ({
              id: d.id,
              ...(d.data() as Omit<Message, "id" | "createdAt">),
              createdAt: toDate(d.data().createdAt),
            }))
            .reverse(),
        );
      },
      () => {
        setMessages([]);
        setMessagesFresh(true);
      },
    );
    return () => {
      u1();
      u2();
      window.clearTimeout(fresh);
    };
  }, [chatId, max]);

  // The header with the person's photo stays at the top while the keyboard is open. Android resizes the page for the
  // keyboard (see index.html); on iPhone only the visible part shrinks, so the header follows it.
  const headerRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const follow = () => {
      const el = headerRef.current;
      if (!el) return;
      const offset = Math.max(0, vv.offsetTop);
      el.style.transform = offset > 1 ? `translateY(${offset}px)` : "";
    };
    vv.addEventListener("resize", follow);
    vv.addEventListener("scroll", follow);
    return () => {
      vv.removeEventListener("resize", follow);
      vv.removeEventListener("scroll", follow);
    };
  }, []);
  /** Scrolls so the newest message sits just above the message box (not hidden behind it). */
  /** When a quoted message was last jumped to: the chat doesn't pull back down to the newest right after. */
  const jumpedAt = useRef(0);
  // Opened at the first unread message: stay there (don't pull down to the newest) until the reader gets to the bottom.
  const stayPut = useRef(false);
  const toLatest = (smooth = false) => {
    if (Date.now() - jumpedAt.current < 2500) return;
    if (stayPut.current && !nearBottom()) return;
    window.scrollTo({
      top: document.documentElement.scrollHeight,
      behavior: smooth ? "smooth" : "auto",
    });
  };
  const firstLoad = useRef(true);
  // The first message from someone else that arrived since I last read the chat (fixed when the chat opens).
  const [unreadFrom, setUnreadFrom] = useState<string | null | undefined>(
    undefined,
  );
  const [unreadCount, setUnreadCount] = useState(0);
  useEffect(() => {
    firstLoad.current = true;
    stayPut.current = false;
    setUnreadFrom(undefined);
    setMessagesFresh(false);
  }, [chatId]);
  useEffect(() => {
    if (
      unreadFrom !== undefined ||
      !messages ||
      !messagesFresh ||
      readSince === undefined
    )
      return;
    // Never opened: in a private or group chat everything from the others is new; a town chat (long history) opens at the newest.
    const since = Math.max(readSince, clearedAt);
    const unread =
      readSince || !isRoom
        ? messages.filter(
            (m) =>
              m.senderId !== user.uid &&
              m.status === "sent" &&
              m.createdAt &&
              m.createdAt.getTime() > since,
          )
        : [];
    setUnreadFrom(unread[0]?.id ?? null);
    setUnreadCount(unread.length);
  }, [
    messages,
    messagesFresh,
    readSince,
    unreadFrom,
    user.uid,
    isRoom,
    clearedAt,
  ]);
  // Mark as read whenever new messages arrive while the chat is open (once the unread line is worked out).
  const lastId = messages?.[messages.length - 1]?.id;
  useEffect(() => {
    if (unreadFrom === undefined) return;
    if (lastId) void markChatRead(db, user.uid, chatId).catch(() => {});
    if (firstLoad.current && lastId && unreadFrom) {
      // Opening with unread messages: start at the first one, under the "New messages" line, and scroll down from there.
      firstLoad.current = false;
      stayPut.current = true;
      document
        .getElementById("new-messages")
        ?.scrollIntoView({ block: "start" });
      // Photos above may take a moment to size themselves: settle on the line again, unless the reader has moved on.
      const settledAt = window.scrollY;
      const t = setTimeout(() => {
        if (stayPut.current && Math.abs(window.scrollY - settledAt) < 40)
          document
            .getElementById("new-messages")
            ?.scrollIntoView({ block: "start" });
      }, 400);
      return () => clearTimeout(t);
    }
    // Otherwise opening a chat jumps to the end; new messages glide into view.
    toLatest(!firstLoad.current);
    if (lastId) firstLoad.current = false;
    // Photos and voice notes can take a moment to size themselves: settle at the bottom again.
    const t = setTimeout(toLatest, 400);
    return () => clearTimeout(t);
  }, [lastId, chatId, user.uid, unreadFrom]);
  // "Latest" button while reading further up.
  const [awayFromBottom, setAwayFromBottom] = useState(false);
  useEffect(() => {
    const onScroll = () => {
      const near = nearBottom();
      if (near) stayPut.current = false;
      setAwayFromBottom(!near);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
  // When the keyboard opens (the screen gets shorter), keep the latest message just above the message box.
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const onResize = () => {
      if (document.activeElement?.id === "chat-input") toLatest();
    };
    vv.addEventListener("resize", onResize);
    return () => vv.removeEventListener("resize", onResize);
  }, []);

  const otherUid =
    chat?.type === "dm" ? chat.members.find((m) => m !== user.uid) : undefined;
  const { data: other } = useProfileById(otherUid);
  const title = useMemo(() => {
    if (!chat) return "Chat";
    if (chat.type === "room")
      return chat.townId === "all"
        ? "🌍 All Akpafu"
        : `🏡 ${chat.name ?? townShortName(chat.townId ?? "")}`;
    if (chat.type === "group") return chat.name ?? "Group";
    return other?.displayName ?? "…";
  }, [chat, other]);

  const lastMineId = [...(messages ?? [])]
    .reverse()
    .find((m) => m.senderId === user.uid && m.status === "sent")?.id;
  const blockedOther = !!otherUid && blocked.has(otherUid);
  const request = chat?.request ?? null;
  // A message request: the sender may write while it waits; once accepted both may; a declined one is closed.
  const requestOpen =
    !!request &&
    (request.status === "accepted" ||
      (request.status === "pending" && request.from === user.uid));
  const notFriends =
    !!otherUid &&
    !friends.loading &&
    friends.get(otherUid)?.status !== "accepted" &&
    !requestOpen &&
    !chat?.byAdmin;
  const canSend = profile.status === "active" && !blockedOther && !notFriends;
  const awaitingMyAnswer =
    !!request && request.status === "pending" && request.from !== user.uid;
  // When the others last read the chat (for "Seen"), as one number so the list below only redraws when it changes.
  const othersReadAt = Math.max(
    0,
    ...others.map((p) => p.readAt?.getTime() ?? 0),
  );
  const saveStickerRef = useRef(saveSticker);
  saveStickerRef.current = saveSticker;
  // When this chat was opened: messages arriving after it slide in.
  const openedAt = useRef(Date.now());
  useEffect(() => {
    openedAt.current = Date.now();
  }, [chatId]);

  // Tapping a quoted message scrolls to it (loading earlier messages if needed) and highlights it briefly.
  const jumpState = useRef({ count: 0, max });
  jumpState.current = { count: messages?.length ?? 0, max };
  const jumpTo = useCallback(
    (id: string) => {
      const el = document.querySelector<HTMLElement>(
        `[data-message="${CSS.escape(id)}"]`,
      );
      if (el) {
        setJumping(null);
        jumpedAt.current = Date.now();
        el.scrollIntoView({ block: "center", behavior: "smooth" });
        el.animate?.(
          [
            { boxShadow: "0 0 0 4px rgba(212, 160, 23, 0.95)" },
            { boxShadow: "0 0 0 4px rgba(212, 160, 23, 0.95)", offset: 0.6 },
            { boxShadow: "0 0 0 0 rgba(212, 160, 23, 0)" },
          ],
          { duration: 1800 },
        );
      } else if (
        jumpState.current.count >= jumpState.current.max &&
        jumpState.current.max < 1000
      ) {
        setJumping(id);
        setMax((m) => m + 120);
      } else {
        setJumping(null);
        toast("The original message is no longer in this chat.", "error");
      }
    },
    [toast],
  );
  useEffect(() => {
    if (!jumping) return;
    const t = window.setTimeout(() => jumpTo(jumping), 50);
    return () => window.clearTimeout(t);
  }, [messages, jumping, jumpTo]);

  // The messages are drawn only when they (or "seen") change — not on every key typed in the message box.
  const messageList = useMemo(() => {
    if (!chat || !messages) return null;
    return messages
      .filter(
        (m) =>
          !blocked.has(m.senderId) &&
          !(clearedAt && m.createdAt && m.createdAt.getTime() <= clearedAt),
      )
      .map((m, i, arr) => {
        const newDay =
          i === 0 || dayKey(arr[i - 1]!.createdAt) !== dayKey(m.createdAt);
        return (
          <Fragment key={m.id}>
            {newDay && (
              <div
                role="separator"
                aria-label={chatDay(m.createdAt ?? new Date())}
                className="flex justify-center py-2"
              >
                <span className="rounded-lg bg-sand-100 px-3 py-1 text-xs font-bold text-gray-600 shadow-sm dark:bg-white/10 dark:text-gray-200">
                  {chatDay(m.createdAt ?? new Date())}
                </span>
              </div>
            )}
            {m.id === unreadFrom && (
              <div
                id="new-messages"
                role="separator"
                aria-label="New messages"
                className="flex scroll-mt-24 items-center gap-2 py-1"
              >
                <span className="h-px flex-1 bg-gold-400" />
                <span className="rounded-full bg-gold-400 px-3 py-0.5 text-xs font-extrabold text-[#3a2a00]">
                  {unreadCount === 1
                    ? "1 new message"
                    : `${unreadCount} new messages`}
                </span>
                <span className="h-px flex-1 bg-gold-400" />
              </div>
            )}
            <Bubble
              m={m}
              mine={m.senderId === user.uid}
              me={user.uid}
              chatId={chatId}
              canReact={canSend}
              isNew={!m.createdAt || m.createdAt.getTime() > openedAt.current}
              onReply={() => setReplyTo(m)}
              onQuote={jumpTo}
              seen={
                m.senderId === user.uid &&
                m.id === lastMineId &&
                !isRoom &&
                m.createdAt
                  ? othersReadAt >= m.createdAt.getTime()
                    ? "Seen"
                    : "Sent"
                  : null
              }
              showSender={
                chat.type !== "dm" &&
                (newDay || arr[i - 1]?.senderId !== m.senderId)
              }
              avatarSpace={chat.type !== "dm"}
              items={[
                ...(m.text && m.status === "sent"
                  ? [
                      {
                        label: "Copy",
                        icon: "copy" as const,
                        onSelect: () =>
                          void copyText(m.text).then((ok) =>
                            toast(
                              ok ? "Copied" : "Could not copy on this phone.",
                              ok ? "success" : "error",
                            ),
                          ),
                      },
                    ]
                  : []),
                ...(m.status === "sent" && canSend
                  ? [
                      {
                        label: "Forward",
                        icon: "forward" as const,
                        onSelect: () => setForwarding(m),
                      },
                    ]
                  : []),
                ...(m.status === "sent" && m.imageUrl
                  ? [
                      {
                        label: "Download photo",
                        icon: "download" as const,
                        onSelect: () =>
                          void download([{ url: m.imageUrl!, type: "image" }]),
                      },
                    ]
                  : []),
                ...(m.status === "sent" && m.videoUrl
                  ? [
                      {
                        label: "Download video",
                        icon: "download" as const,
                        onSelect: () =>
                          void download([{ url: m.videoUrl!, type: "video" }]),
                      },
                    ]
                  : []),
                ...(m.stickerUrl && m.status === "sent"
                  ? [
                      {
                        label: "Save to my stickers",
                        icon: "star" as const,
                        onSelect: () =>
                          void saveStickerRef.current(m.stickerUrl!),
                      },
                    ]
                  : []),
                ...(m.senderId === user.uid && m.status === "sent" && canEdit(m)
                  ? [
                      {
                        label: "Edit",
                        icon: "edit" as const,
                        onSelect: () => {
                          setReplyTo(null);
                          setEditing(m);
                          setText(m.text);
                          requestAnimationFrame(() => {
                            const el = document.getElementById(
                              "chat-input",
                            ) as HTMLTextAreaElement | null;
                            el?.focus();
                            el?.setSelectionRange(m.text.length, m.text.length);
                          });
                        },
                      },
                    ]
                  : []),
                ...(m.senderId === user.uid && m.status === "sent"
                  ? [
                      {
                        label: "Delete message",
                        icon: "trash" as const,
                        danger: true,
                        onSelect: () =>
                          void deleteMessage(
                            db,
                            chatId,
                            m.id,
                            !!m.audioUrl,
                            !!m.videoUrl,
                          ).catch((e) => toast(friendlyError(e), "error")),
                      },
                    ]
                  : []),
                ...(chat.type === "room" &&
                m.senderId !== user.uid &&
                m.status === "sent"
                  ? [
                      {
                        label: "Report message",
                        icon: "flag" as const,
                        onSelect: () => setReporting(m),
                      },
                    ]
                  : []),
                ...(chat.type === "room" &&
                m.senderId !== user.uid &&
                m.status === "sent" &&
                canModerate(role, chat.townId ?? "")
                  ? [
                      {
                        label: "Remove (moderator)",
                        icon: "shield" as const,
                        danger: true,
                        onSelect: () =>
                          void api(
                            `/admin/chats/${chatId}/messages/${m.id}/remove`,
                            { json: { note: "" } },
                          )
                            .then(() => toast("Message removed."))
                            .catch((e) => toast(friendlyError(e), "error")),
                      },
                    ]
                  : []),
              ]}
            />
          </Fragment>
        );
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    messages,
    chat,
    blocked,
    user.uid,
    chatId,
    canSend,
    lastMineId,
    isRoom,
    othersReadAt,
    role,
    clearedAt,
    unreadFrom,
    unreadCount,
  ]);

  if (chat === undefined || messages === null) return <PageSpinner />;
  if (chat === null)
    return <EmptyState title="Chat not found" icon="message" />;

  const sendSticker = async (s: { sticker?: string; stickerUrl?: string }) => {
    try {
      const quote = replyTo
        ? {
            id: replyTo.id,
            senderId: replyTo.senderId,
            text: replyTo.text || describe(replyTo),
          }
        : null;
      setReplyTo(null);
      await sendMessage(db, user.uid, chatId, "", null, null, {
        replyTo: quote,
        ...s,
      });
    } catch (e) {
      toast(
        /permission/i.test(String(e))
          ? "Slow down a little — one message per second."
          : friendlyError(e),
        "error",
      );
    }
  };
  const saveEdit = async (m: Message) => {
    const body = text.trim();
    if (!body) {
      toast(
        "A message cannot be empty. To remove it, hold it and tap Delete message.",
        "error",
      );
      return;
    }
    if (body === m.text) {
      cancelEdit();
      return;
    }
    if (!canEdit(m)) {
      toast(
        "Messages can only be edited within 15 minutes of sending.",
        "error",
      );
      cancelEdit();
      return;
    }
    setSending(true);
    // The new text shows in the bubble at once, so close the edit bar at once too, like sending does
    // (on a slow or offline connection the server may answer much later); it comes back if the edit fails.
    cancelEdit();
    try {
      await editMessage(db, chatId, m.id, body, chat.lastMessage?.id === m.id);
    } catch (e) {
      // Back to editing, unless a new message is already being typed.
      if (!textRef.current) {
        setEditing(m);
        setText(body);
      }
      toast(
        /permission/i.test(String(e))
          ? "Could not edit: messages can only be edited within 15 minutes of sending."
          : friendlyError(e),
        "error",
      );
    } finally {
      setSending(false);
    }
  };
  const cancelEdit = () => {
    setEditing(null);
    setText("");
  };
  const send = async (
    imageUrl: string | null = null,
    video: { url: string; posterUrl: string | null } | null = null,
  ) => {
    if (editing && !imageUrl && !video) return saveEdit(editing);
    const body = text.trim();
    const media = !!imageUrl || !!video;
    if (!body && !media) return;
    if (body.length > EXTRA_LIMITS.messageMax) {
      toast(
        `This message is too long (${body.length.toLocaleString()} characters). Split it into two.`,
        "error",
      );
      return;
    }
    setSending(true);
    if (!media) setText(""); // clear at once, like other chat apps; restored if sending fails
    try {
      const quote = replyTo
        ? {
            id: replyTo.id,
            senderId: replyTo.senderId,
            text: replyTo.text || describe(replyTo),
          }
        : null;
      setReplyTo(null);
      if (lastTyping.current) {
        lastTyping.current = 0;
        void setTyping(db, user.uid, chatId, false).catch(() => {});
      }
      try {
        await sendMessage(db, user.uid, chatId, body, imageUrl, null, {
          replyTo: quote,
          video,
        });
      } catch (e) {
        // Older database rules took at most 2,000 characters: send a long message in parts rather than not at all.
        if (
          media ||
          body.length <= OLD_MESSAGE_MAX ||
          !/permission/i.test(String(e))
        )
          throw e;
        const parts = splitMessage(body, OLD_MESSAGE_MAX);
        for (const [i, part] of parts.entries()) {
          await new Promise((r) => setTimeout(r, 1100)); // one message per second
          await sendMessage(
            db,
            user.uid,
            chatId,
            part,
            null,
            null,
            i === 0 ? { replyTo: quote } : {},
          );
        }
        toast(`Long message sent in ${parts.length} parts.`);
      }
      if (media) setText("");
    } catch (e) {
      if (!media) setText((t) => t || body);
      toast(
        /permission/i.test(String(e))
          ? chat.type === "dm"
            ? "Message not sent. Wait a second and try again (or this person may not accept messages from you)."
            : "Message not sent. Wait a second and try again."
          : friendlyError(e),
        "error",
      );
    } finally {
      setSending(false);
    }
  };

  /** A video from the phone: checked, made smaller if it is big, uploaded with progress, then sent. */
  const sendVideo = async (file: File) => {
    if (!["video/mp4", "video/quicktime", "video/webm"].includes(file.type))
      return toast("Use an MP4, MOV or WebM video.", "error");
    if (file.size > EXTRA_LIMITS.videoMaxBytes)
      return toast("Videos can be at most 50 MB. Try a shorter clip.", "error");
    setUploading(true);
    setVideoProgress(0);
    try {
      const info = await inspectVideo(file);
      if (
        Number.isFinite(info.duration) &&
        info.duration > EXTRA_LIMITS.videoMaxSeconds + 1
      )
        throw new Error("Videos can be at most 3 minutes long.");
      let posterUrl: string | null = null;
      if (info.poster) {
        const poster = await preparePhoto(
          new File([info.poster], "poster.webp", { type: info.poster.type }),
          480,
          EXTRA_LIMITS.imageMaxBytes,
        ).catch(() => null);
        if (poster)
          posterUrl = await uploadWithProgress(
            "/uploads/image",
            poster,
            () => {},
          ).catch(() => null);
      }
      const small = await compressVideo(file, info, (f) =>
        setVideoProgress(f * 0.4),
      );
      const base = small.blob === file ? 0 : 0.4;
      const url = await uploadWithProgress(
        "/uploads/video?to=chat",
        new Blob([small.blob], {
          type: small.blob === file ? file.type : small.type,
        }),
        (f) => setVideoProgress(base + f * (1 - base)),
      );
      await send(null, { url, posterUrl });
    } catch (e) {
      toast(
        e instanceof Error && !("code" in e) && !("status" in e)
          ? e.message
          : friendlyError(e),
        "error",
      );
    } finally {
      setUploading(false);
      setVideoProgress(null);
    }
  };

  // A wallpaper is on: short notes on it get a light pill so they stay readable.
  const papered = !!wallpaper;
  const sendPhoto = async (picked: File | undefined) => {
    if (picked?.type.startsWith("video/")) return sendVideo(picked);
    const file =
      picked &&
      (await crop(picked, {
        shapes: ["free", "square", "portrait", "wide"],
        draw: true,
        title: "Edit photo",
      }));
    if (!file) return;
    setUploading(true);
    try {
      const blob = await preparePhoto(
        file,
        EXTRA_LIMITS.imageMaxPixels,
        EXTRA_LIMITS.imageMaxBytes,
      );
      const { url } = await api<{ url: string }>("/uploads/image", {
        body: blob,
        contentType: blob.type,
      });
      await send(url);
    } catch (e) {
      toast(
        e instanceof Error && !("code" in e) && !("status" in e)
          ? e.message
          : friendlyError(e),
        "error",
      );
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="relative flex min-h-[100dvh] flex-col sm:min-h-[calc(100vh-11rem)]">
      <ChatWallpaperLayer chatId={chatId} />
      {/* Like WhatsApp: the top of the screen shows who you're talking to (no app banner in a conversation). */}
      <div
        ref={headerRef}
        className="chat-head sticky top-0 z-20 -mx-4 border-b border-sand-200 bg-white px-4 pt-[calc(8px+env(safe-area-inset-top))] sm:pt-2"
      >
        <PageHeader
          title={
            chat.type === "dm" && other ? (
              <Link
                to={`/u/${other.username}`}
                className="flex items-center gap-2"
              >
                <span className="relative">
                  <Avatar
                    url={other.photoUrl}
                    name={other.displayName}
                    size={36}
                  />
                  {isOnline(other.lastActiveAt) && (
                    <span className="absolute bottom-0 right-0 h-3 w-3 rounded-full bg-green-500 ring-2 ring-white" />
                  )}
                </span>
                <span className="min-w-0">
                  <span className="flex items-center gap-1">
                    <span className="truncate">{other.displayName}</span>{" "}
                    {(other.verified || other.official) && (
                      <VerifiedBadge
                        gold={!!other.official}
                        className="h-4 w-4"
                      />
                    )}
                  </span>
                  <span className="block text-xs font-normal text-gray-600">
                    {typingUids.length ? (
                      <span className="font-semibold text-brand-600">
                        typing…
                      </span>
                    ) : chat.byAdmin && chat.byAdmin === otherUid ? (
                      <span className="font-semibold text-amber-700">
                        Siwu Connect admin
                      </span>
                    ) : (
                      (activeLabel(other.lastActiveAt) ?? "")
                    )}
                  </span>
                </span>
              </Link>
            ) : chat.type === "group" ? (
              <button
                type="button"
                onClick={() => setGroupInfo(true)}
                aria-label="Group info"
                className="flex min-w-0 items-center gap-2 text-left"
              >
                <Avatar url={chat.photoUrl} name={title} size={36} />
                <span className="min-w-0">
                  <span className="block truncate">{title}</span>
                  <span className="block text-xs font-normal text-gray-600">
                    {typingUids.length ? (
                      <span className="font-semibold text-brand-600">
                        <Name uid={typingUids[0]!} me={user.uid} /> is typing…
                      </span>
                    ) : (
                      `${chat.members.length} members · tap for group info`
                    )}
                  </span>
                </span>
              </button>
            ) : chat.type === "room" ? (
              <RoomTitle townId={chat.townId ?? ""} title={title} />
            ) : (
              title
            )
          }
          back
          actions={
            <span className="flex items-center">
              <WallpaperButton chatId={chatId} />
              {chat.type === "group" && (
                <GroupMenu chat={chat} info={groupInfo} onInfo={setGroupInfo} />
              )}
            </span>
          }
        />
      </div>
      {chat.type === "room" && (
        <p
          className={`relative mb-2 mt-2 text-xs text-gray-600 ${papered ? "self-center rounded-full bg-white/85 px-3 py-1 text-center" : ""}`}
        >
          Visible to all Siwu Connect members. Be kind — the community rules
          apply.
        </p>
      )}
      {awaitingMyAnswer && (
        <div
          role="status"
          className="relative mt-2 rounded-2xl bg-gold-100 p-3 text-sm text-gray-900"
        >
          <p>
            <strong>{other?.displayName ?? "This member"}</strong> sent you a
            message request. Read it below, then decide.
          </p>
          <div className="mt-2 flex gap-2">
            <Button
              small
              onClick={() =>
                void answerMessageRequest(
                  db,
                  chatId,
                  request!.from,
                  true,
                ).catch((e) => toast(friendlyError(e), "error"))
              }
            >
              Accept
            </Button>
            <Button
              small
              variant="secondary"
              onClick={() =>
                void answerMessageRequest(db, chatId, request!.from, false)
                  .then(() =>
                    toast(
                      "Request declined. They can no longer write to you here.",
                    ),
                  )
                  .catch((e) => toast(friendlyError(e), "error"))
              }
            >
              Decline
            </Button>
          </div>
        </div>
      )}
      {request?.status === "pending" && request.from === user.uid && (
        <p
          role="status"
          className="relative mt-2 rounded-2xl bg-sand-100 p-3 text-sm text-gray-700"
        >
          ⏳ Message request sent.{" "}
          <strong>{other?.displayName ?? "They"}</strong> will read it and
          decide whether to accept.
        </p>
      )}

      <div className="relative flex-1 space-y-2 pb-3">
        {messages.length >= max && (
          <div className="flex justify-center">
            <Button
              small
              variant="secondary"
              onClick={() => setMax((m) => m + 60)}
            >
              Load earlier messages
            </Button>
          </div>
        )}
        {messages.length === 0 && (
          <p className="py-10 text-center text-sm text-gray-600">
            <span
              className={papered ? "rounded-full bg-white/85 px-3 py-1" : ""}
            >
              No messages yet. Say hello 👋
            </span>
          </p>
        )}
        {messageList}
        {typingUids.length > 0 && (
          <TypingBubble
            uids={typingUids}
            group={chat.type === "group"}
            indent={chat.type !== "dm"}
          />
        )}
        <div ref={bottom} />
      </div>

      <div className="chat-compose sticky bottom-0 -mx-4 border-t border-sand-200 bg-white px-3 pb-[calc(8px+env(safe-area-inset-bottom))] pt-2">
        {awayFromBottom && (
          <button
            type="button"
            onClick={() => {
              stayPut.current = false;
              window.scrollTo({ top: document.documentElement.scrollHeight });
            }}
            aria-label="Go to the latest message"
            className="absolute -top-14 right-3 flex h-11 w-11 items-center justify-center rounded-full bg-white text-xl font-bold text-brand-700 shadow-lg ring-1 ring-sand-200"
          >
            ↓
          </button>
        )}
        {replyTo && canSend && !editing && (
          <ReplyPreview
            m={replyTo}
            me={user.uid}
            onCancel={() => setReplyTo(null)}
          />
        )}
        {editing && canSend && (
          <EditPreview m={editing} onCancel={cancelEdit} />
        )}
        {videoProgress !== null && (
          <div
            className="mb-2 h-1.5 overflow-hidden rounded-full bg-sand-100"
            role="progressbar"
            aria-label="Sending video"
            aria-valuenow={Math.round(videoProgress * 100)}
          >
            <div
              className="h-full bg-brand-600 transition-[width]"
              style={{ width: `${Math.round(videoProgress * 100)}%` }}
            />
          </div>
        )}
        {text.length > EXTRA_LIMITS.messageMax - 1000 && (
          <p className="mb-1 text-right text-xs text-gray-600">
            {text.length.toLocaleString()} /{" "}
            {EXTRA_LIMITS.messageMax.toLocaleString()}
          </p>
        )}
        {tagQuery !== null && canSend && chat && chat.type !== "dm" && (
          <TagPicker
            chat={chat}
            query={tagQuery}
            me={user.uid}
            onPick={pickTag}
          />
        )}
        {picker && canSend && (
          <StickerPicker
            onSticker={(id) => void sendSticker({ sticker: id })}
            onStickerUrl={(url) => void sendSticker({ stickerUrl: url })}
            onEmoji={(e) => onType(text + e)}
          />
        )}
        {canSend ? (
          <form
            className="flex items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              // If the message box was being typed in, keep it focused (and the keyboard up) for the next message.
              const typing = document.activeElement?.id === "chat-input";
              void send();
              if (typing)
                requestAnimationFrame(() =>
                  document
                    .getElementById("chat-input")
                    ?.focus({ preventScroll: true }),
                );
            }}
          >
            <button
              type="button"
              onClick={() => setPicker((x) => !x)}
              className={`rounded-full p-2 text-2xl leading-none hover:bg-brand-50 ${picker ? "bg-brand-50" : "grayscale-[40%]"}`}
              aria-label="Stickers and emoji"
              aria-expanded={picker}
            >
              😊
            </button>
            <button
              type="button"
              onClick={() => setAttaching(true)}
              disabled={uploading}
              className="rounded-full p-2.5 text-brand-700 hover:bg-brand-50 disabled:opacity-50"
              aria-label="Send a photo or video"
            >
              <Icon name="camera" />
            </button>
            <AttachSheet
              open={attaching}
              onClose={() => setAttaching(false)}
              onFile={(f) => void sendPhoto(f)}
              galleryLabel="Choose photo or video to send"
            />
            <label htmlFor="chat-input" className="sr-only">
              Message
            </label>
            <textarea
              id="chat-input"
              rows={1}
              value={text}
              onChange={(e) => {
                onType(e.target.value);
                watchTag(e.target);
                // Grows with the message (up to a few lines, then scrolls).
                e.target.style.height = "auto";
                e.target.style.height = `${Math.min(e.target.scrollHeight, 128)}px`;
              }}
              onKeyDown={(e) => {
                // Enter starts a new line (like WhatsApp); the Send button sends. On a computer, Ctrl+Enter sends.
                if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
                  e.preventDefault();
                  void send();
                }
              }}
              enterKeyHint="enter"
              maxLength={EXTRA_LIMITS.messageMax}
              placeholder={
                uploading
                  ? videoProgress !== null
                    ? `Sending video… ${Math.round(videoProgress * 100)}%`
                    : "Sending photo…"
                  : "Message"
              }
              className="max-h-32 min-h-[44px] flex-1 resize-none rounded-2xl bg-sand-100 px-4 py-2.5 text-base outline-none focus:ring-2 focus:ring-brand-200"
            />
            {!text.trim() && canRecordVoice() ? (
              <VoiceRecorder
                disabled={sending || uploading}
                onError={(msg) => toast(msg, "error")}
                onSend={(audio) =>
                  sendMessage(db, user.uid, chatId, "", null, audio)
                }
              />
            ) : (
              <button
                type="submit"
                disabled={sending || !text.trim()}
                // Keep the keyboard open: tapping Send must not take the focus away from the message box.
                onPointerDown={(e) => e.preventDefault()}
                onMouseDown={(e) => e.preventDefault()}
                className="flex h-11 w-11 items-center justify-center rounded-full bg-brand-600 text-white disabled:opacity-40"
                aria-label="Send"
              >
                <Icon name="share" className="h-5 w-5" />
              </button>
            )}
          </form>
        ) : (
          <p className="py-2 text-center text-sm text-gray-600">
            {blockedOther
              ? "You blocked this person. Unblock them in Settings to send messages."
              : awaitingMyAnswer
                ? "Accept the request above to reply."
                : request?.status === "declined"
                  ? request.from === user.uid
                    ? "Your message request was not accepted."
                    : "You declined this message request."
                  : notFriends
                    ? "You are not friends any more. Send a friend request from their profile to chat again."
                    : "You cannot send messages while suspended."}
          </p>
        )}
      </div>

      {forwarding && (
        <SendToChatDialog
          open
          onClose={() => setForwarding(null)}
          forward={forwarding}
        />
      )}
      {reporting && (
        <ReportDialog
          open
          onClose={() => setReporting(null)}
          target={{
            targetType: "message",
            targetId: reporting.id,
            targetPath: `chats/${chatId}/messages/${reporting.id}`,
            townId: chat.townId ?? "all",
          }}
        />
      )}
    </div>
  );
}

function SharedPost({
  post,
  mine,
}: {
  post: NonNullable<Message["post"]>;
  mine: boolean;
}) {
  const { data: author } = useProfileById(post.authorId);
  return (
    <Link
      to={`/p/${post.id}`}
      className={`mb-1.5 block w-60 max-w-full overflow-hidden rounded-xl ${mine ? "bg-white/15" : "bg-sand-100"}`}
    >
      {post.imageUrl && (
        <img
          src={post.imageUrl}
          alt=""
          loading="lazy"
          className="h-32 w-full object-cover"
        />
      )}
      <span className="block px-2.5 py-2">
        <span className="flex items-center gap-1.5 text-xs font-bold">
          <Avatar
            url={author?.photoUrl}
            name={author?.displayName ?? "…"}
            size={18}
          />{" "}
          {author?.displayName ?? "…"}
        </span>
        {post.text && (
          <span className="mt-0.5 line-clamp-3 block text-sm opacity-90">
            {post.text}
          </span>
        )}
        <span className="mt-1 block text-[11px] font-semibold opacity-75">
          📝 Tap to open the post
        </span>
      </span>
    </Link>
  );
}

/** Send a post into one or more chats (friends, groups or town chats), with an optional note. */
export function SendToChatDialog({
  open,
  onClose,
  post,
  forward,
}: {
  open: boolean;
  onClose: () => void;
  post?: {
    id: string;
    authorId: string;
    text: string;
    imageUrl: string | null;
  };
  /** Forward this chat message (like WhatsApp: marked "Forwarded"). */
  forward?: Message;
}) {
  const { user } = useMe();
  const toast = useToast();
  const { rooms, dms } = useChats();
  const [picked, setPicked] = useState<string[]>([]);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const chats = [
    ...(dms ?? []),
    ...[...(rooms ?? [])].sort(
      (a, b) =>
        ROOM_ORDER.indexOf(a.townId ?? "") - ROOM_ORDER.indexOf(b.townId ?? ""),
    ),
  ];
  const send = async () => {
    setBusy(true);
    let sent = 0;
    try {
      for (const id of picked) {
        const go = () =>
          forward
            ? sendMessage(
                db,
                user.uid,
                id,
                forward.text,
                forward.imageUrl ?? null,
                forward.audioUrl
                  ? {
                      url: forward.audioUrl,
                      seconds: forward.audioSeconds ?? 0,
                    }
                  : null,
                {
                  forwarded: true,
                  post: forward.post ?? null,
                  sticker: forward.sticker ?? null,
                  stickerUrl: forward.stickerUrl ?? null,
                  video: forward.videoUrl
                    ? {
                        url: forward.videoUrl,
                        posterUrl: forward.videoPosterUrl ?? null,
                      }
                    : null,
                },
              )
            : sendMessage(
                db,
                user.uid,
                id,
                note.trim().slice(0, 500),
                null,
                null,
                { post },
              );
        // Chat allows one message per second: if you just sent one, wait a moment and try again.
        await go().catch(async () => {
          await new Promise((r) => setTimeout(r, 1300));
          await go();
        });
        sent++;
        if (sent < picked.length) await new Promise((r) => setTimeout(r, 1100)); // one message per second
      }
      toast(
        forward
          ? sent === 1
            ? "Forwarded"
            : `Forwarded to ${sent} chats`
          : sent === 1
            ? "Sent 💬"
            : `Sent to ${sent} chats 💬`,
      );
      setPicked([]);
      setNote("");
      onClose();
    } catch (e) {
      toast(
        sent ? `Sent to ${sent}, then: ${friendlyError(e)}` : friendlyError(e),
        "error",
      );
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={forward ? "Forward to" : "Send in chat"}
    >
      {chats.length === 0 ? (
        <p className="text-sm text-gray-600">
          No chats yet. Add friends from their profile to chat with them.
        </p>
      ) : (
        <ul className="max-h-72 overflow-y-auto" aria-label="Choose chats">
          {chats.map((c) => (
            <ChatPickRow
              key={c.id}
              chat={c}
              me={user.uid}
              checked={picked.includes(c.id)}
              onPick={() =>
                setPicked((p) =>
                  p.includes(c.id) ? p.filter((x) => x !== c.id) : [...p, c.id],
                )
              }
            />
          ))}
        </ul>
      )}
      {!forward && (
        <TextField
          label="Add a message (optional)"
          value={note}
          maxLength={500}
          onChange={(e) => setNote(e.target.value)}
          className="mt-3"
        />
      )}
      <div className="mt-4 flex justify-end gap-2">
        <Button variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button busy={busy} disabled={!picked.length} onClick={send}>
          Send{picked.length > 1 ? ` (${picked.length})` : ""}
        </Button>
      </div>
    </Modal>
  );
}

function ChatPickRow({
  chat,
  me,
  checked,
  onPick,
}: {
  chat: Chat;
  me: string;
  checked: boolean;
  onPick: () => void;
}) {
  const other = chat.type === "dm" ? chat.members.find((m) => m !== me) : null;
  const { data: p } = useProfileById(other);
  const name =
    chat.type === "dm"
      ? (p?.displayName ?? "…")
      : chat.type === "group"
        ? (chat.name ?? "Group")
        : chat.townId === "all"
          ? "All Akpafu"
          : `${townShortName(chat.townId ?? "")} town chat`;
  return (
    <li>
      <button
        onClick={onPick}
        aria-pressed={checked}
        className="flex w-full items-center gap-3 rounded-xl p-2 text-left hover:bg-sand-100"
      >
        {chat.type === "dm" ? (
          <Avatar url={p?.photoUrl} name={name} size={40} />
        ) : chat.photoUrl ? (
          <img
            src={chat.photoUrl}
            alt=""
            className="h-10 w-10 shrink-0 rounded-full object-cover"
          />
        ) : (
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand-600 text-sm font-black text-white">
            {chat.type === "group"
              ? name.slice(0, 2).toUpperCase()
              : chat.townId === "all"
                ? "🌍"
                : "🏡"}
          </span>
        )}
        <span className="min-w-0 flex-1 truncate font-semibold">{name}</span>
        <span
          className={`flex h-6 w-6 items-center justify-center rounded-full border-2 ${checked ? "border-brand-600 bg-brand-600 text-white" : "border-sand-200"}`}
        >
          {checked && <Icon name="check" className="h-4 w-4" />}
        </span>
      </button>
    </li>
  );
}

function Name({ uid, me }: { uid: string; me: string }) {
  const { data } = useProfileById(uid === me ? null : uid);
  return <>{uid === me ? "You" : (data?.displayName.split(" ")[0] ?? "…")}</>;
}

function TypingBubble({
  uids,
  group,
  indent,
}: {
  uids: string[];
  group: boolean;
  indent: boolean;
}) {
  const { user } = useMe();
  return (
    <div
      className={`flex items-center gap-2 ${indent ? "pl-10" : ""}`}
      aria-live="polite"
    >
      <span
        className="flex gap-1 rounded-2xl rounded-bl-md bg-white px-3 py-2.5 shadow-sm ring-1 ring-sand-200"
        aria-hidden="true"
      >
        {[0, 150, 300].map((d) => (
          <span
            key={d}
            className="h-2 w-2 animate-bounce rounded-full bg-gray-400"
            style={{ animationDelay: `${d}ms` }}
          />
        ))}
      </span>
      <span className="text-xs text-gray-600">
        {group ? (
          <>
            <Name uid={uids[0]!} me={user.uid} />
            {uids.length > 1 ? ` and ${uids.length - 1} more are` : " is"}{" "}
            typing…
          </>
        ) : (
          "typing…"
        )}
      </span>
    </div>
  );
}

/** A short description of a message without text (for reply quotes). */
function describe(m: Message): string {
  return m.videoUrl
    ? "🎥 Video"
    : m.audioUrl
      ? "🎤 Voice note"
      : m.sticker || m.stickerUrl
        ? "😀 Sticker"
        : m.post
          ? "📝 Shared a post"
          : "📷 Photo";
}

/** Whether my message's text can still be edited: a text message, not forwarded or a sticker, within 15 minutes. */
function canEdit(m: Message): boolean {
  return (
    !!m.text &&
    !m.sticker &&
    !m.stickerUrl &&
    !m.forwarded &&
    !!m.createdAt &&
    Date.now() - m.createdAt.getTime() < EDIT_WINDOW_MS
  );
}

function EditPreview({ m, onCancel }: { m: Message; onCancel: () => void }) {
  return (
    <div
      className="mb-2 flex items-start gap-2 rounded-xl border-l-4 border-gold-600 bg-gold-100 px-3 py-2"
      role="status"
      aria-label="Editing message"
    >
      <span className="min-w-0 flex-1">
        <span className="block text-xs font-bold text-gold-800">
          ✏️ Editing message
        </span>
        <span className="block truncate text-sm text-gray-700">{m.text}</span>
      </span>
      <button
        type="button"
        onClick={onCancel}
        className="rounded-full px-2 text-lg leading-none text-gray-600"
        aria-label="Cancel editing"
      >
        ×
      </button>
    </div>
  );
}

function ReplyPreview({
  m,
  me,
  onCancel,
}: {
  m: Message;
  me: string;
  onCancel: () => void;
}) {
  return (
    <div className="mb-2 flex items-start gap-2 rounded-xl border-l-4 border-brand-600 bg-sand-100 px-3 py-2">
      <span className="min-w-0 flex-1">
        <span className="block text-xs font-bold text-brand-700">
          Replying to <Name uid={m.senderId} me={me} />
        </span>
        <span className="block truncate text-sm text-gray-700">
          {m.text || describe(m)}
        </span>
      </span>
      <button
        type="button"
        onClick={onCancel}
        className="rounded-full px-2 text-lg leading-none text-gray-600"
        aria-label="Cancel reply"
      >
        ×
      </button>
    </div>
  );
}

/** Long-press (or tap ⋯) actions: quick emoji reactions, reply, and the message's other actions. */
/** The longest message the earlier database rules accepted. */
const OLD_MESSAGE_MAX = 2000;

/** Copies text to the phone's clipboard (with an older fallback for phones without the modern way). */
async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const t = document.createElement("textarea");
    t.value = text;
    t.setAttribute("readonly", "");
    t.style.position = "fixed";
    t.style.opacity = "0";
    document.body.appendChild(t);
    t.select();
    let ok = false;
    try {
      ok = document.execCommand("copy");
    } catch {
      ok = false;
    }
    t.remove();
    return ok;
  }
}

/**
 * The menu for one message (react, reply, copy, forward, delete, …). Opens with a long press on the message (like
 * WhatsApp), a right-click, or the ⋯ button on computers. It is placed next to the message and always fully on screen.
 */
function MessageMenu({
  anchor,
  mine,
  myReaction,
  onReact,
  onReply,
  onMore,
  items,
  canReact,
  onClose,
}: {
  anchor: DOMRect;
  mine: boolean;
  myReaction: string | null;
  onReact: (emoji: string | null) => void;
  onReply: () => void;
  /** "+": every emoji, like Instagram. */
  onMore: () => void;
  items: MenuItem[];
  canReact: boolean;
  onClose: () => void;
}) {
  useBackToClose(true, onClose);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const openedAt = Date.now();
    const close = (e: Event) => {
      if (Date.now() - openedAt < 350) return; // the finger lifting after a long press
      if (
        e instanceof KeyboardEvent
          ? e.key === "Escape"
          : !ref.current?.contains(e.target as Node)
      )
        onClose();
    };
    const shut = () => Date.now() - openedAt > 350 && onClose(); // the menu stays where it opened, so scrolling closes it
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", close);
    window.addEventListener("scroll", shut, { passive: true });
    window.addEventListener("resize", shut);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", close);
      window.removeEventListener("scroll", shut);
      window.removeEventListener("resize", shut);
    };
  }, [onClose]);
  const vw = document.documentElement.clientWidth;
  const vh = window.innerHeight;
  const width = Math.min(296, vw - 16);
  const left = Math.max(
    8,
    Math.min(mine ? anchor.right - width : anchor.left, vw - width - 8),
  );
  const height = (canReact ? 52 + 44 : 0) + items.length * 44;
  // Above the message if it fits under the header, otherwise below it; never off the screen.
  let top = anchor.top - 6 - height;
  if (top < 72) top = Math.min(anchor.bottom + 6, vh - height - 8);
  top = Math.max(8, top);
  const pick = (fn: () => void) => () => {
    onClose();
    fn();
  };
  return createPortal(
    <div
      ref={ref}
      role="menu"
      aria-label="Message options"
      style={{ left, top, width }}
      className="animate-fade-in fixed z-50 overflow-hidden rounded-2xl bg-white shadow-xl ring-1 ring-sand-200"
    >
      {canReact && (
        <div className="flex justify-between border-b border-sand-200 px-2 py-1.5">
          {MESSAGE_REACTIONS.map((r) => (
            <button
              key={r}
              role="menuitem"
              onClick={pick(() => onReact(myReaction === r ? null : r))}
              className={`rounded-full p-1 text-xl transition-transform hover:scale-125 ${myReaction === r ? "bg-brand-50" : ""}`}
              aria-label={`React ${r}`}
            >
              {r}
            </button>
          ))}
          {/* A reaction picked from the full list shows here, highlighted; otherwise "+". */}
          {myReaction &&
          !(MESSAGE_REACTIONS as readonly string[]).includes(myReaction) ? (
            <button
              role="menuitem"
              onClick={pick(() => onReact(null))}
              className="rounded-full bg-brand-50 p-1 text-xl"
              aria-label={`Remove your reaction ${myReaction}`}
            >
              {myReaction}
            </button>
          ) : (
            <button
              role="menuitem"
              onClick={pick(onMore)}
              className="flex h-8 w-8 items-center justify-center rounded-full bg-sand-100 text-xl font-bold leading-none text-gray-600 hover:bg-sand-200"
              aria-label="More reactions"
            >
              +
            </button>
          )}
        </div>
      )}
      {canReact && (
        <button
          role="menuitem"
          onClick={pick(onReply)}
          className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm font-semibold text-gray-900 hover:bg-sand-100"
        >
          <Icon name="back" className="h-4 w-4" /> Reply
        </button>
      )}
      {items.map((it) => (
        <button
          key={it.label}
          role="menuitem"
          onClick={pick(it.onSelect)}
          className={`flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm font-semibold hover:bg-sand-100 ${it.danger ? "text-red-700" : "text-gray-900"}`}
        >
          <Icon name={it.icon} className="h-4 w-4" /> {it.label}
        </button>
      ))}
    </div>,
    document.body,
  );
}

/** Very long messages show the start, with "Read more" (like WhatsApp). */
const LONG_MESSAGE = 900;

/** "@" in a group or town chat: people to tag (group members, or members of the town for a town chat). */
function TagPicker({
  chat,
  query: q,
  me,
  onPick,
}: {
  chat: Chat;
  query: string;
  me: string;
  onPick: (p: Profile) => void;
}) {
  const room = chat.type === "room";
  const members = useQuery({
    queryKey: ["tagMembers", chat.id, chat.members.join()],
    queryFn: async () =>
      (
        await Promise.all(
          chat.members
            .filter((u) => u !== me)
            .map((u) => fetchProfile(u).catch(() => null)),
        )
      ).filter((p): p is Profile => !!p),
    enabled: !room,
    staleTime: 5 * 60_000,
  });
  const search = useQuery({
    queryKey: ["tagSearch", q],
    queryFn: () => searchPeople(q),
    enabled: room && q.length >= 2,
    staleTime: 60_000,
  });
  const term = q.toLowerCase();
  const list = room
    ? (search.data ?? []).filter(
        (p) =>
          p.uid !== me &&
          p.status === "active" &&
          (chat.townId === "all" || p.hometownId === chat.townId),
      )
    : (members.data ?? []).filter(
        (p) =>
          !term ||
          p.username.includes(term) ||
          p.displayName
            .toLowerCase()
            .split(/\s+/)
            .some((w) => w.startsWith(term)),
      );
  return (
    <div
      role="listbox"
      aria-label="Tag someone"
      className="mb-2 max-h-56 overflow-y-auto rounded-2xl bg-white shadow-lg ring-1 ring-sand-200"
    >
      {list.length === 0 ? (
        <p className="px-4 py-3 text-sm text-gray-600">
          {room && q.length < 2
            ? "Type a name to tag someone from this town."
            : members.isPending && !room
              ? "Loading members…"
              : "No one found."}
        </p>
      ) : (
        list.slice(0, 8).map((p) => (
          <button
            key={p.uid}
            type="button"
            role="option"
            aria-selected="false"
            // Keeps the keyboard open: the tap doesn't take focus from the message box.
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onPick(p)}
            className="flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-sand-100"
          >
            <Avatar url={p.photoUrl} name={p.displayName} size={34} />
            <span className="min-w-0">
              <span className="block truncate text-sm font-semibold text-gray-900">
                {p.displayName}
              </span>
              <span className="block truncate text-xs text-gray-600">
                @{p.username}
              </span>
            </span>
          </button>
        ))
      )}
    </div>
  );
}

/**
 * Swipe a message to the right to reply to it, like WhatsApp. The message follows the finger (up to 80 px) and a
 * reply arrow fades in; past 60 px the phone buzzes once and letting go starts the reply. Up-and-down scrolling is
 * left to the browser; only a clearly sideways move counts.
 */
function useSwipeToReply(onReply: (() => void) | null, cancelHold: () => void) {
  const row = useRef<HTMLDivElement>(null);
  const icon = useRef<HTMLSpanElement>(null);
  const st = useRef<{
    x: number;
    y: number;
    dx: number;
    on: boolean | null;
    buzzed: boolean;
  } | null>(null);
  const paint = (dx: number, animate: boolean) => {
    const kids = row.current
      ? (Array.from(row.current.children) as HTMLElement[]).filter(
          (el) => el !== icon.current,
        )
      : [];
    for (const el of kids) {
      el.style.transition = animate ? "transform 180ms ease-out" : "none";
      el.style.transform = dx ? `translateX(${dx}px)` : "";
    }
    if (icon.current) {
      icon.current.style.transition = animate
        ? "opacity 180ms, transform 180ms"
        : "none";
      icon.current.style.opacity = String(Math.min(1, dx / 60));
      icon.current.style.transform = `translateY(-50%) scale(${0.6 + Math.min(1, dx / 60) * 0.4})`;
    }
  };
  return {
    row,
    icon,
    start: (e: TouchEvent) => {
      if (!onReply || e.touches.length !== 1) return;
      const t = e.touches[0]!;
      // Not from the very left edge: that's Android's Back gesture.
      if (t.clientX < 24) return;
      st.current = {
        x: t.clientX,
        y: t.clientY,
        dx: 0,
        on: null,
        buzzed: false,
      };
    },
    move: (e: TouchEvent) => {
      const s = st.current;
      const t = e.touches[0];
      if (!s || !t) return;
      const dx = t.clientX - s.x;
      const dy = t.clientY - s.y;
      if (s.on === null) {
        if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
        s.on = dx > 0 && Math.abs(dx) > Math.abs(dy) * 1.5;
        if (!s.on) {
          st.current = null;
          return;
        }
        cancelHold();
      }
      s.dx = Math.max(0, Math.min(80, dx * 0.8));
      if (s.dx >= 60 && !s.buzzed) {
        s.buzzed = true;
        navigator.vibrate?.(10);
      }
      paint(s.dx, false);
    },
    end: () => {
      const s = st.current;
      st.current = null;
      if (!s?.on) return;
      paint(0, true);
      if (s.dx >= 60) onReply?.();
    },
  };
}

function Bubble({
  m,
  mine,
  me,
  chatId,
  showSender,
  avatarSpace,
  items,
  onReply,
  seen,
  canReact,
  isNew = false,
  onQuote,
}: {
  m: Message;
  mine: boolean;
  me: string;
  chatId: string;
  showSender: boolean;
  /** Group and town chats keep room on the left for the sender's picture; private chats don't need it. */
  avatarSpace: boolean;
  items: MenuItem[];
  onReply: () => void;
  /** Tapping the quoted message: go to it. */
  onQuote: (id: string) => void;
  seen: string | null;
  canReact: boolean;
  /** Arrived while the chat is open: slides in gently. */
  isNew?: boolean;
}) {
  const { profile: myProfile } = useMe();
  const toast = useToast();
  const { data: sender } = useProfileById(showSender ? m.senderId : null);
  const gone = m.status !== "sent";
  const reactions = Object.entries(m.reactions ?? {});
  const counts = reactions.reduce<Record<string, number>>(
    (acc, [, e]) => ({ ...acc, [e]: (acc[e] ?? 0) + 1 }),
    {},
  );
  const myReaction = m.reactions?.[me] ?? null;
  const react = (emoji: string | null) =>
    void reactToMessage(db, me, chatId, m.id, emoji).catch((e) =>
      toast(friendlyError(e), "error"),
    );
  const [menu, setMenu] = useState<DOMRect | null>(null);
  const [whoReacted, setWhoReacted] = useState(false);
  const [moreReactions, setMoreReactions] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const closeMenu = useCallback(() => setMenu(null), []);
  const box = useRef<HTMLDivElement>(null);
  const hold = useRef<{ timer: number; x: number; y: number } | null>(null);
  const held = useRef(false);
  const openMenu = () => {
    if (gone || !box.current) return;
    navigator.vibrate?.(12);
    setMenu(box.current.getBoundingClientRect());
  };
  const endHold = () => {
    if (hold.current) window.clearTimeout(hold.current.timer);
    hold.current = null;
  };
  const longText = !!m.text && m.text.length > LONG_MESSAGE && !expanded;
  const text = longText
    ? `${m.text.slice(0, LONG_MESSAGE - 200).trimEnd()}…`
    : m.text;
  const swipe = useSwipeToReply(gone ? null : onReply, endHold);
  return (
    <div
      ref={swipe.row}
      data-no-swipe
      onTouchStart={swipe.start}
      onTouchMove={swipe.move}
      onTouchEnd={swipe.end}
      onTouchCancel={swipe.end}
      className={`relative flex touch-pan-y items-end gap-2 ${mine ? "justify-end" : "justify-start"} ${isNew ? (mine ? "animate-msg-in-right" : "animate-msg-in-left") : ""}`}
    >
      <span
        ref={swipe.icon}
        aria-hidden="true"
        className="pointer-events-none absolute left-0 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full bg-sand-100 text-brand-700 opacity-0 dark:bg-white/10 dark:text-white"
      >
        <Icon name="back" className="h-4 w-4" />
      </span>
      {!mine && avatarSpace && (
        // Beside the sender's name at the top (not at the bottom, where it looked like the next message's).
        <span className="w-8 shrink-0 self-start">
          {showSender &&
            (sender ? (
              <Link
                to={`/u/${sender.username}`}
                aria-label={`${sender.displayName}'s profile`}
              >
                <Avatar
                  url={sender.photoUrl}
                  name={sender.displayName}
                  size={32}
                />
              </Link>
            ) : (
              <Avatar url={null} name="?" size={32} />
            ))}
        </span>
      )}
      <div
        className={`group max-w-[78%] ${mine ? "items-end" : "items-start"} flex flex-col`}
      >
        {showSender && !mine && sender && (
          <Link
            to={`/u/${sender.username}`}
            className="mb-0.5 ml-1 text-xs font-bold text-brand-700"
          >
            {sender.displayName}{" "}
            {(sender.verified || sender.official) && (
              <VerifiedBadge gold={!!sender.official} className="h-3 w-3" />
            )}
          </Link>
        )}
        <div className="flex items-center gap-1">
          {mine && !gone && <MoreButton open={!!menu} onOpen={openMenu} />}
          <div
            ref={box}
            data-message={m.id}
            // Hold a message to see its options (like WhatsApp). Right-click does the same on a computer.
            onContextMenu={(e) => {
              if (gone) return;
              e.preventDefault();
              if (!menu) openMenu();
            }}
            onPointerDown={(e) => {
              if (e.pointerType === "mouse" || gone) return;
              held.current = false;
              endHold();
              hold.current = {
                x: e.clientX,
                y: e.clientY,
                timer: window.setTimeout(() => {
                  held.current = true;
                  hold.current = null;
                  openMenu();
                }, 450),
              };
            }}
            onPointerMove={(e) => {
              if (
                hold.current &&
                Math.hypot(
                  e.clientX - hold.current.x,
                  e.clientY - hold.current.y,
                ) > 10
              )
                endHold();
            }}
            onPointerUp={endHold}
            onPointerCancel={endHold}
            onClickCapture={(e) => {
              // The tap that ends a long press doesn't also open a link or photo.
              if (held.current) {
                e.preventDefault();
                e.stopPropagation();
                held.current = false;
              }
            }}
            className={`transition-[filter,box-shadow] [-webkit-touch-callout:none] [@media(pointer:coarse)]:select-none ${menu ? "brightness-95" : ""} ${
              !gone && (m.sticker || m.stickerUrl) && !m.replyTo
                ? "py-1"
                : `rounded-2xl px-3 py-2 text-[15px] shadow-sm v2:rounded-[20px] v2:px-3.5 v2:py-2.5 ${
                    gone
                      ? "bg-sand-100 italic text-gray-500"
                      : mine
                        ? "rounded-br-md bg-brand-600 text-white v2:rounded-br-md v2:bg-brand-700"
                        : "rounded-bl-md bg-white text-gray-900 ring-1 ring-sand-200 v2:rounded-bl-md v2:ring-0"
                  }`
            } ${menu ? "ring-2 ring-brand-300" : ""}`}
          >
            {gone ? (
              m.status === "removed" ? (
                "Message removed by a moderator"
              ) : (
                "Message deleted"
              )
            ) : (
              <>
                {m.forwarded && (
                  <span
                    className={`mb-0.5 flex items-center gap-1 text-xs italic ${mine ? "text-white/80" : "text-gray-500"}`}
                  >
                    <Icon name="forward" className="h-3 w-3" /> Forwarded
                  </span>
                )}
                {m.replyTo && (
                  <button
                    type="button"
                    onClick={() => onQuote(m.replyTo!.id)}
                    aria-label="Go to the message this replies to"
                    className={`mb-1.5 block w-full rounded-lg border-l-4 px-2 py-1 text-left text-xs ${mine ? "border-white/70 bg-white/15" : "border-brand-600 bg-sand-100"}`}
                  >
                    <span className="block font-bold">
                      <Name uid={m.replyTo.senderId} me={me} />
                    </span>
                    <span className="line-clamp-2 opacity-90">
                      {m.replyTo.text}
                    </span>
                  </button>
                )}
                {m.story && <StoryQuote story={m.story} mine={mine} />}
                {m.post && <SharedPost post={m.post} mine={mine} />}
                {m.imageUrl && <ChatPhoto url={m.imageUrl} />}
                {m.videoUrl && (
                  <ChatVideo
                    url={m.videoUrl}
                    poster={m.videoPosterUrl ?? null}
                  />
                )}
                {m.audioUrl && (
                  <VoicePlayer
                    url={m.audioUrl}
                    seconds={m.audioSeconds}
                    light={mine}
                  />
                )}
                {(m.sticker || m.stickerUrl) && (
                  <StickerView id={m.sticker} url={m.stickerUrl} />
                )}
                {m.text &&
                  (mine ? (
                    <RichText text={text} light />
                  ) : (
                    <RichText text={text} me={myProfile.username} />
                  ))}
                {longText && (
                  <button
                    type="button"
                    onClick={() => setExpanded(true)}
                    className={`mt-1 text-sm font-bold ${mine ? "text-white underline" : "text-brand-700"}`}
                  >
                    Read more
                  </button>
                )}
              </>
            )}
          </div>
          {!mine && !gone && <MoreButton open={!!menu} onOpen={openMenu} />}
        </div>
        {menu && (
          <MessageMenu
            anchor={menu}
            mine={mine}
            myReaction={myReaction}
            onReact={react}
            onReply={onReply}
            onMore={() => setMoreReactions(true)}
            items={items}
            canReact={canReact}
            onClose={closeMenu}
          />
        )}
        {reactions.length > 0 && !gone && (
          // Tap the reactions to see who reacted (and take back your own), like WhatsApp.
          <button
            type="button"
            onClick={() => setWhoReacted(true)}
            aria-label={`See who reacted (${reactions.length})`}
            className={`hit -mt-1.5 flex gap-1 ${mine ? "mr-2" : "ml-2"}`}
          >
            {Object.entries(counts).map(([e, n]) => (
              <span
                key={e}
                className={`rounded-full bg-white px-1.5 text-sm shadow ring-1 ${myReaction === e ? "ring-brand-400" : "ring-sand-200"}`}
              >
                {e}
                {n > 1 && (
                  <span className="ml-0.5 text-xs text-gray-600">{n}</span>
                )}
              </span>
            ))}
          </button>
        )}
        <Modal
          open={moreReactions}
          onClose={() => setMoreReactions(false)}
          title="React with any emoji"
        >
          <div
            role="group"
            aria-label="All emoji"
            className="grid max-h-[55vh] grid-cols-7 gap-1 overflow-y-auto"
          >
            {moreReactions &&
              reactionEmoji().map((e) => (
                <button
                  key={e}
                  type="button"
                  onClick={() => {
                    setMoreReactions(false);
                    react(myReaction === e ? null : e);
                  }}
                  aria-label={`React ${e}`}
                  aria-pressed={myReaction === e}
                  className={`rounded-xl p-1.5 text-2xl transition-transform active:scale-125 ${myReaction === e ? "bg-brand-50 ring-2 ring-brand-300" : "hover:bg-sand-100"}`}
                >
                  {e}
                </button>
              ))}
          </div>
        </Modal>
        <MessageReactionsDialog
          open={whoReacted}
          onClose={() => setWhoReacted(false)}
          reactions={reactions}
          me={me}
          onRemoveMine={canReact && myReaction ? () => react(null) : null}
        />
        <span className="mx-1 mt-0.5 text-[11px] text-gray-500">
          {m.status === "sent" && !!m.editedAt && (
            <span className="italic">edited · </span>
          )}
          {m.createdAt
            ? m.createdAt.toLocaleTimeString("en-GB", {
                hour: "2-digit",
                minute: "2-digit",
              })
            : "sending…"}
          {seen && (
            <span
              className={seen === "Seen" ? " font-semibold text-brand-600" : ""}
            >
              {" "}
              · {seen === "Seen" ? "✓✓ Seen" : "✓ Sent"}
            </span>
          )}
        </span>
      </div>
    </div>
  );
}

/** "Replied to a story": tap to watch it again while it lasts (24 hours). */
function StoryQuote({
  story,
  mine,
}: {
  story: NonNullable<Message["story"]>;
  mine: boolean;
}) {
  const toast = useToast();
  const [open, setOpen] = useState<Story | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <>
      <button
        type="button"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          const s = await fetchStory(story.id);
          setBusy(false);
          if (s) setOpen(s);
          else toast("This story has ended. Stories last 24 hours.", "error");
        }}
        aria-label="Open the story"
        className={`mb-1.5 flex w-full items-center gap-2 rounded-lg px-2 py-1 text-left text-xs ${mine ? "bg-white/15" : "bg-sand-100"} ${busy ? "opacity-60" : ""}`}
      >
        {story.url && (
          <img
            src={story.url}
            alt=""
            className="h-10 w-8 rounded object-cover"
          />
        )}
        <span className="min-w-0">
          <span className="block font-bold">Replied to a story</span>
          {story.text && (
            <span className="line-clamp-1 opacity-90">{story.text}</span>
          )}
        </span>
      </button>
      {open &&
        createPortal(
          <SingleStoryViewer story={open} onClose={() => setOpen(null)} />,
          document.body,
        )}
    </>
  );
}

/** The ⋯ next to a message, for computers (on phones, hold the message instead). */
function MoreButton({ open, onOpen }: { open: boolean; onOpen: () => void }) {
  return (
    <button
      onClick={() => !open && onOpen()}
      className="rounded-full p-1.5 text-gray-400 hover:bg-sand-100 hover:text-gray-700 [@media(pointer:coarse)]:hidden"
      aria-label="Message actions"
      aria-expanded={open}
    >
      <Icon name="more" className="h-4 w-4" />
    </button>
  );
}

/** A video in a message: its preview picture until played (saves data), then plays right in the chat. */
function ChatVideo({ url, poster }: { url: string; poster: string | null }) {
  return (
    <video
      src={url}
      poster={poster ?? undefined}
      controls
      playsInline
      preload={poster ? "none" : "metadata"}
      aria-label="Video"
      className="mb-1 max-h-80 w-64 max-w-full rounded-xl bg-black"
    />
  );
}

/**
 * A photo in a message. Tapping opens it whole inside the app (not as a raw file on the API address, which
 * would leave the Android app showing a browser bar).
 */
function ChatPhoto({ url }: { url: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="View photo"
        className="block"
      >
        {/* A fixed frame, so the chat doesn't jump while the photo loads (tap to see it whole). */}
        <img
          src={url}
          alt=""
          className="mb-1 h-56 w-56 max-w-full rounded-xl bg-sand-100 object-cover"
          loading="lazy"
          decoding="async"
        />
      </button>
      {open &&
        createPortal(
          <Lightbox images={[url]} start={0} onClose={() => setOpen(false)} />,
          document.body,
        )}
    </>
  );
}

/** Who reacted to a chat message, with their emoji; your own row can be taken back. Profiles are usually cached already. */
function MessageReactionsDialog({
  open,
  onClose,
  reactions,
  me,
  onRemoveMine,
}: {
  open: boolean;
  onClose: () => void;
  reactions: [string, string][];
  me: string;
  onRemoveMine: (() => void) | null;
}) {
  const rows = [...reactions].sort(([a], [b]) =>
    a === me ? -1 : b === me ? 1 : 0,
  );
  return (
    <Modal open={open} onClose={onClose} title="Reactions">
      <ul className="max-h-[60vh] space-y-1 overflow-y-auto">
        {open &&
          rows.map(([uid, emoji]) => (
            <ReactedRow
              key={uid}
              uid={uid}
              emoji={emoji}
              mine={uid === me}
              onRemove={
                uid === me && onRemoveMine
                  ? () => {
                      onRemoveMine();
                      onClose();
                    }
                  : null
              }
              onOpen={onClose}
            />
          ))}
      </ul>
    </Modal>
  );
}

function ReactedRow({
  uid,
  emoji,
  mine,
  onRemove,
  onOpen,
}: {
  uid: string;
  emoji: string;
  mine: boolean;
  onRemove: (() => void) | null;
  onOpen: () => void;
}) {
  const { data: p } = useProfileById(uid);
  const name = mine ? "You" : (p?.displayName ?? "…");
  const body = (
    <>
      <Avatar url={p?.photoUrl} name={p?.displayName ?? "…"} size={40} />
      <span className="min-w-0 flex-1">
        <span className="block truncate font-bold text-gray-900">{name}</span>
        {onRemove ? (
          <span className="block text-xs text-gray-500">Tap to remove</span>
        ) : (
          p && (
            <span className="block truncate text-xs text-gray-500">
              From {townShortName(p.hometownId)}
            </span>
          )
        )}
      </span>
      <span className="text-2xl">{emoji}</span>
    </>
  );
  const cls =
    "flex w-full items-center gap-3 rounded-xl px-2 py-2 text-left hover:bg-sand-100";
  return (
    <li>
      {onRemove ? (
        <button
          type="button"
          onClick={onRemove}
          className={cls}
          aria-label={`Remove your reaction ${emoji}`}
        >
          {body}
        </button>
      ) : p && !mine ? (
        <Link to={`/u/${p.username}`} onClick={onOpen} className={cls}>
          {body}
        </Link>
      ) : (
        <div className={cls}>{body}</div>
      )}
    </li>
  );
}
