# Siwu Connect — Project Log

## Status
**2026-11-24: LIVE** at https://siwu-connect.fnorxx.workers.dev (API https://siwu-connect-api.fnorxx.workers.dev).
Setup completed 2026-11-24 from the founder's laptop: key + founder email added, /setup ran all steps green
(rules, 29 indexes, five towns, sign-in domain, Super Admin = fnorxx@gmail.com account).

**Stage:** Phase 1 built and passing all automated tests locally (emulators). **Not yet deployed** —
needs founder-owned Firebase/Cloudflare accounts (see `docs/DEPLOYMENT.md`).

## Completed
- 2026-11-23 — Inspected repository: empty. Added brief, Phase 1 plan, this log.
- 2026-11-23 — **Foundation:** npm workspaces (web, api, shared), TypeScript, ESLint, Vitest, Playwright, GitHub Actions CI.
- 2026-11-23 — **Shared package:** towns (stable IDs), limits, zod validation, search tokens, role permissions.
- 2026-11-23 — **Security rules** (`firebase/firestore.rules`): sign-in required to read; own-profile/post/comment
  writes only; unique usernames; one like per user; exact like/comment counters; posting (20 s) and commenting (5 s)
  cooldowns; blocked users cannot comment on the blocker's posts; reports readable only by moderators of that town;
  roles, announcements, audit log and moderation never writable from the client. 30 tests.
- 2026-11-23 — **API Worker** (`apps/api`): verified Firebase tokens; remove/restore posts and comments; pin posts;
  resolve reports (dismiss / remove / remove + suspend; all reports on the same item resolved together; permission
  checked against the item's real town); suspend/restore users; announcements; roles (Super Admin only; last Super
  Admin protected); avatar upload to R2 with type/size/content checks; account deletion. Every privileged action
  writes an audit-log entry atomically. 18 tests.
- 2026-11-23 — **Web app:** welcome, register, login (email + Google), password reset, onboarding, home (my town /
  All Akpafu), towns, town feed, announcements, pinned posts, create/edit/delete post, post detail with comments,
  likes, report dialog, profiles, block/unblock, search (posts + people, town filter), settings (edit profile,
  blocked users, sign out, delete account), community rules, privacy notice, admin area (reports, users,
  announcements, roles, audit log). PWA with icons; Firebase and React in separate cached chunks; admin code
  loaded only for admins.
- 2026-11-23 — **End-to-end tests:** journeys 1–6 of the brief on mobile (Pixel 7) and desktop, plus access control
  and password reset. 6 tests passing.
- 2026-11-23 — Admin CLI: `seed-towns`, `grant-super-admin <username>`.
- 2026-11-23 — **Redesign to the founder's mockup** (green, white and yellow): three-figure logo (SVG redraw),
  "Four Towns. One Community." welcome screen with town chips (pre-selects hometown at sign-up), town chip
  selector on the home feed, post cards with Like / Comment / Share (Share uses the phone's share sheet or copies
  the link), centre "+" create button, town cards, profile cover, chat-style comments, green admin tabs.
- 2026-11-23 — `scripts/demo-data.mjs`: SAMPLE data for local emulator screenshots only (writes only to the local
  demo-siwu emulator).

- 2026-11-23 — **Launch scope expanded (founder request):**
  - **Events** — calendar with categories (festival, funeral, wedding, church, meeting, sports, community), photo,
    Going/Interested RSVPs with exact counters, add-to-calendar (.ics), share, cancel/edit, report, moderation.
  - **Marketplace** — listings with photo, price in GH₵ (or "contact for price"/free), town and category filters,
    search, WhatsApp and call buttons, mark as sold, safety notice, "For sale" on seller profiles. No payments.
  - **Sports Centre** — matches between town teams (or other teams), live score and minute updated in real time,
    live-update timeline (goals, cards, subs, chances), fixtures, results, league table, "Who will win?" voting
    (one free vote per member, closes at full time). New **Sports reporter** role (no moderation powers).
  - **For early testers** — notification bell (likes and comments on your posts), "Beta" badge + Settings →
    send feedback (Super Admins read it in Admin → Feedback), invite friends via the share sheet, "Welcome our
    newest members" strip on the home feed.
  - Tests: rules 41, API 22, unit 14, end-to-end 8 (mobile + desktop) — all passing.

- 2026-11-23 — **Phone-only setup:** founder can set everything up from a phone. New `/setup` page ("Set up
  Siwu Connect") calls the API, which installs the Firestore rules and indexes (bundled into the Worker by
  `npm run gen:assets`), adds the five towns, authorises the website domain for sign-in and makes the founder
  Super Admin. Only the account whose verified email equals the Worker's `FOUNDER_EMAIL` can run it while no
  Super Admin exists; afterwards only a Super Admin can re-run it. Tested in the emulator end-to-end and against
  a simulated Google API.

- 2026-11-24 — **Founder feedback after first live test:** added **photo posts** (one photo per post, text optional
  when there is a photo; photo must be the author's own upload) and a **"Coming up" events strip** on the home feed.
  Deployed; founder re-runs /setup to install the updated rules.

- 2026-11-24 — **Automatic match clock:** matches store match length and half-time break; the clock counts from
  kick-off, pauses at half time (with a countdown) and resumes, on every device; reporters can correct it.
- 2026-11-24 — **Photos and videos in posts:** up to 4 per post (photos resized on the phone; videos MP4/MOV/WebM,
  ≤50 MB and ≤3 min, preview frame captured on the phone), upload progress, grid view, full-screen photo viewer,
  videos served with byte ranges for phone playback. Limit 30 videos per member.
  Storage cost note: R2 free 10 GB, then about $0.015/GB-month.

- 2026-11-24 — **Big feature round (founder: "complete the project, add chat, Gen Z features"):**
  - Fixes: reporter updates no longer default to a home-team goal; bottom nav Home · Sports · + · Events · Chat
    (profile via the top avatar); Admin → Users lists every member (filters, paging, total).
  - **Chat:** private 1-to-1 messages (only the two members can read them — not admins; block-aware) and group chats
    for All Akpafu + each town (photos, delete own, report, moderators remove with audit log), unread badges.
  - **Gen Z:** Stories (24 h, photo/video/text, rings, viewer), emoji reactions (👍❤️😂🔥😮😢), polls, #hashtags with
    tag pages and trending, @mentions with notifications, bio + vibe emoji, dark mode, weekly town leaderboard.
  - **Directory:** Businesses, Jobs, Scholarships, Training (WhatsApp/call/apply link, deadlines, close/reopen).
  - Explore page (search, trending, leaderboard, directory). Tests: unit 18, rules+API 82, e2e 12.
  - Not built (need paid providers or a budget decision): livestreaming, live audio rooms, in-app payments.
    Phone push notifications need a Firebase Web Push key from the founder — next step.
- 2026-11-24 — **Approvals, friends, video and X-style redesign (founder feedback):**
  - **Who can post what:** members post feeds and stories freely. **Events are admin-only.** Members ask an admin
    with "Request event", which goes to the team's feedback inbox. **Marketplace listings and Businesses & jobs**
    from members wait as "pending" until a moderator approves them in **Admin → Approvals**. The member gets an
    "approved" or "not approved" notification with the moderator's note. Editing re-sends the item for approval.
    Admins' own items go live at once. All of this is enforced in the security rules and the API, with an audit log.
  - **Friends and chat requests:** to chat privately, send a friend request; once the other person accepts, you
    can chat. Unfriending or blocking stops new messages. Requests show in Chat → Requests and as notifications.
  - **Stories for friends only:** a story is visible only to the author's friends at the time it was posted. The
    author sees **how many people viewed it, and who** (tap "N views").
  - **Video:** space is reserved before a video loads (no jumping text), the preview frame shows at once, and
    videos play muted when on screen and **stop when you scroll past**. Only one plays at a time, and none
    autoplay in data-saver mode. Large phone videos are **shrunk to 720p on the phone** before upload (H.264, quick
    start) for faster uploads and playback; the original is used if the phone can't.
  - **X-inspired design:** edge-to-edge posts with an avatar column and an icon action row; underlined town tabs;
    icon bottom bar (Home · Explore · Sports · Notifications · Chat); floating "+" button; side menu from your
    avatar (Profile, Events, Marketplace, Businesses & jobs, Towns, Admin, Settings, theme, invite, sign out); and
    a three-column layout on computers with "What's happening" and "Coming up".
  - **Live match bar** at the top while a game is on (hides on scroll down). **Verified badge**: Super Admins
    (anyone) and Town Admins (their towns) verify accounts; a blue tick shows next to the name everywhere.
  - **Setup fix:** "Run setup" was failing with "Too many subrequests" (Cloudflare's free plan allows 50 outgoing
    calls per request). Setup now runs in parts: the core steps first, then the indexes in batches of 20.
- 2026-11-24 — **Speed and fun round:**
  - **Faster:** posts, profiles and chats are kept on the phone (Firestore offline cache), so the feed opens at once
    with what was seen last and refreshes behind it. The feed loads 10 posts at a time and fetches more automatically
    as you scroll. Videos get a light **360p data-saver copy**, which plays on 2G/3G or in data-saver mode.
  - **Voice notes in chat:** tap the mic, record (up to 2 minutes), and send. Notes are stored as small Opus/AAC files.
  - **Repost and quote:** share someone's post again in the feed, or quote it with your own words. The original
    author is notified.
  - **Siwu word of the day:** admins add words or proverbs with a meaning, an example and a recorded pronunciation
    (Admin → Siwu words). One word shows on everyone's home feed each day. No words are pre-filled: they must
    come from Siwu speakers.
  - **Predictions league:** predict the score of a match before kick-off (3 points for the exact score, 1 for the
    right result). Sports → 🔮 League ranks members and towns over the last 7 days.
  - Speed ideas not done yet: a custom domain (lets Cloudflare cache photos and videos near users); smaller photo
    thumbnails; Cloudflare Stream adaptive video (paid).
- 2026-11-24 — **Search, comments, friends fix and new look:**
  - People search suggests members as you type, matching any part of a name ("men" → Kofi Mensah).
  - Comments open TikTok-style in a sheet over the feed.
  - Friend requests are sent and accepted through the API, with a clear reason when one is refused.
  - New look from the founder's second mockup: teal-navy and gold on a soft sky background, a labelled bottom bar
    with a gold + button, a stories card, quick-action buttons, and a chat list with filters and unread counts.
    The X-style feed and the original logo are kept.
  - Lesson: after each update that changes the security rules, the founder must tap **Run setup again**.
    Private chat failed until this was done.
- 2026-11-24 — **Maintenance round:**
  - **Setup reminder:** when an update brings new security rules or indexes, Super Admins see a gold bar
    "An update needs setup — tap to run it" until setup has run. Setup records a version stamp of the rules and
    indexes in `settings/setup`.
  - **Daily backups:** at 02:23 UTC every night the API copies every collection to a gzipped JSON file in the
    private R2 bucket (`backups/`) and keeps the newest 14. Admin → Backups offers "Back up now" and downloads.
    `scripts/restore-backup.mjs` writes a backup back (tested: a deleted post came back). The free plan's limit
    on outgoing calls per run caps very large databases; a partial backup says so.
  - **Photo previews:** each post photo also gets a ~70 KB preview. The feed shows the preview, the full photo
    opens on tap, and slow connections always get the preview.
  - **Housekeeping:** Wrangler 3 → 4.159.0. React Router: `v7_relativeSplatPath` is on, so admin links are
    absolute. `v7_startTransition` stays off: with it, a page could still show briefly after a tap, and quick
    typing went into the old page (caught by the password-reset test).
- 2026-11-24 — **Admin stories for everyone:** when posting a story, admins choose who sees it: "My friends", or
  "Everyone" in all towns (Super Admin), or "Everyone from <town>" (Super Admin, or that town's Town
  Admin/Moderator). These stories show first in the stories row with a gold ring and a 📢 badge, and an
  "All towns"/town label, for announcements and promotions. Enforced in the security rules: members cannot
  post to everyone, and nobody can see another town's stories by faking their hometown. Needs **Run setup again**.
- 2026-11-24 — **Founder fixes:**
  - The town and All-Akpafu feeds are mixed instead of strictly newest first. Each batch of 20 recent posts is
    ordered by freshness, liveliness (reactions, comments) and a shuffle that changes each time the app is
    opened. Your own post from the last 15 minutes stays on top. Pinned posts stay first; profiles stay newest first.
  - "Town spirit this week" on Explore is now for admins only.
  - Removed the "Photos are made smaller on your phone" sentences.
  - Fixtures show a gold "🔮 Predict the score" button (or "Your prediction: 2 – 1") on upcoming matches.
- 2026-11-24 — **Voice notes fix:** the site's `Permissions-Policy` header turned the microphone off
  (`microphone=()`), so the phone refused it; it now allows it for the site itself (`microphone=(self)`). The
  offline app cache kept serving the old page with the old header, so pages are now loaded network-first (cached
  copy only when offline) and header changes apply at once. Lesson: browser tests run on the dev server, which
  doesn't send the site Worker's headers; check headers on the live site after such changes.
- 2026-11-24 — **Chat upgrades, social extras, safety net:**
  - Chat: "typing…" and ✓ Sent / ✓✓ Seen in private and group chats (`chats/{id}/presence/{uid}`, not town
    rooms); "Active now" and green dots from `users.lastActiveAt`, refreshed while the app is open. Members can hide
    it in Settings → Privacy (then they don't see others' either). Reply to a message (quoted) and react with one
    emoji (❤️😂👍🔥😮😢🙏🏾), on every message.
  - Group chats made by members (only with their friends; up to 50), created through the API. Add friends,
    rename (group admin), members list, leave (the group keeps an admin). Chat → Groups.
  - Saved posts (⋯ → Save post; More → Saved; private). Reply to a friend's story straight into private chat.
    Shared photo album on every event (anyone adds; the author deletes; the town moderator removes).
    Birthdays (opt-in, day and month only: "🎂 Birthdays today" on the home feed). "I'm home" visits (town + until
    date, up to 90 days: "🏡 Home right now").
  - Safety net: website security-header tests (`apps/site/test`) and `npm run check:live` (live site + API
    checks after each deploy, all passing). Fixed along the way: message menus could go off-screen or hide
    under the header, and all pop-up windows shared one title id (screen readers read the wrong title).
  - Needs **Run setup again** (new rules and an index for album photos).
- 2026-11-24 — **Founder decisions and pilot tools:**
  - Minimum age: **13** (final; no longer provisional).
  - Sports reporters per town: when giving the Sports reporter role, choose their town(s). They then add and
    update only matches involving those towns; with no towns chosen they cover all. This is enforced in the rules.
    Sports shows "📣 Match reporters" for each town. The people are chosen by the founder in Admin → Roles.
  - Pilot testers: Admin → Pilot testers (Super Admins and Town Admins) shows testers per town against a goal of
    5, with search to add and an option to remove; there is also a "🧪 Make pilot tester" button on profiles.
    Testers get a 🧪 badge, a notification, a "things to try" checklist on their home page and a feedback button.
    The founder chooses the testers.
  - Share a post in chat: Share → "Send in chat" (friends, groups or town chats, several at once, optional
    note) or "Share outside (WhatsApp…)". The message shows a tappable preview of the post.
- 2026-11-25 — **Getting ready for Google Play (personal account → closed test of 12+ testers for 14 days):**
  - The founder approved the privacy notice and community rules: "Draft" labels removed. The privacy notice was
    rewritten to cover everything the app does now. Contact: privacy@siwuconnect.com (to be forwarded with Cloudflare
    Email Routing once the domain is bought).
  - Public **/delete-account** page (required by Google Play). Account deletion now also wipes chat messages,
    Businesses & jobs entries, event photos, group membership, notifications, saved posts, blocks and read
    markers. It runs in steps (the app repeats the call), so very active accounts stay under Cloudflare's
    per-request limit. Two new collection-group indexes (messages, photos) → **Run setup again**.
  - The site serves **/.well-known/assetlinks.json** for Android package `com.siwuconnect.app` (fingerprints go
    in `apps/site/wrangler.toml` → ANDROID_CERT_SHA256). The manifest has an id, scope and categories. Custom-domain
    lines for siwuconnect.com and api.siwuconnect.com are prepared (commented out) in both wrangler files.
  - `docs/play-store/`: a step-by-step guide (domain, email forwarding, Play Console, PWABuilder package, closed
    test, production), store listing texts, answers for Google's forms (data safety, content rating, target audience,
    app access), feature graphic, icon and six 1080×1920 screenshots.
  - Pilot goal changed to 3 testers per town (15, above Google's 12).
  - Fixed: when fresh posts replaced the copy saved on the phone, or the pinned posts arrived a moment later,
    posts were rebuilt, so a just-opened menu or "Send in chat" window closed. Posts now update in place.
- **One Moderator and one Assistant moderator for all towns** (founder's decision):
  - New role **Assistant moderator**, with the same powers as the Moderator: review reports, remove content and approve
    listings in every town. Neither can post announcements or suspend members.
  - Only one person can hold each of these roles; the API refuses a second one with "There is already a Moderator
    (@name). Remove their role first." Town admins are still per town. Rules changed → **Run setup again**.
- **Own domain siwuconnect.com** (bought by the founder on Cloudflare): website on https://siwuconnect.com
  (www.siwuconnect.com redirects there), API on https://api.siwuconnect.com. The old workers.dev addresses keep
  working, so existing links, installed apps and photos/videos posted earlier still load. The setup version now
  includes the website addresses, so a new address shows the "Run setup again" banner (it allows the address for
  sign-in). The live check (`scripts/check-live.mjs`) now checks the new addresses by default.
- **Story reactions:** viewers tap one of ❤️ 😂 😮 😢 🔥 👏🏾 🙏🏾 on a story (big pop-up animation); saved on their
  view record (`stories/{id}/views/{uid}.reaction`), shown to the author in the viewers list ("❤️🔥 3" on the views
  button) and sent as a phone notification. Rules changed → **Run setup again**.
- **Back button like an app** (`lib/back.ts`): pop-ups close first; tabs don't pile up; no going back into saved forms;
  the top arrow stays in the app. **Chat list:** hold a chat → Mark as read / Delete chat (`chatState.clearedAt`).
- **Officials** (chiefs, assembly members, leaders; set by a Super Admin on the profile: "👑 Make official" + title):
  gold badge and title; nobody can send them friend requests (rules + API); anyone can send them a **message request**
  (`chats/{id}.request = {from, status}`): the sender can write while it waits, the official reads it under Chat →
  Requests and accepts (both can chat) or declines (closed). Their posts are marked `official` (rules check the flag),
  stay at the top of every feed for 48 h and notify everyone with Announcements on. New index (official, status,
  createdAt) → **Run setup again**.
- **Hometown fixed after sign-up** (rules); a Super Admin can change it on the profile ("Change hometown").
- **Feed:** opens on All Akpafu; posts from the last 24 h come first, newest first; older posts shuffled per visit.
- **Chat stickers** (😊 button): 22 small built-in stickers with everyday Twi/English greetings (no Siwu words until
  speakers confirm them), **My stickers** made from gallery photos (cropped square, ~320 px; up to 60 per member,
  private in `users/{uid}/stickers`), "Save to my stickers" on picture stickers others send, and an emoji tab.
  Messages store `sticker` (built-in id) or `stickerUrl`. Rules changed → **Run setup again**.
- **Chat screen like WhatsApp:** inside a conversation the header shows the person (photo, name, active status) and
  stays put when the keyboard opens (`interactive-widget=resizes-content`; iPhone follows the visual viewport); no
  app banner or bottom bar; newest message sits just above the message box.
- **Comments: likes and replies.** Like a comment (`likedBy` list on the comment; rules allow only adding/removing
  your own name). Reply to a comment: replies hang under their top-level comment (one level, `replyTo` +
  `replyToUid`), notify the person answered ("replied to your comment", also on phones) and still count on the post.
  Rules changed → **Run setup again**.
- **Crop before upload** (react-easy-crop): profile photo (round), post photos (Original/Square/4:5/16:9), event and
  listing photos, chat photos, story photos (9:16). Videos and GIFs skip it.
- **Chat:** Enter makes a new line (the Send button sends; Ctrl+Enter on computers); the box grows with the message.
  Tapping a sender's photo opens their profile.
- Settings like WhatsApp (sections), Autoplay videos switch, X-style post action row, top/bottom bars hide while
  scrolling, "edited" label removed, message menu always on screen.
- **Members belong to their hometown** (founder's decision): they see and use only the All Akpafu chat room and
  their hometown's room, and post only in their hometown (choosing whether it also shows in the All Akpafu feed).
  Town admins also have the towns they look after; Super Admins have every town. Enforced in the Firestore rules
  (`inMyTowns`); moderators can still open a single reported room message from any town. Reposts go into the
  reposter's hometown. Shared helper `myTowns()`. Rules changed → **Run setup again**.
- **Google sign-in on our own address**: the site passes `/__/auth/*` and `/__/firebase/*` through to
  siwu-connect-cadd9.firebaseapp.com and the app uses authDomain `siwuconnect.com`, so the sign-in window shows
  siwuconnect.com. The founder added `https://siwuconnect.com/__/auth/handler` to the OAuth client's redirect URIs and
  set the consent-screen app name to "Siwu Connect".
- **Phone and computer notifications (Web Push)**, sent straight from the API Worker (no Firebase Messaging, no extra
  cost): encryption per RFC 8291 (checked byte-for-byte against the RFC's example) and VAPID per RFC 8292.
  - What notifies: private/group messages and story replies (not town rooms), friend requests/accepted, "I'm home"
    visits (friends), comments and @mentions, reactions and reposts, approvals/rejections, verified, pilot tester,
    announcements and admin stories (town or all), new events (hometown), match kick-off/goals/full time (followers of
    either team's town, or all matches), event reminders ~1 hour before (people going), friends' birthdays (07:07 GMT),
    new reports and listings awaiting approval (staff, by town).
  - Members choose kinds in Settings → Notifications (applies to all their devices); "account" news is always on. A
    "Turn on notifications" card shows on Home and Notifications until they decide ("Not now" hides it for 2 weeks).
    iPhone: works once Siwu Connect is added to the Home Screen (the app explains this).
  - The app tells the API what it just saved (`POST /push/notify`); the API checks it is the caller's, new, and not
    already notified (`push_log`), then notifies. Devices: `push_subs`, choices: `push_prefs` — server-only (rules deny
    clients). Signing out, turning off, uninstalling (410 from the push service) or deleting the account removes devices.
  - Big audiences are split into batches of 20 via a service binding to the same Worker (`SELF`), keeping each call
    under the free plan's 50 outgoing requests. Hourly cron `7 * * * *` (reminders, birthdays, tidy-up).
  - Keys: public key in `apps/api/wrangler.toml` (VAPID_PUBLIC_KEY); private key is the Worker secret
    VAPID_PRIVATE_KEY (made with `scripts/gen-vapid-keys.mjs`). Changing keys means everyone turns notifications on again.
  - Fixed: a pop-up window (e.g. "Send in chat") could slip under posts when the feed reordered; windows now render at
    page level.

## Phase 1 acceptance criteria (brief §13) — status in the local test environment
| Criterion | Status |
|---|---|
| Register, log in, log out, recover access | ✅ e2e (reset email sending must be verified on real Firebase) |
| Select and later view hometown | ✅ e2e |
| Town feeds show only that town's posts | ✅ e2e + rules |
| Akpafu-wide feed shows public posts from all towns | ✅ e2e |
| Create, edit, delete own posts | ✅ e2e + rules |
| React and comment, no duplicate reactions | ✅ e2e + rules |
| Report content; moderators review and resolve | ✅ e2e + API |
| Town admins cannot modify another town's records | ✅ rules + API tests |
| Works on common mobile sizes and desktop | ✅ e2e on Pixel 7 + 1280px desktop; real-device check pending |
| Loading, empty, error, permission-denied states | ✅ implemented on every screen |
| No fake buttons; no secret keys in frontend | ✅ only public Firebase web config in frontend |

"Real test environment" (a deployed staging project) is still outstanding — needs accounts.

## Decisions made
- 2026-11-24 — **Photos stored in Cloudflare Workers KV** for now (R2 needs a payment card, which the founder
  doesn't have yet). KV free plan: ~1 GB (≈5,000–7,000 photos), 1,000 uploads/day. Switch to R2 later by binding
  `AVATARS` to a bucket — no app changes; existing photos would need copying across.
- 2026-11-23 — **Fifth town added: Akpafu Sokpo** (founder correction; it was missing from the brief). ID `sokpo`.
  Tagline updated to "Five Towns. One Community." Added to rules, shared code, chips, sign-up, welcome banner,
  admin CLI and tests. Existing databases need `npm run admin -- seed-towns` re-run to add the town record.
- 2026-11-23 — **Founder brought Sports, Events and Marketplace into the first release** (brief §6 had them in
  Phases 2–3). Still excluded: livestreaming, audio rooms, private messaging, stories, payments/escrow,
  betting of any kind (votes are free and for fun). Bottom navigation is now Home · Sports · + · Events · Profile,
  matching the founder's design; Search and notifications are in the header.
- 2026-11-23 — **Design:** follow the founder's mockup. Sports Centre, Events, Marketplace and the notification bell
  shown in the mockup were first left out as later-phase features; superseded the same day (see above).
- 2026-11-23 — **D1** Town names confirmed: Akpafu Odomi, Akpafu Mempeasem, Akpafu Todzi, Akpafu Adokor. IDs `odomi`, `mempeasem`, `todzi`, `adokor`.
- 2026-11-23 — **D10** Launch roles: Super Admins and Moderators. Town Admin role exists but is unused at launch.
- 2026-11-23 — Super Admin can do everything Town Admins and Moderators can, in all towns, plus roles, settings and audit log.
- 2026-11-23 — **D10a** Founder chose **one shared Super Admin login** for now. Recorded risk: the audit log cannot tell
  the two people apart, and one leaked password exposes all admin powers. Can be split into two accounts later with
  no code change (Admin → Roles).
- 2026-11-23 — Founder said "continue with everything else": defaults applied for D2–D8:
  - D2 sign-in: email + password and Google; no SMS.
  - D3 sign-in required to read.
  - D4 users may post in any town; hometown pre-selected.
  - D5 posts are "All Akpafu" by default, optional "This town only".
  - D6 a single "Like" reaction.
  - D7 Firebase free (Spark) plan.
  - D8 founder owns all accounts.
- Technical: admin actions run in a Cloudflare Worker (not Cloud Functions) so Firebase can stay on the free plan.
- Technical: usernames cannot be changed after onboarding (keeps uniqueness simple).
- Technical: post/comment deletion is a "soft delete" — the text is erased but a placeholder record remains so counts
  and reports stay consistent.
- Technical: Cloudflare Turnstile dropped from Phase 1 (it needs a server step before Firebase sign-up); rely on
  Firebase's built-in abuse protection plus rule-enforced cooldowns. Revisit if spam sign-ups appear.

## Open decisions (founder)
- Who will be **Sports reporters** for the first tournaments (Admin → Roles → "Sports reporter").
- Whether marketplace phone numbers should be visible to all members (current) or only after a buyer taps "show".
- Community rules and privacy notice text — drafts are in the app, clearly marked "Draft"; need approval and a privacy contact.
- Logo artwork: the app uses an SVG redraw of the mockup logo; supply the original logo file to use it exactly. Real town photos for the town cards. Domain, social handles.
- People for Moderator roles.
- Pilot group from all five towns.

## Known limitations / issues
- Fixed 2026-11-23: right after signing up or switching accounts on the same phone, the app could briefly treat
  the user as having no profile and send them back to the setup form. The app now tracks whose profile is loaded,
  retries the profile listener if the database refuses it during a sign-in switch, and only trusts a brand-new
  profile once the server has confirmed it. Verified with repeated end-to-end runs.
- Team crests are coloured initials; real club badges can be uploaded later.
- Photos: one per event/listing, max 1280 px / 400 KB, 200 photos per member (R2 free tier is 10 GB).
- Search is basic: whole-word match for posts, start-of-name match for people (Firestore has no full-text search).
- Author names on posts are loaded per author (cached 5 min) — fine at pilot scale; revisit if reads grow.
- Email verification is sent but not required to post.
- Production build warns about the Firebase chunk size (≈110 KB gzip); it is cached after the first visit.
- The Moderator and Assistant moderator don't see "Users" (they cannot suspend, by design); Town/Super Admins do.

## Next steps
1. Founder creates Firebase + Cloudflare accounts → deploy **staging** following `docs/DEPLOYMENT.md`.
2. Test on real Android/iPhone devices on mobile data; verify password-reset and Google sign-in emails/popups.
3. Founder approves rules/privacy text and minimum age; add privacy contact.
4. Pilot with a small group from all five towns; collect feedback before Phase 2.

## 2026-12-01 — Android app built (Play Store)
- Built the Android app (Trusted Web Activity) here instead of on PWABuilder: package `com.siwuconnect.app`, version 1.0.1 (code 2), min SDK 24 (Play requirement), target SDK 36. Project in `apps/android` (see BUILD.md).
- Signed with a new upload key, given privately to the founder (never committed). Upload key fingerprint added to `ANDROID_CERT_SHA256`; site redeployed, so assetlinks.json is live.
- Next: founder uploads the `.aab` to the closed test and sends the Play App signing SHA-256 so it can be added too.
- Play pre-review: Advertising ID = No (the app has no AD_ID permission, no ads SDK). Added public **Child safety standards** page at /child-safety (CSAE zero tolerance, reporting, actions, contact privacy@siwuconnect.com), linked from footer and Settings → About, added to sitemap; site deployed.
- Play App signing key SHA-256 (14:6F:64:…:DB:C4) added to ANDROID_CERT_SHA256 alongside the upload key; site deployed — the Play version opens full-screen.
- Play's post-quantum app signing key SHA-256 (A9:DF:67:…:7F:7F) added to ANDROID_CERT_SHA256 (Play signs with a classical + a quantum-ready key); assetlinks also served on www without redirect.
- Real Play signer found from Play's signed universal APK: 66:13:99:…:0C (CN=Android, Google Inc. — differs from the Console's displayed keys). Added to ANDROID_CERT_SHA256.

## 2026-12-01 — Moderator reports fix
- Bug: Admin → Reports showed "Couldn't load this" for the Moderator (and Assistant moderator). Their role covers every town and stores an empty town list, but the Reports tab treated anyone who isn't Super Admin as a town admin and asked Firestore for reports "in []", which fails. Fixed with `coversAllTowns()` (shared) and a guard in fetchOpenReports; unit test added.
- Chat photos opened the raw file on api.siwuconnect.com (another address), which made the Android app show a browser bar reading "api.siwuconnect.com". Tapping a chat photo now opens the in-app photo viewer.

## 2026-12-02 — New Siwu look (live)
- Posts are full width: photos and videos run edge to edge, with a swipe carousel (1/N counter and dots). Feed videos loop, tap to pause, and have a sound toggle. The action bar shows React, Comment, Repost, Share and Save.
- Teal header with a kente stripe; "More" (≡) moved into the header. The navy floating bottom bar ends with "Me".
- Home: greeting hero with the word of the day, coloured town chips, story cards.
- Profile: hills cover with kente, a gold-framed photo, and chips for hometown, residence, visit, tester and birthday. Tabs: Posts | Photos & videos (grid) | Saved (own profile only).
- Fixed: choosing several photos left the second crop screen stuck on a spinning "Done". Each photo now gets a fresh screen; a new e2e test covers this.
- Back-button e2e test now waits for the pop-up's history step (it was flaky).
- Checks: typecheck, lint, 30 unit tests and 26 e2e tests all pass. Site deployed, and the live check passes (9/9).
- Founder request: removed the greeting card from the top of Home ("clumsy"). The Siwu word of the day is now a slim gold strip under the town buttons, shown only when a word has been added. All 26 e2e tests pass; deployed; live check 9/9.
- Founder request: removed the coloured kente line under the top banner.
- Founder request: removed the kente line from the profile cover too (the stripe is no longer used anywhere).
- Founder request: slimmer bottom bar (50px tall, smaller icons, labels and + button). 26 e2e tests pass.
- Founder request: officials' and pinned posts stay on top of the feed for 24 hours after posting (was 48h for officials, forever for pinned), then mix in with the rest.
- Founder request: a feed order like other social apps (apps/web/src/lib/mix.ts, unit-tested):
  - New posts come first, newest at the top, until this phone has shown them on 2 refreshes (posts older than 3 days never count as new).
  - The rest is a weighted shuffle, new on every refresh: recent posts and posts with more reactions and comments tend to come higher.
  - Officials' and pinned posts sit above the feed while new (2 refreshes). After that, one official post from the last 30 days comes back to the top at random every 2 to 4 refreshes (never the same one twice in a row). This replaces the 24-hour rule.
  - A refresh means: opening the app, coming back to Home after a while, posting, or tapping Home while at the top of Home (new). Loads within 20 seconds count as one. Each phone remembers what it has shown in localStorage.
  - Fixed a bug in the random-number helper (it could return negative numbers).
- Founder report: a member's app was stuck on the loading spinner, which showed the setup link. Firebase was up (it answered normally). The slow-loading screen no longer shows the setup link; it now offers "Try again" after 8 seconds and "Reset app data" after 20 seconds (clears the Firestore copy kept on the phone, then reloads).
- Loading screen: "Check connection" tests the internet, the Siwu server, the phone's clock (the API /health now returns the server time), whether Google's sign-in and database services are reachable, the sign-in, and a direct read of the account from the database with the exact error. Members can screenshot it for support.
- Founder's phone: Check connection showed Google reachable but "Reading your account: unavailable" on both Wi-Fi and 5G, while the database answers normally from elsewhere, so the database's live connection was blocked on that phone. Added compatibility mode (Firestore experimentalForceLongPolling, remembered on the phone): switched on automatically when loading is stuck for 12 seconds (one reload), and by Reset app data. The check screen shows "Compatibility mode" when it is on. Verified posting works in this mode; all e2e tests pass.
- Founder request ("the app feels rigid"): smooth feel, CSS-only (opacity and transform), off for people who prefer less motion. Pages slide in (from the right going forward, from the left going back; full-screen videos only fade). Buttons and bottom-bar items press slightly when tapped. Windows rise and fade in, and the background fades. The like heart and reaction emoji pop. Chat messages already slid in. All 26 e2e tests pass.
- Founder request: the bottom bar now sits flush at the bottom and runs the full width of the screen (rounded top corners only).
- Founder request: group photo and group info. Tap the group name in a chat (or ⋯ → Group info) to see the photo, name, "About" and members. Group admins can change or remove the photo and write the About (up to 300 characters). New API POST /chats/:id/info (admins only; the photo must be one the admin uploaded to our server). Group photos show in the chat list too.
- Founder report: when adding a business, job, scholarship or training, the category box was squeezed and covered. The category is now a row of tap-to-pick chips with "Other…", which opens a full-width box; Town has its own full-width row.
- Founder request: admins keep the category lists (Admin → Categories): add, remove, reset to the starting list, and add "Suggested by members" (categories members typed under "Other"). Stored in Firestore categories/{kind}; staff write, members read. Rules changed → **Run setup again**.
- Fixed: the photo crop screen opened behind any open window (e.g. cropping from inside Group info). It is now a real window on top.
- Fixed: messages ("Saved", errors) were hidden behind open windows. They now show above them.
- Tests: 35 unit, 137 rules and API, 27 e2e pass (new e2e: group info with about and photo, several photos each cropped, category chips).
- Founder request: videos in chats and groups. The camera button in a chat now takes a photo or a video (MP4, MOV or WebM, up to 50 MB and 3 minutes; big ones are made smaller on the phone first). A progress bar shows while it sends. Videos play inside the chat, with a preview picture until played. They are stored apart from post videos (`/uploads/video?to=chat` → `chatvideos/`, 200 per member), so chatting doesn't use up the 30 videos for posts. Deleted with the message's account. Notifications say "🎥 Video".
- Founder report: long chat messages were cut at 2,000 characters without warning. Messages can now be 10,000 characters (rules too); a counter shows near the limit, and very long messages open with "Read more".
- Founder request: hold a message for its options, like WhatsApp (also right-click, or ⋯ on computers): reactions, Reply, Copy (whole text to the clipboard), Forward (to one or more chats, marked "Forwarded"; photos, videos, voice notes and stickers can be forwarded), Delete, Report. On phones the ⋯ buttons are hidden and holding doesn't start a text selection. Rules: a forwarded message may carry another member's upload; others must be your own.
- Connection check: now also tests the sign-in renewal service (securetoken.googleapis.com), renews the sign-in, reads the account as a plain web request, and shows the full error and Chrome version. The founder's phone still fails with "unavailable" in compatibility mode.
- Rules changed → **Run setup again** (works at /setup even when the app is stuck loading: it needs only the sign-in).
- Tests: 35 unit, 139 rules and API, 28 e2e pass (new e2e: long message + Read more, hold → Copy (clipboard checked), Forward, video in a group chat).
- Founder report after running setup: a long private message still failed ("Slow down…"). The rules accept it in the emulator (tested up to 9,990 characters with curly quotes and emoji in a private chat), so the live rules were most likely still the old ones (setup run before the deploy, or not yet in effect). Safety net: if a long message is refused, the app sends it in parts of at most 2,000 characters, split at paragraphs (unit-tested). The error now says "Message not sent. Wait a second and try again." instead of blaming speed.
- Founder request: tap a profile photo (on a profile) or a group photo (in Group info) to see it full-screen; Back or ✕ closes it. Profile photos now also save a large copy (1080px, `avatars/{uid}/{id}-full.webp` via `/uploads/avatar?full={id}`), used only in this viewer; lists keep the small 256px photo, so the app is no slower. Older photos open at their saved size until the member changes their photo. No rules change. Tests: 140 rules and API pass; group info e2e covers the viewer.
- **Bug (mine): setup was installing old rules.** The API carries a copy of the rules (`apps/api/src/generated/firebase-assets.ts`, made by `npm run gen:assets`), and `deploy:api` didn't regenerate it, so setup kept installing the 30 Nov rules. Today's rule changes (directory categories, group photo/about, chat videos, forwarding, 10,000-character messages) were never live; long messages were split into parts by the safety net. Fixed: `deploy:api` now runs `gen:assets` first, and an API test fails if the bundled rules differ from firebase/firestore.rules. API redeployed with current rules → **Run setup again**.
- Founder request: tapping what a message refers to takes you there. A quoted reply scrolls the chat to the original message (loading earlier messages if needed) and flashes it gold; if it's gone, a message says so. "Replied to a story" opens that story in the viewer while it lasts (24 hours), otherwise says it has ended. Shared posts already opened the post (now covered by the e2e test). Tests: 38 unit, 28 e2e pass.
- Founder report: on Add business (and any form), opening the keyboard pushed the bottom bar up over the form. On phones the bar now steps aside while a text box is being typed in and returns when typing ends (also when the keyboard is closed with Back, detected from the screen growing again). e2e checks it on the job form.
- Founder request (Telegram-style attach): the camera button in chats and "Photo or video" on a new story now open a sheet from the bottom with Camera, Record video and Gallery (new AttachSheet component, a modal window so it sits above everything). Posts already had these three buttons. A web app can't show the phone's recent photos inside the sheet; Gallery opens the phone's picker. Also fixed: after tapping a quoted reply, the chat could pull back down to the newest message when your own reply was confirmed (no auto-scroll for 2.5 s after a jump). 26 e2e passed in the full run; the two affected tests then passed twice each.
- Founder request: tapping the Siwu Connect banner (phones) while scrolled down glides back to the very top of the page (like X); tapping it at the top still goes Home. The Beta badge inside it still opens feedback only. New e2e test.
- Founder approved: **sign-in renewal fallback.** The founder's phone could reach Google but its hourly sign-in renewal (POST securetoken.googleapis.com/v1/token) failed with auth/network-request-failed, so the database stopped answering and the app hung on loading. Now, if that request fails or gets no answer in 10 s, the app sends the same renewal to `POST /auth/token` on the API, which passes it to Google unchanged (only for the website's own Firebase key, var FIREBASE_WEB_API_KEY; only refresh-token renewals; nothing stored or logged) and returns Google's answer. A phone that needed it goes straight to the server for 7 days, falling back to Google directly if the server doesn't answer. Implemented as a wrapper around `fetch` for that one URL only (apps/web/src/lib/token-fallback.ts, 4 unit tests); API tests cover the relay and refusals. Checked live: a fake token through api.siwuconnect.com reaches Google (INVALID_REFRESH_TOKEN, CORS ok); another key gets 404. Check connection shows "Through the Siwu server" when used.
- Founder request: voice notes play at 1×, 1.5× or 2× (tap the speed chip; the choice is kept for the next voice notes), and tapping the bar jumps to that point. e2e covers the speed chip.
- Tests: 142 rules and API, 42 unit, 29 e2e pass.
- Founder request: back to the floating bottom bar with rounded corners (inset from the sides and bottom), keeping the slim 50px size.
- Founder request: posts reach everyone (no need to be friends), so each post header now has a small "+ Add" pill that sends the poster a friend request. Hidden on your own posts, for officials (they take messages, not requests), and once you are friends or a request exists either way; turns to "Requested" after tapping. e2e (genz) covers it. Tests: 42 unit, 29 e2e pass. Site deployed, live check 9 ✅.
- Founder request: removed the "🏡 Home right now" card from the home feed. "I'm home" now shows as a bold "🏡 In <town> now · until <date>" badge on the member's profile, and each friend gets a bell notification ("… is home in Todzi until Sat 6 Dec 🏡 Say hello!", opens their profile) as well as the phone notification, once per visit. API test covers it. Tests: 143 rules and API, 42 unit, 29 e2e pass. API and site deployed, live check 9 ✅.
- Founder request: new feed order (replaces the shuffle). "For you": posts not seen yet first, newest at the top; a post counts as seen after about a second on screen (IntersectionObserver, remembered on the phone, up to 1000 ids). Seen posts go below, ordered by score = (1 + 0.4·log2(1 + reactions + 2·comments)) × boost ÷ (hours + 2)^1.5, with ×1.3 for friends and ×1.15 for your own town; no randomness, old posts never come back up. New "For you / Latest" switch above the feed (Latest = newest first, remembered on the phone). Officials' spotlight above the feed unchanged. Unit tests rewritten (mix.test.ts), e2e (genz) covers the switch. Tests: 42 unit, 29 e2e pass. Site deployed, live check 9 ✅.
- Founder request: downloads. Photos (post menu "Download photo(s)", the full-screen photo viewer "Save" button, chat hold-menu "Download photo") are saved as JPEG with a small "Siwu Connect" stamp (logo + name, dark see-through pill, bottom-right, sized to the photo; founder approved the preview); the copy in the app stays clean. Videos (post menu, chat hold-menu) are saved as they are. Drawn on the phone (lib/watermark.ts, components/Download.tsx); photos are read with ?dl=1 so the cached copy is not reused. e2e (community) checks the stamped JPEG download and the post menu saving photo + video. Tests: 42 unit, 29 e2e pass. Site deployed, live check 9 ✅.
- Founder request: tester participation tick. Testers' phones note each UTC day the app is open (users/{uid}/days/{YYYY-MM-DD} = {at}; rules: only the tester, only today's date, create once; admins can read; removed on account deletion). Admin → Pilot testers shows next to each tester "N/14 days" or "✅ N days" at 14+, plus "Last: today / N days ago" (red at 3+ days). Testers see a note in their checklist that the dates they open the app are shared. Rules test + e2e (genz). Tests: 144 rules and API, 42 unit, 29 e2e pass. API + site deployed; founder must run setup for the new rule. Counting starts today.
- Founder request: tagging in chats. In a group or town chat, typing "@" + letters shows a "Tag someone" list (group members; for a town chat, members of that town found by name), tapping fills in @username. Tagged names show as links; your own is highlighted gold; links also work in your own (dark) bubbles now. Tagged members get a bell notification ("… mentioned you in Family 📣", opens the chat) and a phone notification "📣 X mentioned you", even in busy town chats (which otherwise send none); only members who can see the chat; up to 10 per message. No rules change. API test + e2e (genz). Tests: 145 rules and API, 42 unit, 29 e2e pass. API + site deployed.
- Founder request: no blank screen on refresh. The browser's own pull-to-refresh (full reload, white screen) is off (overscroll-behavior-y: none); the app has its own (components/PullToRefresh.tsx): pull down at the top of a page, a round refresh icon follows the finger, let go past 70px and everything on screen loads again (refetch of active queries, max 10 s spinner) while the page stays. Not in a chat, the full-screen videos, or with a window/menu open. A full reload or cold start now shows a launch screen (logo tile, SIWU CONNECT, spinner) straight from index.html, and the app's own loading screen looks the same, so there is no white flash. e2e (genz, mobile): a post made in another tab appears after pulling, without a page reload. Tests: 42 unit, 30 e2e pass. Site deployed, live check 9 ✅.
- Founder request: no Chrome menus on long-press. Holding a photo, video or link no longer opens the browser's menu ("Open in new tab", "Download image", …); the app shows its own bottom sheet (components/HoldMenu.tsx): photos → Save photo (full size, with the Siwu Connect stamp; avatars try the large copy first), videos → Save video, links → Open / Copy link / Share link. Buttons get no menu; text boxes keep copy/paste; plain text can still be selected; chat messages and the like button keep their own hold menus; stories (hold to pause) get none. iPhone: -webkit-touch-callout off on img/video/a. e2e (community) checks the photo and link menus. Tests: 42 unit, 30 e2e pass. Site deployed, live check 9 ✅.
- Founder request: Super Admin powers. (1) **Message anyone**: on any profile the Super Admin gets a "Message" button (also for officials and non-friends); it opens the private chat straight away (chats/{dm}.byAdmin = admin uid; an existing chat is taken over the same way), and both sides can write with no friend request. The other person sees "Siwu Connect admin" in gold under the name. Blocks still apply. Rules: only a Super Admin can set byAdmin, only to themselves; messages allowed when byAdmin is a Super Admin who is in the chat. (2) **Groups**: a Super Admin who is in a group can change its name, photo and About like a group admin (API /chats/:id/rename and /info). (3) **Town pages**: Super Admin "Edit town" on each town page: picture (crop 16:9/4:3/square) and description (≤500), via POST /admin/towns/:townId (audit town.edit). The picture shows on the Towns list, the town page, and as the town chat's avatar in the chat list and header. Setup now keeps a town's picture and description (update instead of overwrite). Tests: rules (admin DM), API (groups + towns), e2e (genz). 148 rules and API, 42 unit, 31 e2e pass (two older desktop tests flaky once, passed on rerun). API + site deployed, live check 9 ✅. Founder must run setup for the rules.
- Founder requests (6): (1) **People you may know**: GET /friends/suggestions (API) gives friends of your friends (most mutual friends first), then members from your hometown, newest first; never yourself, existing friends or requests, blocks either way, officials or suspended members; up to 20. Shown as cards (photo, "2 mutual friends" / "From Odomi", Add friend, × to hide on this phone) on Home and in Chat (Friends and Requests tabs). (2) **Tags in comments notify**: "@" in a comment box shows a "Tag someone" list; tagged members (up to 10, stored as comments.mentions) get a bell notification "mentioned you in a comment 📣" (opens the post's comments) and a phone notification. Rules: comments may carry `mentions`; notification `cmention_{commentId}` only for someone in that new comment's mentions. (3) **Draw on chat photos**: the crop screen for a chat photo has "✏️ Draw on photo": pen in 9 colours and 3 sizes, Undo, Clear, Turn (components/PhotoEditor.tsx). (4) **Swipe between tabs** (phones): swipe left/right on Home, Sports, Chat or your own profile to move along the bottom bar (lib/swipe.ts); ignored in text boxes, videos, open windows, anything that scrolls sideways (story bar, chips, suggestion cards) and near the screen edges. (5) Tapping a commenter's **profile picture** opens their profile. (6) **Town admins no longer manage members**: Users, Pilot testers and Categories tabs are hidden for them; suspending, verifying and pilot testers are Super Admin only (canSuspend, enforced in the API); rules stop town admins editing directory categories. Tests: rules (comment mentions, categories), API (suggestions, verify), unit, e2e (extras, mobile). 150 rules and API, 34 unit, 21 mobile e2e pass. Not deployed: API + site deploy and the founder's setup run (rules) are needed.
- Founder request: **free crop**. The crop screen has a new "✂️ Free" shape (components/FreeCrop.tsx): the whole photo shows with a box on top; drag a corner or an edge to make the box any size and shape, drag inside to move it (rule-of-thirds lines, outside darkened, outlined handles so they show on light photos). It starts as the whole photo, so Done straight away keeps it as it is. Free replaces "Original" (same result when untouched) and is the first choice for chat photos (also Square, 4:5, 16:9 now), posts and events/listings; second for stories. Profile photos, group photos, stickers and town pictures keep their fixed shapes. e2e (extras) drags the bottom edge up and checks the photo comes out wide. 21 mobile e2e pass. Not deployed.
- Founder report: uploads "sometimes" said "Something went wrong" (after upgrading Firebase). Fixes: (1) **Retries for brief hiccups**: the API's Firestore reads (get, query, new getMany) are tried up to 3 times on 408/429/5xx or a network error; the Google sign-in token exchange twice. Writes are never repeated. In the app, `api()` tries uploads and GET calls up to 3 times (0.8 s, then 2.5 s apart) on 5xx/Cloudflare errors or no connection; other actions are not repeated. Server errors now show their number ("Something went wrong (error 503)") so causes can be told apart. (2) **People you may know** was over Cloudflare's free-plan limit of 50 outgoing calls per request for members with many friends (and read heavily): now 10 random friends × 100 friendships, and every person checked in one batchGet: about 16 calls and at most ~1,100 reads. Tests: 150 rules and API, 21 mobile e2e pass. Needs deploy:api and deploy:site.
- Founder request: **chat wallpapers** (like WhatsApp). 🎨 in every chat's header opens "Chat wallpaper": Plain, 11 presets (Sky, Mint, Blush, Sunset, Gold, Dots, Stripes, Lilac, Night, Forest, Charcoal) or "Use my photo" (crop 9:16 or Free, uploaded like a chat photo) with a "Darken photo" slider; for "This chat" or "All chats" (a chat's own choice wins). Only the member sees it; kept on the phone (localStorage `siwu.wallpapers`, lib/wallpaper.ts), like the theme. The wallpaper stays put while messages scroll; short notes on it (town-chat note, "No messages yet") get a light pill. No rules or API change. Also: swipes between tabs now use the touch's own time (a quick swipe on a busy page was sometimes ignored). e2e (extras): preset for one chat, photo for all chats, remembered after reload. 22 mobile e2e pass. Needs deploy:site only.
- Founder report: Firestore reads jumped from ~20–40K/day (Dec 1–5) to 152K on Dec 6 (102K paid), the day "People you may know" went live. Cause: the app forgot the suggestions 5 minutes after leaving Home and asked again, and the first version could read thousands of records per ask. Fix: suggestions are kept on the phone for 12 hours (localStorage `siwu.suggestions.<uid>`); the API checks 6 random friends × 60 friendships and 20 hometown members (about 12 calls, at most ~450 reads per ask). Tests: 150 rules and API, extras e2e pass. Needs deploy:api and deploy:site.
- Founder request: **Confirm password** on Create account. A second "Confirm password" box under Password; if they differ, "The two passwords are not the same. Type them again." and nothing is created (the hint under the box also says so while typing). e2e (journeys) checks a mismatch is refused, then signs up. Needs deploy:site.
- 2026-12-07: merged branch ccr-10c2b39b-vdigtd (9c557b1: chat wallpapers, confirm-password box on sign-up, retries for brief server/Google hiccups on reads and uploads, friend suggestions cached 12 h with one batched check, error numbers) into ccr-baad086f-side6k, keeping its api.ts. Fixed the setup e2e test for the new Confirm password box. No rules change in these commits (bundle unchanged). Tests: 42 unit, 150 rules and API, 34 e2e pass. API + site deployed, live check 9 ✅, 0 server errors after deploy. Work continues on ccr-baad086f-side6k.
- 2026-12-07 — Founder request: the full-screen Videos viewer plays videos in a random order (shuffled each time it opens or the app is reopened) instead of newest first; the video tapped still plays first. Each visit gets its own order and it never reshuffles while watching (gcTime 0, no refetch on reconnect). No extra reads. Also: private chats no longer leave an empty picture space on the left of the other person's messages.
- 2026-12-07 — Founder request: **Sign-in help** (Admin → Sign-in help, Super Admin only) for members who forgot their password or which email they used. Find the member by name, @username or full email; see the email they sign in with (Copy), how they sign in (email and password / Google), whether the email is confirmed, when they joined and last signed in. "Send reset email" (Firebase emails them a reset link) or "Get reset link" (one-time link shown with "Copy message" and "Send on WhatsApp"; expires in about an hour). The member chooses the new password; the admin never sees or sets it. Google-only members get advice instead of a reset. Admin accounts are refused (they use "Forgot password?" themselves). Every lookup and reset is audited (member.signin.lookup / resetLink / resetEmail). API: GET /admin/signin?email=, GET /admin/signin/:uid, POST /admin/signin/:uid/reset {mode}; uses Identity Toolkit accounts:lookup and accounts:sendOobCode (returnOobLink) with the service account. No rules change. Tests: API (2) + e2e (genz). 152 rules and API pass. API + site deployed, live check 9 ✅.
- 2026-12-07 — Founder request: **edit chat messages.** Hold your own text message → Edit: the text goes into the box with a gold "✏️ Editing message" bar (× cancels); Send saves it. Like WhatsApp: only within 15 minutes of sending, not stickers or forwarded messages; an emptied message is refused (delete it instead). Edited messages show "edited ·" before the time, and the chat list preview follows when it was the last message. Rules: sender only, only text + editedAt (= request time), createdAt + 15 min, text 1–10,000; the chat preview's lastMessage.text may change only together with that edit (getAfter editedAt == request time). Mention notifications are not re-sent on edit. Also fixed the full-screen videos e2e for the shuffled order. Tests: 153 rules and API, 42 unit, 38 e2e. API + site deployed, live check 9 ✅. Founder must run setup for the rules.
- 2026-12-08 — Founder check: town-only posts. Fixed two gaps: (1) the All Akpafu feed now also shows the member's own town's "This town only" posts (query: or(visibility == akpafu, townId == my hometown) + status published, both existing indexes); (2) other towns' town-only posts are hidden from members everywhere they could appear (that town's tab, profiles, photo grid, hashtag pages, search, saved, and opening a link shows "Only for <town>"). They stay visible to the author and to admins/moderators of that town (lib/visibility.ts canSeePost). Client-side only, matching the post option's wording ("Only this town's feed"); database rules still let any signed-in member read a post if they go around the app. e2e (genz) covers both members and the Super Admin. Tests: 42 unit, 40 e2e. Site deployed, live check 9 ✅.

## Profile covers use the hometown picture (2026-12-10)
- A member's profile cover now shows their hometown's picture (set by the Super Admin on the town page). Towns without a picture keep the hills drawing. Cover is taller when it is a photo.
- No extra reads in practice: reuses the cached towns query (5 documents, kept 10 minutes).
- e2e: genz.spec Super Admin test checks an Odomi profile shows the town picture and a Todzi profile keeps the drawing.

## Super Admin posts notify everyone (2026-12-10)
- Officials' posts already sent a phone notification to everyone with "Announcements" on. Now the Super Admin's posts do too, even without the official badge (server checks admin_roles).
- A town-only post (official or Super Admin) now notifies only that town; before, an official's town-only post alerted all towns, who couldn't open it.
- Plain reposts (no text) don't alert everyone.
- Phone notifications only (no bell entries for everyone: that would be one write per member per post).
- Tests: push.test (Super Admin, town-only, repost). Fixed a flaky videos e2e (it ignored "Video three" when reading the shuffled order).

## New look preview, Super Admin only (2026-12-12)
- Settings → Appearance → "New look (preview)" switch, shown only to the Super Admin; saved on that phone only (localStorage `siwu.look`). Sets `<html data-look="v2">`; Tailwind `v2:` variant and a few CSS rules in index.css style the preview. Everyone else keeps the current look.
- Feed: posts are rounded cards; photos sit in a rounded frame; over photo posts the buttons float on frosted glass (icons only). Video posts keep the bar below (their controls are at the bottom).
- Videos: glass top buttons, action pill on the right, town under the name, progress line, "Add a comment…" bar.
- Chats list: dark rounded header with "Chats", search bar, segmented tabs, list in one white rounded card. Conversation: dark rounded header, rounder bubbles, floating message bar with a gold send/mic button.
- No extra Firebase reads. To remove: delete lib/look.ts uses and the `v2` styles.
- e2e: tests/e2e/newlook.spec.ts (member has no switch; Super Admin on/off; saves screenshots).

## New look preview, round 2 (2026-12-12)
- Founder: chats OK but not blending with dark mode; prefers the old feed; stories round. Still Super Admin only.
- Feed post cards back to the current look (PostCard.tsx/Feed.tsx restored; frosted-glass CSS removed).
- Stories: in the preview, round circles with the person's photo in a ring (gold/teal when new, grey when seen, gold for announcements); "Your story" is your photo with a gold +.
- Dark mode: the chats header, list card and conversation header use dark surface colours (#16213a / #121a2a) instead of white and teal; the selected tab is teal with white text. Fixes names being white on white.
- Round stories now show the latest story itself (photo, video still with ▶, or the coloured text), like WhatsApp; the ring has one segment per story (gold for announcements, grey once seen). Your own story is first, labelled "Your story", with a gold + to add another (no separate "Your story" circle when you have one).

## New look on for everyone (2026-12-12)
- Founder approved: round stories, new videos screen, new chats list and conversation are now the standard look for all members. Preview switch removed.
- `NEW_LOOK` in apps/web/src/lib/look.ts: set to false to go back to the previous look (old screens still in the code).

## Google Play closed test, round 2: count app days only (2026-12-22)
- Google refused production access ("more testing required… 14 days with real testers"). Likely cause: testers used the website/APK, which Google can't see.
- Tester days now record `via: 'app' | 'web'`. The Android app (TWA) opens the site with an `android-app://com.siwuconnect.app` referrer, remembered for the visit in sessionStorage (`siwu.inApp`). A browser day becomes an app day if the app is opened later that day (rules allow only that one change).
- Admin → Pilot testers counts only 📱 app days toward 14, shows "App last: …", and "+N in browser (not counted)". Days recorded before this change have no `via` and count as browser days.
- The tester checklist shows "Important: use the Google Play test app" with a "Join the test on Google Play" link (play.google.com/apps/testing/com.siwuconnect.app) when not in the app, and "✅ You're using the Google Play test app" inside it.
- Needs Admin → Setup (security rules) after deploy.

## Reposts fix + Christmas decorations (2026-12-23 / 25)
- Tester feedback: reposts often showed "This post is no longer available". Cause: the post page cached `{ post, liked }` under the same query key (`['post', id]`) that quoted posts read as a plain post. The post page now uses `['postPage', id]`; a quoted post that fails to load offers "Tap to try again". e2e: open a post, repost it, go Home.
- Christmas (components/Christmas.tsx), 15 Dec – 1 Jan only, switching off by itself: lights under the top bar, Santa hat on the logo, "Merry Christmas" under the name, a closable greeting card on Home ("Share a Christmas photo" opens /new?text=… with #AkpafuChristmas), gold stars falling for ~3 s once per app open (not with reduced motion). No database reads. e2e: tests/e2e/christmas.spec.ts (clock set to 24 Dec, then 5 Jan).

## Chats open at the first unread; who reacted; Christmas emoji (2026-12-25)
- Chat room: `readSince` = my lastReadAt from the server (not the phone's cached copy; 3 s fallback offline) when the chat opens; the first message from others after it gets a gold "N new messages" line and the chat opens there (stays put until the reader reaches the bottom). Never-opened private/group chats count everything from others as new; town chats open at the newest. Round ↓ button above the message box goes to the latest. The 0.4 s re-settle on the line is skipped once the reader has moved.
- Posts: the reaction count is a button ("See who reacted") opening a list of reactors with their emoji, filterable by emoji (reads posts/{id}/reactions only when opened). Count shows the top 3 emoji.
- Emoji picker: a "🎄 Christmas" row during the season (15 Dec – 1 Jan).

## Posts with 3+ photos refused (tester) — Firestore's 1,000-step limit (2026-12-29)
- Cause: the post-create rule ran out of Firestore's 1,000 evaluated expressions with 3–4 media items (helper calls and the `(/[^/]+)*` URL pattern were costly); the app showed every refusal as "You're posting quickly".
- Rules: URL patterns without the nested path group (all stored URLs are `https://host/{folder}/{uid}/{file}`); media items checked flat, with the two patterns built once per post (`let`); poll checks flat. Rules test covers 3–4 photos/videos with a long text, @mention and a 4-option poll, and that others' uploads and a 5th item are still refused.
- Known limit: a poll with 4 videos is still over the limit; the app says "A poll can have up to 3 videos".
- "Posting quickly" is shown only when the last post really was under 20 s ago; other refusals say the post couldn't be shared.
- Needs Admin → Setup (rules).

## Security check and tidy-up (2026-12-29)
- Reviewed rules (chats, stories, notifications, private data, admin roles), API auth/admin checks, secrets in git (none; the Firebase web key is public by design), unsafe HTML (none).
- HSTS (`max-age=31536000; includeSubDomains`) on the site and the API; API adds nosniff to every response.
- hono 4.6.12 → 4.13.28 (advisories were in middleware we don't use). react-router-dom 6.28.0 → 6.30.6; the remaining advisories need v7 (open redirect via crafted paths, SSR-only issues) — our navigations are fixed paths or same-origin URLs, and the two URL-driven ones now collapse leading slashes/backslashes.
- Left for after Play production approval: firebase 11 → 13 (grpc-js advisory is server-side only), zod 3 → 4, react-router 7.
- Known design choice: uploaded media (incl. chat photos/voice notes) is served by unguessable URL without sign-in.
