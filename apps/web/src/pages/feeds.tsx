import { setFeedOrder, useFeedOrder } from "../lib/hooks";
import { ChristmasCard } from "../components/Christmas";
import { PushPrompt } from "../components/PushSettings";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { TOWNS, isTownId, townName } from "@siwu/shared";
import { useMe } from "../auth/AuthProvider";
import { useCanSeePost } from "../lib/visibility";
import {
  Announcements,
  CreatePostPrompt,
  Feed,
  QuickActions,
  UpcomingEvents,
} from "../components/Feed";
import { TownChips } from "../components/TownChips";
import { TownBanner, TownPicture } from "../components/TownBanner";
import { WordOfTheDayBar } from "../components/WordOfTheDay";
import { BirthdaysToday } from "../components/CommunityCards";
import { PeopleYouMayKnow } from "../components/PeopleYouMayKnow";
import { TesterChecklist } from "../components/TesterChecklist";
import { Icon } from "../components/Icon";
import {
  EmptyState,
  ErrorState,
  PageHeader,
  PageSpinner,
} from "../components/ui";
import { PostCard } from "../components/PostCard";
import { StoriesBar } from "./stories";
import { useQuery } from "@tanstack/react-query";
import { fetchMyLikes, fetchTagPosts } from "../lib/queries";
import { useCardsLook, useClassicLook } from "../lib/look";
import { friendlyError } from "../lib/util";

/** Classic preview: "For you" (best first) and "Latest" (newest first) as tabs at the top of Home. */
function ClassicTabs({ townId }: { townId: string }) {
  const order = useFeedOrder();
  const tab = (value: "top" | "latest", label: string) => (
    <button
      key={value}
      type="button"
      aria-pressed={order === value}
      onClick={() => setFeedOrder(value)}
      className={`relative py-2.5 ${order === value ? "text-gray-900 after:absolute after:bottom-1 after:left-1/2 after:h-[5px] after:w-[5px] after:-translate-x-1/2 after:rounded-full after:bg-gray-900 dark:text-white dark:after:bg-white" : "text-gray-400"}`}
    >
      {label}
    </button>
  );
  return (
    <nav
      aria-label="Feed order tabs"
      className="-mx-4 -mt-3 flex justify-center gap-6 border-b border-gray-200 text-[14px] font-semibold dark:border-white/10"
    >
      {tab("top", "For you")}
      {tab("latest", "Latest")}
      <Link to={`/towns/${townId}/photos`} className="py-2.5 text-gray-400">
        Photos
      </Link>
    </nav>
  );
}

export function HomePage() {
  const { profile } = useMe();
  const [params, setParams] = useSearchParams();
  const requested = params.get("town");
  // Opens on the All Akpafu feed; the town tabs switch to one town.
  const selected = isTownId(requested) ? requested : "all";
  const cards = useCardsLook();
  const towns = (
    <TownChips
      variant="towns"
      value={selected}
      onChange={(v) =>
        setParams(v === "all" ? {} : { town: v }, { replace: true })
      }
    />
  );
  const feed =
    selected === "all" ? (
      <Feed
        key="all"
        feed={{ kind: "akpafu", townId: profile.hometownId }}
        emptyTitle="No posts yet"
        emptyText="Public posts from all five towns will appear here."
      />
    ) : (
      <Feed
        key={selected}
        feed={{ kind: "town", townId: selected }}
        emptyTitle={`No posts in ${townName(selected)} yet`}
        emptyText="Be the first to share news or ask a question."
      />
    );

  const classic = useClassicLook();
  // Classic preview (Super Admin only): the tabs are in the top bar, then straight into the posts.
  if (classic)
    return (
      <div>
        <h1 className="sr-only">
          {selected === "all"
            ? "All Akpafu feed"
            : `${townName(selected)} feed`}
        </h1>
        {/* For you / Latest / Photos, right under the top banner (no gap), with a dot under the one you're on. */}
        <ClassicTabs
          townId={selected === "all" ? profile.hometownId : selected}
        />
        <div className="mt-3 space-y-3">
          <StoriesBar />
          {towns}
          <WordOfTheDayBar />
          <PushPrompt />
          <TesterChecklist />
          <BirthdaysToday />
          <Announcements townId={selected === "all" ? null : selected} />
          {feed}
        </div>
      </div>
    );

  // Photo cards preview (Super Admin only): just the stories, the town buttons and the posts, like the founder's design.
  if (cards)
    return (
      <div className="space-y-3">
        <h1 className="sr-only">
          {selected === "all"
            ? "All Akpafu feed"
            : `${townName(selected)} feed`}
        </h1>
        <StoriesBar />
        {towns}
        <WordOfTheDayBar />
        <PushPrompt />
        <TesterChecklist />
        <BirthdaysToday />
        {/* Announcements stay on the home screen: they are how admins reach every member. */}
        <Announcements townId={selected === "all" ? null : selected} />
        {feed}
      </div>
    );

  return (
    <div className="space-y-3">
      <h1 className="sr-only">
        {selected === "all" ? "All Akpafu feed" : `${townName(selected)} feed`}
      </h1>
      <TownChips
        variant="towns"
        value={selected}
        onChange={(v) =>
          setParams(v === "all" ? {} : { town: v }, { replace: true })
        }
      />
      <WordOfTheDayBar />
      <div>
        <h2 className="mb-1.5 text-[13px] font-extrabold text-brand-900">
          Stories
        </h2>
        <StoriesBar />
      </div>
      <ChristmasCard />
      <QuickActions townId={selected === "all" ? undefined : selected} />
      <PushPrompt />
      <TesterChecklist />
      <BirthdaysToday />
      <PeopleYouMayKnow />
      <Announcements townId={selected === "all" ? null : selected} />
      <UpcomingEvents townId={selected === "all" ? null : selected} />
      {selected === "all" ? (
        <Feed
          key="all"
          feed={{ kind: "akpafu", townId: profile.hometownId }}
          emptyTitle="No posts yet"
          emptyText="Public posts from all five towns will appear here."
        />
      ) : (
        <Feed
          key={selected}
          feed={{ kind: "town", townId: selected }}
          emptyTitle={`No posts in ${townName(selected)} yet`}
          emptyText="Be the first to share news or ask a question."
        />
      )}
    </div>
  );
}

export function TownsPage() {
  const { profile } = useMe();
  return (
    <div>
      <PageHeader title="Towns" />
      <ul className="grid gap-3 sm:grid-cols-2">
        {TOWNS.map((t) => (
          <li key={t.id}>
            <Link
              to={`/towns/${t.id}`}
              className="block overflow-hidden rounded-2xl border border-sand-200 bg-white shadow-sm hover:border-brand-300"
            >
              <div className="h-20 overflow-hidden">
                <TownPicture townId={t.id} />
              </div>
              <div className="flex items-center justify-between bg-brand-800 px-4 py-3 text-white">
                <span>
                  <span className="block text-lg font-bold">{t.name}</span>
                  {profile.hometownId === t.id && (
                    <span className="mt-0.5 inline-block rounded-full bg-gold-400 px-2 py-0.5 text-xs font-bold text-[#0f2f41]">
                      Your hometown
                    </span>
                  )}
                </span>
                <Icon name="back" className="h-5 w-5 rotate-180 opacity-80" />
              </div>
            </Link>
          </li>
        ))}
      </ul>
      <Link
        to="/?town=all"
        className="mt-3 flex min-h-[56px] items-center justify-between rounded-2xl bg-gold-400 px-4 font-bold text-[#0f2f41] shadow-sm hover:bg-gold-600"
      >
        <span className="flex items-center gap-2">
          <Icon name="globe" /> All Akpafu — five towns, one community
        </span>
        <Icon name="back" className="h-5 w-5 rotate-180" />
      </Link>
    </div>
  );
}

export function TownPage() {
  const { townId = "" } = useParams();
  const classic = useClassicLook();
  if (!isTownId(townId)) {
    return (
      <EmptyState title="Town not found" icon="towns">
        Choose one of the five towns from the Towns page.
      </EmptyState>
    );
  }
  return (
    <div className="space-y-4">
      <PageHeader
        title={townName(townId)}
        back
        actions={
          classic ? (
            <Link
              to={`/towns/${townId}/photos`}
              className="rounded-full bg-sand-100 px-3 py-1.5 text-[13px] font-bold text-brand-900 dark:bg-white/10 dark:text-white"
            >
              Photos
            </Link>
          ) : undefined
        }
      />
      <TownBanner townId={townId} />
      <CreatePostPrompt townId={townId} />
      <Announcements townId={townId} />
      <Feed
        key={townId}
        feed={{ kind: "town", townId }}
        emptyTitle={`No posts in ${townName(townId)} yet`}
        emptyText="Be the first to share news or ask a question."
      />
    </div>
  );
}

export function TagPage() {
  const { tag = "" } = useParams();
  const { user, blocked } = useMe();
  const canSee = useCanSeePost();
  const q = useQuery({
    queryKey: ["tag", tag],
    queryFn: async () => {
      const items = await fetchTagPosts(tag.toLowerCase());
      return {
        items,
        liked: await fetchMyLikes(
          user.uid,
          items.map((p) => p.id),
        ),
      };
    },
  });
  return (
    <div className="space-y-3">
      <PageHeader title={<span className="text-brand-700">#{tag}</span>} back />
      {q.isPending ? (
        <PageSpinner />
      ) : q.isError ? (
        <ErrorState
          message={friendlyError(q.error)}
          onRetry={() => q.refetch()}
        />
      ) : q.data.items.length === 0 ? (
        <EmptyState title={`No posts with #${tag} yet`} icon="search">
          Start the conversation: write a post and include #{tag}.
        </EmptyState>
      ) : (
        <div className="-mx-4 border-t border-sand-200 px-4">
          {q.data.items
            .filter((p) => !blocked.has(p.authorId) && canSee(p))
            .map((p) => (
              <PostCard
                key={p.id}
                post={p}
                liked={q.data.liked.get(p.id) ?? null}
              />
            ))}
        </div>
      )}
    </div>
  );
}
