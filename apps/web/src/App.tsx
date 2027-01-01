import { VideosPage } from './pages/videos';
import { TownPhotosPage, VideoGridPage } from './pages/gallery';
import { InstallPrompt } from './components/InstallPrompt';
import { Suspense, lazy, useEffect, useState } from 'react';
import { SavedPage } from './pages/saved';
import { Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import { useAuth } from './auth/AuthProvider';
import { AppLayout, PublicLayout } from './components/Layout';
import { Button, PageSpinner } from './components/ui';
import { LogoMark } from './components/Brand';
import { HoldMenu } from './components/HoldMenu';
import { ConnectionCheck } from './components/ConnectionCheck';
import { clearIndexedDbPersistence, terminate } from 'firebase/firestore';
import { COMPAT_KEY, compatMode, db } from './lib/firebase';
import { ForgotPasswordPage, LoginPage, RegisterPage, WelcomePage } from './pages/auth';
import { HomePage, TagPage, TownPage, TownsPage } from './pages/feeds';
import { OnboardingPage } from './pages/Onboarding';
import { MyProfileRedirect, ProfilePage, SearchPage, SettingsPage } from './pages/people';
import { EditPostPage, NewPostPage, NotFoundPage, PostDetailPage } from './pages/posts';
import { PrivacyPage, RulesPage, DeleteAccountPage, ChildSafetyPage } from './pages/static';
import { SetupPage } from './pages/Setup';
import { EventDetailPage, EventFormPage, EventsPage } from './pages/events';
import { ListingDetailPage, ListingFormPage, MarketPage } from './pages/market';
import { MatchDetailPage, MatchFormPage, SportsPage } from './pages/sports';
import { NotificationsPage } from './pages/notifications';
import { ChatListPage, ChatRoomPage } from './pages/chat';
import { NewStoryPage } from './pages/stories';
import { DirectoryPage, EntryDetailPage, EntryFormPage, ExplorePage } from './pages/explore';

const AdminPage = lazy(() => import('./pages/admin/AdminPage').then((m) => ({ default: m.AdminPage })));

function FullScreenSpinner() {
  // If loading takes unusually long (a weak connection, or the copy of the data kept on this phone got stuck),
  // offer a way out instead of an endless spinner.
  const [slow, setSlow] = useState(0);
  const [resetting, setResetting] = useState(false);
  useEffect(() => {
    const a = setTimeout(() => setSlow(1), 8000);
    const b = setTimeout(() => setSlow(2), 20000);
    // Still stuck after 12 seconds: this phone or network may block the database's live connection.
    // Switch to the slower, more compatible connection (remembered on this phone) and reload, once.
    const c = setTimeout(() => {
      if (compatMode) return;
      try {
        localStorage.setItem(COMPAT_KEY, '1');
        window.location.reload();
      } catch {
        // storage unavailable: the buttons below still work
      }
    }, 12000);
    return () => {
      clearTimeout(a);
      clearTimeout(b);
      clearTimeout(c);
    };
  }, []);
  const reset = async () => {
    setResetting(true);
    try {
      localStorage.setItem(COMPAT_KEY, '1');
    } catch {
      // fine
    }
    try {
      await terminate(db);
      await clearIndexedDbPersistence(db); // only the copy kept on this phone; everything is still online
    } catch {
      // nothing more to clear
    }
    window.location.reload();
  };
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-3.5 bg-sand-100 px-6 text-center" aria-label="Loading Siwu Connect">
      {/* The same look as the launch screen in index.html, so opening the app moves smoothly from one to the other. */}
      <span className="flex h-[84px] w-[84px] items-center justify-center rounded-[22px] bg-white shadow-[0_6px_20px_rgba(20,63,86,0.15)]">
        <LogoMark size={60} />
      </span>
      <span className="text-xl font-black uppercase tracking-[0.04em] text-brand-800">Siwu Connect</span>
      <span className="h-[22px] w-[22px] animate-spin rounded-full border-[3px] border-[#d9e6ee] border-t-brand-600" />
      {slow > 0 && (
        <div className="max-w-sm space-y-3 text-sm text-gray-600">
          <p>This is taking longer than usual. Check your internet connection, then try again.</p>
          <div className="flex flex-wrap justify-center gap-2">
            <Button small onClick={() => window.location.reload()}>
              Try again
            </Button>
            {slow > 1 && (
              <Button small variant="secondary" busy={resetting} onClick={() => void reset()}>
                Reset app data
              </Button>
            )}
          </div>
          {slow > 1 && <p className="text-xs text-gray-500">Resetting clears what the app saved on this phone. You stay signed in and lose nothing.</p>}
          <ConnectionCheck />
        </div>
      )}
    </div>
  );
}

/** Signed in and onboarded. */
function RequireMember() {
  const { user, profile } = useAuth();
  const location = useLocation();
  if (user === undefined || (user && profile === undefined)) return <FullScreenSpinner />;
  if (!user) return <Navigate to="/welcome" replace state={{ from: location.pathname }} />;
  if (!profile) return <Navigate to="/onboarding" replace />;
  return <Outlet />;
}

/** Signed in but has not created a profile yet. */
function RequireOnboarding() {
  const { user, profile } = useAuth();
  if (user === undefined || (user && profile === undefined)) return <FullScreenSpinner />;
  if (!user) return <Navigate to="/welcome" replace />;
  if (profile) return <Navigate to="/" replace />;
  return <Outlet />;
}

/** Signed in (with or without a profile). */
function RequireSignedIn() {
  const { user } = useAuth();
  if (user === undefined) return <FullScreenSpinner />;
  if (!user) return <Navigate to="/login" replace />;
  return <Outlet />;
}

/** Only for signed-out visitors. */
function RequireGuest() {
  const { user, profile } = useAuth();
  if (user === undefined) return <FullScreenSpinner />;
  if (user) return <Navigate to={profile === null ? '/onboarding' : '/'} replace />;
  return <Outlet />;
}

export function App() {
  return (
    <>
      <InstallPrompt />
      <HoldMenu />
      <AppRoutes />
    </>
  );
}

function AppRoutes() {
  return (
    <Routes>
      <Route element={<RequireGuest />}>
        <Route path="/welcome" element={<WelcomePage />} />
      </Route>
      <Route element={<PublicLayout />}>
        <Route element={<RequireGuest />}>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/register" element={<RegisterPage />} />
          <Route path="/forgot-password" element={<ForgotPasswordPage />} />
        </Route>
        <Route element={<RequireOnboarding />}>
          <Route path="/onboarding" element={<OnboardingPage />} />
        </Route>
        <Route element={<RequireSignedIn />}>
          <Route path="/setup" element={<SetupPage />} />
        </Route>
        <Route path="/rules" element={<RulesPage />} />
        <Route path="/privacy" element={<PrivacyPage />} />
        <Route path="/delete-account" element={<DeleteAccountPage />} />
        <Route path="/child-safety" element={<ChildSafetyPage />} />
      </Route>
      <Route element={<RequireMember />}>
        <Route element={<AppLayout />}>
          <Route path="/" element={<HomePage />} />
          <Route path="/towns" element={<TownsPage />} />
          <Route path="/towns/:townId" element={<TownPage />} />
          <Route path="/tag/:tag" element={<TagPage />} />
          <Route path="/stories/new" element={<NewStoryPage />} />
          <Route path="/explore" element={<ExplorePage />} />
          <Route path="/directory" element={<DirectoryPage />} />
          <Route path="/directory/new" element={<EntryFormPage />} />
          <Route path="/directory/:entryId" element={<EntryDetailPage />} />
          <Route path="/directory/:entryId/edit" element={<EntryFormPage />} />
          <Route path="/new" element={<NewPostPage />} />
          <Route path="/p/:postId" element={<PostDetailPage />} />
          <Route path="/p/:postId/edit" element={<EditPostPage />} />
          <Route path="/u/:username" element={<ProfilePage />} />
          <Route path="/me" element={<MyProfileRedirect />} />
          <Route path="/search" element={<SearchPage />} />
          <Route path="/saved" element={<SavedPage />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="/settings/:section" element={<SettingsPage />} />
          <Route path="/notifications" element={<NotificationsPage />} />
          <Route path="/chat" element={<ChatListPage />} />
          <Route path="/chat/:chatId" element={<ChatRoomPage />} />
          <Route path="/events" element={<EventsPage />} />
          <Route path="/events/new" element={<EventFormPage />} />
          <Route path="/events/:eventId" element={<EventDetailPage />} />
          <Route path="/events/:eventId/edit" element={<EventFormPage />} />
          <Route path="/market" element={<MarketPage />} />
          <Route path="/market/new" element={<ListingFormPage />} />
          <Route path="/market/:listingId" element={<ListingDetailPage />} />
          <Route path="/market/:listingId/edit" element={<ListingFormPage />} />
          <Route path="/sports" element={<SportsPage />} />
          <Route path="/videos" element={<VideosPage />} />
          <Route path="/watch" element={<VideoGridPage />} />
          <Route path="/towns/:townId/photos" element={<TownPhotosPage />} />
          <Route path="/sports/new" element={<MatchFormPage />} />
          <Route path="/sports/:matchId" element={<MatchDetailPage />} />
          <Route path="/admin/*" element={<Suspense fallback={<PageSpinner />}><AdminPage /></Suspense>} />
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Route>
    </Routes>
  );
}
