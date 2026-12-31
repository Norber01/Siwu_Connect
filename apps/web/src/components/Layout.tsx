import { useCardsLook, useClassicLook } from '../lib/look';
import { openTab, useBackToClose, useTrackPages } from '../lib/back';
import { useSwipeTabs } from '../lib/swipe';
import { useShowOnScrollUp } from '../lib/scroll';
import { usePushNavigation } from './PushSettings';
import { useCallback, useEffect, useState } from 'react';
import { VerifiedBadge } from './VerifiedBadge';
import { Link, NavLink, Outlet, useLocation, useNavigate, useNavigationType } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { hasAdminAccess } from '@siwu/shared';
import { useAuth, useMe } from '../auth/AuthProvider';
import { useFriendships } from '../lib/friends';
import { fetchTrendingTags, fetchUpcomingEvents } from '../lib/queries';
import { useChats } from '../pages/chat';
import { CountBadge, NotificationBell, useUnreadNotifications } from '../pages/notifications';
import { LogoMark, Wordmark } from './Brand';
import { LiveBanner } from './LiveBanner';
import { SetupNeeded } from './SetupNeeded';
import { useActivityHeartbeat, useTesterDays } from '../lib/activity';
import { PullToRefresh } from './PullToRefresh';
import { PeopleSuggest } from './PeopleSuggest';
import { CreateSheet, FeedbackDialog, InviteButton } from './extras';
import { Icon, type IconName } from './Icon';
import { ThemePicker } from './theme';
import { useLookAttribute } from '../lib/look';
import { ChristmasLights, ChristmasStars, SantaHat, isChristmasSeason } from './Christmas';
import { Avatar } from './ui';

/** Bottom bar on phones (icons, like X). Events, market and more live in the side menu. */
/** The bottom bar's pages, left to right, for swiping between them. */
const SWIPE_TABS = ['/', '/sports', '/chat', '/me'];

const tabs: { to: string; label: string; icon: IconName; end?: boolean }[] = [
  { to: '/', label: 'Home', icon: 'home', end: true },
  { to: '/explore', label: 'Explore', icon: 'search' },
  { to: '/sports', label: 'Sports', icon: 'trophy' },
  { to: '/notifications', label: 'Notifications', icon: 'bell' },
  { to: '/chat', label: 'Chat', icon: 'message' },
];

function useMedia(query: string): boolean {
  const [match, setMatch] = useState(() => typeof window !== 'undefined' && !!window.matchMedia?.(query).matches);
  useEffect(() => {
    const m = window.matchMedia?.(query);
    if (!m) return;
    const on = () => setMatch(m.matches);
    on();
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, [query]);
  return match;
}

function useBadges() {
  const notifications = useUnreadNotifications();
  const { dms, isUnread } = useChats();
  const f = useFriendships();
  return { notifications, chat: (dms ?? []).filter(isUnread).length + f.incoming.length };
}

export function AppLayout() {
  const { profile, role } = useAuth();
  const [creating, setCreating] = useState(false);
  const [feedback, setFeedback] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const location = useLocation();
  const [badges, setBadges] = useState<Badges>({ notifications: 0, chat: 0 });
  const wide = useMedia('(min-width: 640px)');
  useActivityHeartbeat(profile?.uid, profile?.status === 'active');
  useTesterDays(profile?.uid, profile?.status === 'active' && !!profile?.tester);
  usePushNavigation();
  useTrackPages(location.pathname);
  useLookAttribute();
  const xmas = isChristmasSeason();
  // Like X: the top and bottom bars slide away while scrolling down the feed, and come back when scrolling up.
  // (Not in a chat, where the message box sits just above the bottom bar.)
  const scrollShow = useShowOnScrollUp();
  // Inside a conversation the bottom bar is hidden (like WhatsApp): the message box sits at the bottom of the screen.
  const inChat = /^\/chat\/[^/]+/.test(location.pathname);
  const navType = useNavigationType();
  const typing = useTyping();
  const bars = scrollShow || inChat;
  const veryWide = useMedia('(min-width: 1024px)');
  // Swipe sideways on a main page to move along the bottom bar: Home ⇄ Sports ⇄ Chat ⇄ Me.
  const swipeNavigate = useNavigate();
  const [swiped, setSwiped] = useState<{ to: string; dir: 1 | -1 } | null>(null);
  const swipeAt =
    location.pathname === '/' || location.pathname === '/sports' || location.pathname === '/chat'
      ? location.pathname
      : profile && location.pathname === `/u/${profile.username}`
        ? '/me'
        : null;
  useSwipeTabs(
    SWIPE_TABS,
    swipeAt,
    (to, dir) => {
      setSwiped({ to: to === '/me' && profile ? `/u/${profile.username}` : to, dir });
      openTab(swipeNavigate, location.pathname, to);
    },
    !!profile && !wide && !inChat,
  );
  const pageAnim = location.pathname.startsWith('/videos')
    ? 'animate-fade-in'
    : swiped && swiped.to === location.pathname
      ? swiped.dir === 1
        ? 'animate-page-in'
        : 'animate-page-back'
      : navType === 'POP'
        ? 'animate-page-back'
        : 'animate-page-in';
  useEffect(() => setDrawer(false), [location.pathname]);
  // Stable, so the open menu doesn't re-apply its scroll lock every time the layout redraws.
  const closeDrawer = useCallback(() => setDrawer(false), []);
  const cards = useCardsLook();
  const classic = useClassicLook();
  const toTop = (e: { preventDefault: () => void }) => {
    // Scrolled down: tapping the banner goes back to the very top of this page (like X). At the top: Home.
    if (window.scrollY > 0) {
      e.preventDefault();
      window.scrollTo({ top: 0, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    }
  };

  return (
    <div className={`min-h-screen ${classic ? 'classic-look bg-white' : cards ? 'cards-look bg-sand-50' : 'bg-white'}`}>
      <div className="mx-auto flex max-w-[1265px] justify-center">
        {/* Left column (tablets and computers) */}
        {profile && wide && <SideNav badges={badges} onCreate={() => setCreating(true)} onFeedback={() => setFeedback(true)} />}

        <div className={`min-w-0 max-w-[600px] flex-1 border-sand-200 sm:border-x sm:pb-8 ${inChat ? 'pb-0' : 'pb-24'}`}>
          {/* Top bar (phones): soft sky gradient, logo, round search and bell buttons */}
          {!inChat && classic && <ClassicHeader xmas={xmas} onMenu={() => setDrawer(true)} onTop={toTop} />}
          {!inChat && cards && !classic && (
            // Photo cards preview: light banner with round buttons, "Siwu Connect" in the middle.
            <header
              className={`cards-head sticky top-0 z-30 bg-sand-50/95 backdrop-blur-md transition-transform duration-300 motion-reduce:transition-none sm:hidden ${
                bars ? 'translate-y-0' : 'pointer-events-none -translate-y-full'
              }`}
            >
              <div className="flex h-[68px] items-center gap-2 px-4">
                {profile && (
                  <button type="button" onClick={() => setDrawer(true)} aria-label="More" className="press flex h-11 w-11 shrink-0 items-center justify-center cards-round rounded-full bg-white text-brand-800 shadow-md shadow-brand-900/10">
                    <Icon name="grid" className="h-5 w-5" />
                  </button>
                )}
                <Link to="/" aria-label="Siwu Connect home" onClick={toTop} className="flex min-w-0 flex-1 flex-col items-center leading-tight">
                  <span className="flex items-center gap-1.5">
                    <span className="relative">
                      <LogoMark size={26} />
                      {xmas && <SantaHat />}
                    </span>
                    <span className="whitespace-nowrap cards-wordmark text-[21px] font-black tracking-tight text-brand-900">
                      Siwu <span className="text-gold-600">Connect</span>
                    </span>
                  </span>
                  <span className="flex items-center gap-1.5 text-[11.5px] font-semibold text-gray-500">
                    {xmas ? 'Merry Christmas' : 'Five towns · One community'}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        setFeedback(true);
                      }}
                      className="rounded-full bg-gold-400 px-1.5 text-[9px] font-black uppercase leading-[15px] tracking-wide text-[#0f2f41]"
                      title="This is an early test version — tap to send feedback"
                    >
                      Beta
                    </button>
                  </span>
                </Link>
                {hasAdminAccess(role) && (
                  <NavLink to="/admin" aria-label="Admin area" className="press flex h-11 w-11 shrink-0 items-center justify-center cards-round rounded-full bg-white text-brand-800 shadow-md shadow-brand-900/10">
                    <Icon name="shield" className="h-5 w-5" />
                  </NavLink>
                )}
                <NavLink to="/explore" aria-label="Explore" className="press flex h-11 w-11 shrink-0 items-center justify-center cards-round rounded-full bg-white text-brand-800 shadow-md shadow-brand-900/10">
                  <Icon name="search" className="h-5 w-5" />
                </NavLink>
                {profile && (
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center cards-round rounded-full bg-white text-brand-800 shadow-md shadow-brand-900/10 [&_svg]:h-5 [&_svg]:w-5">
                    <NotificationBell />
                  </span>
                )}
              </div>
            </header>
          )}
          {!inChat && !cards && (
          <header
            className={`sticky top-0 z-30 bg-gradient-to-br from-brand-800 to-brand-600 text-white transition-transform duration-300 motion-reduce:transition-none sm:hidden ${
              bars ? 'translate-y-0' : 'pointer-events-none -translate-y-full'
            }`}
          >
            {xmas && <ChristmasLights />}
            <div className="flex h-16 items-center gap-2 px-4">
              <Link
                to="/"
                aria-label="Siwu Connect home"
                onClick={(e) => {
                  // Scrolled down: tapping the banner goes back to the very top of this page (like X). At the top: Home.
                  if (window.scrollY > 0) {
                    e.preventDefault();
                    window.scrollTo({ top: 0, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
                  }
                }}
                className="flex min-w-0 flex-1 items-center gap-2"
              >
                <span className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white shadow-sm">
                  <LogoMark size={32} />
                  {xmas && <SantaHat />}
                </span>
                <span className="min-w-0">
                  <span className="block whitespace-nowrap text-[17px] font-black uppercase leading-tight tracking-wide text-white">Siwu Connect</span>
                  <span className="flex items-center gap-1.5">
                    <span className="truncate text-[10.5px] font-semibold text-brand-100/90">{xmas ? 'Merry Christmas' : 'Five towns · One community'}</span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        setFeedback(true);
                      }}
                      className="shrink-0 rounded-full bg-gold-400 px-1.5 text-[9px] font-black uppercase leading-[15px] tracking-wide text-[#0f2f41]"
                      title="This is an early test version — tap to send feedback"
                    >
                      Beta
                    </button>
                  </span>
                </span>
              </Link>
              {hasAdminAccess(role) && (
                <NavLink to="/admin" aria-label="Admin area" className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/15 text-white aria-[current=page]:bg-white/30">
                  <Icon name="shield" className="h-5 w-5" />
                </NavLink>
              )}
              <NavLink to="/explore" aria-label="Explore" className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/15 text-white aria-[current=page]:bg-white/30">
                <Icon name="search" className="h-5 w-5" />
              </NavLink>
              {profile && (
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/15 text-white [&_a]:text-white">
                  <NotificationBell />
                </span>
              )}
              {profile && (
                <button type="button" onClick={() => setDrawer(true)} aria-label="More" className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/15 text-white">
                  <Icon name="menu" className="h-5 w-5" />
                </button>
              )}
            </div>
          </header>
          )}

          {profile && xmas && <ChristmasStars />}
          {profile && <SetupNeeded />}
          {profile && !inChat && <LiveBanner />}

          {profile?.status === 'suspended' && (
            <div className="px-4 pt-3">
              <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
                Your account has been suspended by a moderator. You can still read posts, but you cannot post, comment,
                like or report. See the <Link to="/rules" className="underline">community rules</Link>.
              </div>
            </div>
          )}

          {profile && <PullToRefresh enabled={!inChat && !location.pathname.startsWith('/videos')} />}
          <main className="px-4 pt-3">
            {/* Pages slide in: from the right when you go forward, from the left when you go back. (Full-screen videos
                only fade: a moving page would shift anything pinned to the screen.) */}
            <div
              key={location.pathname}
              className={pageAnim}
            >
              <Outlet />
            </div>
          </main>
        </div>

        {/* Right column (computers) */}
        {profile && veryWide && <RightRail />}
      </div>

      {profile && <BadgeSource onChange={setBadges} />}

      {/* Bottom bar (phones) */}
      {profile && !wide && !inChat && (
        <BottomNav badges={badges} hidden={!bars || typing} canCreate={profile.status === 'active'} onCreate={() => setCreating(true)} />
      )}

      {profile && drawer && !wide && <Drawer onClose={closeDrawer} onFeedback={() => setFeedback(true)} admin={hasAdminAccess(role)} />}
      {profile && <CreateSheet open={creating} onClose={() => setCreating(false)} />}
      {profile && <FeedbackDialog open={feedback} onClose={() => setFeedback(false)} />}
    </div>
  );
}

type Badges = ReturnType<typeof useBadges>;

/** Listens once for unread counts (hooks need a signed-in member, so this renders only then). */
function BadgeSource({ onChange }: { onChange: (b: Badges) => void }) {
  const b = useBadges();
  useEffect(() => onChange(b), [b.notifications, b.chat]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

/** Tabs open like in an app (see lib/back.ts): no pile-up in history; Back from a tab returns Home. */
function useTabClick() {
  const navigate = useNavigate();
  const location = useLocation();
  const qc = useQueryClient();
  return (to: string) => (e: React.MouseEvent) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    e.preventDefault();
    // Tapping Home while already at the top of Home refreshes the feed (new posts first, a new mix of the rest).
    if (to === '/' && location.pathname === '/' && window.scrollY < 40) {
      void qc.invalidateQueries({ queryKey: ['feed'] });
      void qc.invalidateQueries({ queryKey: ['pinned'] });
      return;
    }
    openTab(navigate, location.pathname, to);
  };
}

/**
 * True while a text box is being typed in on a phone: the bottom bar steps aside so it doesn't ride up on top of
 * the keyboard and cover the form (like WhatsApp).
 */
function useTyping(): boolean {
  const [typing, setTyping] = useState(false);
  useEffect(() => {
    if (!window.matchMedia?.('(pointer: coarse)').matches) return;
    const isText = (el: EventTarget | null) =>
      el instanceof HTMLTextAreaElement ||
      (el instanceof HTMLElement && el.isContentEditable) ||
      (el instanceof HTMLInputElement && !['checkbox', 'radio', 'button', 'submit', 'reset', 'file', 'range', 'color', 'image'].includes(el.type));
    let t = 0;
    const onIn = (e: FocusEvent) => {
      window.clearTimeout(t);
      if (isText(e.target)) setTyping(true);
    };
    // A short wait, so moving from one box to the next doesn't make the bar flash.
    const onOut = () => {
      window.clearTimeout(t);
      t = window.setTimeout(() => setTyping(isText(document.activeElement)), 150);
    };
    // The keyboard can also be closed with Back while the box keeps focus: the screen grows again, so show the bar.
    const vv = window.visualViewport;
    let tallest = vv?.height ?? 0;
    let last = tallest;
    const onResize = () => {
      if (!vv) return;
      tallest = Math.max(tallest, vv.height);
      const growing = vv.height > last; // the keyboard is closing (not opening)
      last = vv.height;
      if (growing && vv.height > tallest * 0.85) setTyping(false);
      else if (vv.height < tallest * 0.85 && isText(document.activeElement)) setTyping(true);
    };
    vv?.addEventListener('resize', onResize);
    document.addEventListener('focusin', onIn);
    document.addEventListener('focusout', onOut);
    return () => {
      vv?.removeEventListener('resize', onResize);
      window.clearTimeout(t);
      document.removeEventListener('focusin', onIn);
      document.removeEventListener('focusout', onOut);
    };
  }, []);
  return typing;
}

/**
 * Classic preview (Super Admin): white top bar — logo, "For you" / "My town" tabs with a dot under the one you're on,
 * the menu and the bell — like the founder's "real formats" mockups.
 */
function ClassicHeader({ xmas, onMenu, onTop }: { xmas: boolean; onMenu: () => void; onTop: (e: { preventDefault: () => void }) => void }) {
  const { profile } = useMe();
  const location = useLocation();
  const town = new URLSearchParams(location.search).get('town');
  const home = location.pathname === '/';
  const mine = home && !!profile && town === profile.hometownId;
  const tab = (on: boolean) =>
    `relative py-2.5 ${on ? 'text-gray-900 after:absolute after:bottom-1 after:left-1/2 after:h-[5px] after:w-[5px] after:-translate-x-1/2 after:rounded-full after:bg-gray-900' : 'text-gray-400'}`;
  return (
    <header className="sticky top-0 z-30 border-b border-gray-200 bg-white dark:border-white/10 dark:bg-[#0b2533] sm:hidden">
      <div className="flex h-12 items-center gap-2 px-4">
        <Link to="/" aria-label="Siwu Connect home" onClick={onTop} className="relative shrink-0">
          <LogoMark size={26} />
          {xmas && <SantaHat />}
        </Link>
        <nav aria-label="Feeds" className="flex flex-1 justify-center gap-5 text-[14px] font-semibold">
          <Link to="/" className={tab(home && !mine)}>
            For you
          </Link>
          {profile && (
            <Link to={`/?town=${profile.hometownId}`} className={tab(mine)}>
              My town
            </Link>
          )}
        </nav>
        {profile && (
          <button type="button" onClick={onMenu} aria-label="More" className="press flex h-9 w-9 items-center justify-center rounded-full text-gray-900 dark:text-white">
            <Icon name="grid" className="h-5 w-5" />
          </button>
        )}
        {profile && (
          <span className="flex h-9 w-9 items-center justify-center text-gray-900 dark:text-white [&_svg]:h-[22px] [&_svg]:w-[22px]">
            <NotificationBell />
          </span>
        )}
      </div>
    </header>
  );
}

/** Classic preview: white bottom bar with names under the icons, and the gold + floating above it on the right. */
function ClassicNav({ badges, onCreate, canCreate, hidden }: { badges: Badges; onCreate: () => void; canCreate: boolean; hidden: boolean }) {
  const tab = useTabClick();
  const { profile } = useMe();
  const location = useLocation();
  const isMine = location.pathname === `/u/${profile.username}`;
  const item = (on: boolean) => `press flex h-[52px] w-full flex-col items-center justify-center gap-0.5 text-[10px] font-semibold ${on ? 'text-brand-900 dark:text-white' : 'text-gray-400'}`;
  const links: { to: string; label: string; icon: IconName; end?: boolean; badge?: number; mine?: boolean }[] = [
    { to: '/', label: 'Home', icon: 'home', end: true },
    { to: '/videos', label: 'Video', icon: 'play' },
    { to: '/explore', label: 'Search', icon: 'search' },
    { to: '/chat', label: 'Chat', icon: 'message', badge: badges.chat },
    { to: '/me', label: 'Profile', icon: 'user', mine: true },
  ];
  return (
    <>
      <button
        onClick={onCreate}
        disabled={!canCreate}
        aria-label="Create"
        className={`fixed bottom-[calc(76px+env(safe-area-inset-bottom))] right-4 z-30 flex h-14 w-14 items-center justify-center rounded-full bg-gold-400 text-white shadow-lg shadow-black/25 transition-transform duration-300 disabled:opacity-50 sm:hidden ${hidden ? 'translate-y-[200%]' : ''}`}
      >
        <Icon name="plus" className="h-7 w-7" />
      </button>
      <nav
        aria-label="Main"
        className={`fixed inset-x-0 bottom-0 z-30 border-t border-gray-200 bg-white pb-[env(safe-area-inset-bottom)] transition-transform duration-300 dark:border-white/10 dark:bg-[#0b2533] sm:hidden ${hidden ? 'translate-y-full' : ''}`}
      >
        <ul className="grid grid-cols-5">
          {links.map((l) => (
            <li key={l.to}>
              <NavLink to={l.to} end={l.end} aria-label={l.badge ? `${l.label}, ${l.badge} unread` : l.label} onClick={tab(l.to)} className={({ isActive }) => item(isActive || (!!l.mine && isMine))}>
                {({ isActive }) => (
                  <>
                    <span className="relative">
                      <Icon name={l.icon} filled={isActive || (!!l.mine && isMine)} className="h-[22px] w-[22px]" />
                      {l.badge !== undefined && <CountBadge n={l.badge} />}
                    </span>
                    {l.label}
                  </>
                )}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
    </>
  );
}

function BottomNav({
  badges,
  onCreate,
  canCreate,
  hidden,
}: {
  badges: Badges;
  onCreate: () => void;
  canCreate: boolean;
  hidden: boolean;
}) {
  const tab = useTabClick();
  const { profile } = useMe();
  const location = useLocation();
  // Your own profile page counts as "Me".
  const isMine = location.pathname === `/u/${profile.username}`;
  const cards = useCardsLook();
  const classic = useClassicLook();
  const item = (isActive: boolean) =>
    cards
      ? // Photo cards preview: icons only (the name stays for screen readers); the page you're on is a white circle.
        `press relative mx-auto flex h-[50px] w-[50px] items-center justify-center rounded-full text-[0px] transition-colors ${isActive ? 'cards-nav-on bg-white text-brand-900 shadow' : 'text-white'}`
      : `press relative flex h-[50px] w-full flex-col items-center justify-center text-[10px] font-semibold ${isActive ? 'text-white after:absolute after:bottom-0.5 after:h-1 after:w-1 after:rounded-full after:bg-gold-400' : 'text-brand-200'}`;
  if (classic) return <ClassicNav badges={badges} onCreate={onCreate} canCreate={canCreate} hidden={hidden} />;
  return (
    <nav
      aria-label="Main"
      className={`fixed z-30 pb-[env(safe-area-inset-bottom)] shadow-xl shadow-brand-900/40 ${
        cards ? 'cards-navbar inset-x-0 bottom-4 mx-auto w-[min(88vw,340px)] rounded-full bg-black/35 p-2 ring-1 ring-white/25 backdrop-blur-xl' : 'inset-x-4 bottom-2 rounded-[18px] bg-brand-800'
      } transition-transform duration-300 motion-reduce:transition-none sm:hidden ${
        hidden ? 'pointer-events-none translate-y-[calc(100%+1rem)]' : 'translate-y-0'
      }`}
    >
      <ul className={`grid grid-cols-5 ${cards ? 'items-center' : 'items-end'}`}>
        <li>
          <NavLink to="/" end aria-label="Home" onClick={tab('/')} className={({ isActive }) => item(isActive)}>
            {({ isActive }) => (
              <>
                <Icon name="home" filled={isActive} className="h-5 w-5" /> Home
              </>
            )}
          </NavLink>
        </li>
        <li>
          <NavLink to="/sports" aria-label="Sports" onClick={tab('/sports')} className={({ isActive }) => item(isActive)}>
            {({ isActive }) => (
              <>
                <Icon name="ball" className={`h-5 w-5 ${isActive ? "stroke-[2.4]" : ""}`} /> Sports
              </>
            )}
          </NavLink>
        </li>
        <li className="flex justify-center">
          <button
            onClick={onCreate}
            disabled={!canCreate}
            aria-label="Create"
            className={`${cards ? 'mx-auto h-[50px] w-[50px] rounded-full' : '-mt-4 mb-1.5 h-[44px] w-[44px] rounded-[14px] ring-[3px] ring-white'} flex items-center justify-center bg-gradient-to-br from-gold-400 to-gold-600 text-white shadow-lg shadow-gold-600/50 hover:to-gold-400 disabled:opacity-50`}
          >
            <Icon name="plus" className="h-6 w-6" />
          </button>
        </li>
        <li>
          <NavLink to="/chat" aria-label={badges.chat ? `Chat, ${badges.chat} unread` : 'Chat'} onClick={tab('/chat')} className={({ isActive }) => item(isActive)}>
            {({ isActive }) => (
              <>
                <span className="relative">
                  <Icon name="message" filled={isActive} className="h-5 w-5" />
                  <CountBadge n={badges.chat} />
                </span>
                Chat
              </>
            )}
          </NavLink>
        </li>
        <li>
          <NavLink to="/me" aria-label="Me" onClick={tab('/me')} className={({ isActive }) => item(isActive || isMine)}>
            {({ isActive }) => (
              <>
                <Icon name="user" filled={isActive || isMine} className="h-5 w-5" /> Me
              </>
            )}
          </NavLink>
        </li>
      </ul>
    </nav>
  );
}

const moreLinks: { to: string; label: string; icon: IconName }[] = [
  { to: '/videos', label: 'Videos', icon: 'play' },
  { to: '/events', label: 'Events', icon: 'calendar' },
  { to: '/market', label: 'Marketplace', icon: 'cart' },
  { to: '/directory', label: 'Businesses & jobs', icon: 'globe' },
  { to: '/towns', label: 'Towns', icon: 'towns' },
  { to: '/saved', label: 'Saved', icon: 'bookmark' },
];

function SideNav({ onCreate, onFeedback, badges }: { onCreate: () => void; onFeedback: () => void; badges: Badges }) {
  const tab = useTabClick();
  const { profile, role } = useMe();
  const items: { to: string; label: string; icon: IconName; end?: boolean; badge?: number; aria?: string }[] = [
    ...tabs.map((t) => ({ ...t, badge: t.to === '/notifications' ? badges.notifications : t.to === '/chat' ? badges.chat : 0 })),
    ...moreLinks,
    { to: '/me', label: 'Profile', icon: 'user' },
    ...(hasAdminAccess(role) ? [{ to: '/admin', label: 'Admin', icon: 'shield' as const, aria: 'Admin area' }] : []),
    { to: '/settings', label: 'Settings', icon: 'settings' },
  ];
  return (
    <header className="sticky top-0 hidden h-screen w-[76px] shrink-0 flex-col items-end px-2 py-2 sm:flex xl:w-[260px] xl:items-stretch">
      <Link to="/" aria-label="Siwu Connect home" className="mb-2 flex h-12 items-center justify-center rounded-full px-2 hover:bg-sand-100 xl:justify-start">
        <span className="xl:hidden">
          <LogoMark size={32} />
        </span>
        <span className="hidden xl:block">
          <Wordmark />
        </span>
      </Link>
      <nav aria-label="Main" className="flex-1 overflow-y-auto">
        <ul className="space-y-0.5">
          {items.map((n) => (
            <li key={n.to}>
              <NavLink
                to={n.to}
                end={n.end}
                onClick={tab(n.to)}
                title={n.label}
                aria-label={n.badge ? `${n.label}, ${n.badge} unread` : n.aria}
                className={({ isActive }) =>
                  `flex h-11 items-center justify-center gap-4 rounded-full px-3 text-lg hover:bg-sand-100 xl:justify-start ${isActive ? 'font-bold text-gray-900' : 'text-gray-800'}`
                }
              >
                {({ isActive }) => (
                  <>
                    <span className="relative">
                      <Icon name={n.icon} filled={isActive && n.icon !== 'search'} className="h-[26px] w-[26px]" />
                      <CountBadge n={n.badge ?? 0} />
                    </span>
                    <span className="hidden xl:inline">{n.label}</span>
                  </>
                )}
              </NavLink>
            </li>
          ))}
        </ul>
        <button
          onClick={onCreate}
          disabled={profile.status !== 'active'}
          className="mt-3 flex h-12 w-12 items-center justify-center rounded-full bg-gradient-to-b from-gold-400 to-gold-600 text-lg font-bold text-white shadow hover:to-gold-400 disabled:opacity-50 xl:w-full"
          aria-label="Create"
        >
          <Icon name="plus" className="h-6 w-6 xl:hidden" />
          <span className="hidden xl:inline">Post</span>
        </button>
      </nav>
      <button onClick={onFeedback} className="mb-2 self-center rounded-full bg-gold-400 px-2 py-0.5 text-[11px] font-black uppercase text-[#0f2f41] xl:self-start">
        Beta · feedback
      </button>
      <Link to="/me" className="flex items-center gap-3 rounded-full p-2 hover:bg-sand-100">
        <Avatar url={profile.photoUrl} name={profile.displayName} size={40} />
        <span className="hidden min-w-0 xl:block">
          <span className="block truncate font-bold text-gray-900">{profile.displayName}</span>
          <span className="block truncate text-sm text-gray-600">@{profile.username}</span>
        </span>
      </Link>
    </header>
  );
}

function Drawer({ onClose, onFeedback, admin }: { onClose: () => void; onFeedback: () => void; admin: boolean }) {
  const { profile, signOut } = useAuth();
  const f = useFriendships();
  const navigate = useNavigate();
  useBackToClose(true, onClose);
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', key);
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', key);
      document.body.style.overflow = '';
    };
  }, [onClose]);
  if (!profile) return null;
  const links: { to: string; label: string; icon: IconName }[] = [
    { to: '/me', label: 'Profile', icon: 'user' },
    ...moreLinks,
    ...(admin ? [{ to: '/admin', label: 'Admin', icon: 'shield' as const }] : []),
    { to: '/settings', label: 'Settings', icon: 'settings' },
  ];
  return (
    <div className="fixed inset-0 z-50 sm:hidden" role="dialog" aria-modal="true" aria-label="Menu">
      <button className="absolute inset-0 bg-black/40" aria-label="Close menu" onClick={onClose} />
      <aside className="absolute inset-y-0 left-0 flex w-[80%] max-w-xs flex-col overflow-y-auto bg-white px-5 pb-[calc(16px+env(safe-area-inset-bottom))] pt-4 shadow-2xl">
        <Link to="/me" className="block">
          <Avatar url={profile.photoUrl} name={profile.displayName} size={44} />
          <span className="mt-2 block font-black text-gray-900">
            {profile.displayName} {(profile.verified || profile.official) && <VerifiedBadge gold={!!profile.official} className="h-4 w-4" />} {profile.vibe}
          </span>
          <span className="block text-sm text-gray-600">@{profile.username}</span>
        </Link>
        <Link to="/chat" className="mt-2 text-sm text-gray-700">
          <strong className="text-gray-900">{f.friends.length}</strong> {f.friends.length === 1 ? 'friend' : 'friends'}
          {f.incoming.length > 0 && (
            <span className="ml-2 rounded-full bg-red-600 px-2 py-0.5 text-xs font-bold text-white">{f.incoming.length} new request{f.incoming.length > 1 ? 's' : ''}</span>
          )}
        </Link>
        <nav className="mt-4 border-t border-sand-200 pt-2" aria-label="More">
          <ul>
            {links.map((l) => (
              <li key={l.to}>
                <Link to={l.to} className="flex h-12 items-center gap-4 text-lg font-bold text-gray-900">
                  <Icon name={l.icon} className="h-6 w-6" /> {l.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <div className="mt-3 space-y-3 border-t border-sand-200 pt-4">
          <ThemePicker />
          <InviteButton className="w-full" />
          <button
            onClick={() => {
              onClose();
              onFeedback();
            }}
            className="flex w-full items-center gap-3 text-sm font-semibold text-gray-800"
          >
            <Icon name="megaphone" className="h-5 w-5" /> Send feedback
          </button>
          <button
            onClick={async () => {
              await signOut();
              navigate('/welcome');
            }}
            className="flex w-full items-center gap-3 text-sm font-semibold text-red-700"
          >
            <Icon name="back" className="h-5 w-5" /> Sign out
          </button>
        </div>
      </aside>
    </div>
  );
}

/** Search, what's trending and what's coming up — on wide screens. */
function RightRail() {
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const trending = useQuery({ queryKey: ['trending', 'rail'], queryFn: fetchTrendingTags, staleTime: 5 * 60_000 });
  const events = useQuery({ queryKey: ['events', 'all'], queryFn: () => fetchUpcomingEvents(null), staleTime: 60_000 });
  return (
    <aside className="sticky top-0 hidden h-screen w-[350px] shrink-0 space-y-4 overflow-y-auto px-6 py-2 lg:block" aria-label="Sidebar">
      <form
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          if (q.trim()) navigate(`/search?q=${encodeURIComponent(q.trim())}`);
        }}
      >
        <label className="flex h-11 items-center gap-3 rounded-full bg-sand-100 px-4 focus-within:bg-white focus-within:ring-2 focus-within:ring-brand-500">
          <Icon name="search" className="h-5 w-5 text-gray-500" />
          <span className="sr-only">Search Siwu Connect</span>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search" className="w-full bg-transparent outline-none" type="search" />
        </label>
      </form>
      <PeopleSuggest text={q} onPick={() => setQ('')} />
      <section className="overflow-hidden rounded-2xl border border-sand-200">
        <h2 className="px-4 pb-1 pt-3 text-xl font-black text-gray-900">What's happening</h2>
        {(trending.data ?? []).length === 0 ? (
          <p className="px-4 pb-4 text-sm text-gray-600">Use #hashtags in your posts to start a trend.</p>
        ) : (
          <ul>
            {trending.data!.slice(0, 6).map((t) => (
              <li key={t.tag}>
                <Link to={`/tag/${t.tag}`} className="block px-4 py-2.5 hover:bg-sand-100">
                  <span className="block text-xs text-gray-600">Trending in Akpafu</span>
                  <span className="block font-bold text-gray-900">#{t.tag}</span>
                  <span className="block text-xs text-gray-600">
                    {t.count} {t.count === 1 ? 'post' : 'posts'}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
      {(events.data ?? []).length > 0 && (
        <section className="overflow-hidden rounded-2xl border border-sand-200">
          <h2 className="px-4 pb-1 pt-3 text-xl font-black text-gray-900">Coming up</h2>
          <ul>
            {events.data!.slice(0, 4).map((e) => (
              <li key={e.id}>
                <Link to={`/events/${e.id}`} className="block px-4 py-2.5 hover:bg-sand-100">
                  <span className="block text-xs text-gray-600">{e.startsAt?.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })}</span>
                  <span className="block font-bold text-gray-900">{e.title}</span>
                </Link>
              </li>
            ))}
          </ul>
          <Link to="/events" className="block px-4 py-3 text-sm text-brand-700 hover:bg-sand-100">
            Show more
          </Link>
        </section>
      )}
      <p className="px-2 text-xs text-gray-500">
        <Link to="/rules" className="hover:underline">Community rules</Link> · <Link to="/privacy" className="hover:underline">Privacy</Link> · <Link to="/child-safety" className="hover:underline">Child safety</Link> · Siwu Connect
      </p>
    </aside>
  );
}

/** Layout for signed-out pages (welcome, login, register, rules, privacy). */
export function PublicLayout() {
  return (
    <div className="min-h-screen bg-white">
      <header className="mx-auto flex h-16 max-w-md items-center px-4">
        <Link to="/welcome" aria-label="Siwu Connect">
          <Wordmark />
        </Link>
      </header>
      <main className="mx-auto max-w-md px-4 pb-12 pt-2">
        <Outlet />
      </main>
    </div>
  );
}
