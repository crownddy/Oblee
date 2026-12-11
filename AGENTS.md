<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Oblee project notes

Oblee is a Next.js 16 (App Router, Turbopack) + TypeScript + Tailwind 4 app backed by
Supabase (Postgres, Auth, Storage). The visual reference is `design/oblee-prototype.html`;
the running UI must keep that purple, mobile-first phone-frame design.

The session-refresh proxy must stay at `src/proxy.ts`: Next resolves the convention relative to
`src/app`, so a root-level file is silently ignored and tokens stop refreshing.

Commands: `npm run dev`, `npm run lint`, `npm run typecheck`, `npm test` (Vitest, tests in
`src/tests`), `npm run test:db` (Docker Postgres + RLS suite), `npm run build`.

Preview mode: when `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_ANON_KEY` are unset the
app serves the seeded catalogue in `src/lib/demo` and every write returns
`CONFIG_REQUIRED_MESSAGE`. Never fake a successful auth, upload, save or publish.

Server-side authority: `getViewer()` in `src/lib/auth/session.ts` for identity, `requireUser` /
`requireAdmin` in pages, and ownership + admin checks duplicated in SQL functions
(`supabase/migrations/0005_functions.sql`) and RLS (`0006_rls.sql`).

Access rules:
- Private events use `public.can_view_event()` (`0008_private_events.sql`). Never add a policy that
  reads `events` directly; call the helper so children stay consistent with their parent.
- `canViewEvent()` in `src/lib/utils/events.ts` mirrors the SQL rule. Change both together.
- Registration requires `date_of_birth`; `registerSchema` rejects under-18s and
  `handle_new_user()` re-checks in the database (`0009_age_restriction.sql`). Never trust the form.
- Password policy lives in `src/lib/validation/password.ts` (`PASSWORD_MIN_LENGTH` 8,
  `PASSWORD_MAX_LENGTH` 200). `registerSchema`, `resetPasswordSchema` and the live checklist in
  `PasswordField` all read those constants, so change the policy there and nowhere else. Client
  checks are advisory; Supabase Auth stays the authority, and `describeAuthError()` in
  `src/lib/auth/errors.ts` turns its failures into safe, actionable copy without echoing internals.
- `Modal` (`src/components/ui/Modal.tsx`) portals its sheet into `#app`. Keep it that way: rendered
  in place it inherits the action bar's `position: relative` and gets clipped to the bar. It focuses
  `[data-autofocus]` on open, restores focus on close, traps Tab and ignores Escape when
  `dismissible={false}` (use that while a request is in flight).
- Signup and password reset share `usePasswordPair()` (`src/components/auth/usePasswordPair.ts`).
  Add password rules there or in `src/lib/validation/password.ts`, never in one form alone.
- Event cards read three extra facts from the database: `is_free` plus the cheapest
  `event_ticket_tiers.price` (price badge), `profiles.full_name` (organiser, already column-granted
  to anon; never email/phone), and `events.tags` (first two, then "+N"). `pricingFrom()` in
  `src/lib/utils/events.ts` is the single source of truth and is shared by the Supabase and demo
  paths, so a paid event with no tiers shows no badge rather than "FREE".
- RSVP is optional. The wizard's `None` choice stores `contacts: []`, `eventInputSchema` accepts
  an empty list, and the event page renders "No RSVP needed — just turn up." with no contact
  buttons. WhatsApp, call and email contacts keep the same validation when one is added.
- Gradient covers are branded, photo covers are not. `GradientCoverArt` (the event hero, the wizard
  previews and the carousel slides) puts the supplied `BrandLogo` on a light plate near the top and
  centres the event name, with the type stepping down for medium and long names. The gradient hero is
  taller (`.hero--cover`) so the name can run large without crowding the mark. `coverStyle()` still
  owns the gradient. Carousel slides pass `compact` and drop their category chip, because the mark
  takes the top edge; `.czs > .gcover` keeps the poster absolute inside the slide's flex column.
  Cards keep their own composition: a 108px tile has no room for the mark, which collides with the
  price pill, so the poster stays off cards. An uploaded image never renders the poster.
- Cards show no status badge: `event_status` only has published/archived/removed, discovery never
  returns the latter two, and the organiser archive tab labels archived events itself.
- Discovery filtering is built by `buildDiscoveryQuery()` in `src/lib/utils/discovery.ts` and is
  pure: it returns the date range (or an upcoming-only lower bound), the category, escaped search
  terms, PostgREST `or()` groups and the page window. Both `listPublishedEvents` (Supabase) and the
  demo branch use it, so search fields, category handling and pagination cannot drift again. Add
  query-behaviour tests there, not against the demo filter.
- Discovery never shows the past: without an explicit date the query is bounded by `starts_at >= now`,
  and an explicit date/Today/Weekend range replaces that bound. Category and date are ANDed.
- Pull-to-refresh is `PullToRefresh` (`src/components/ui/PullToRefresh.tsx`), mounted as the first child
  of `.body` on the shared `DiscoverScreen` so Home and Explore both get it. It attaches native
  non-passive `touchmove` listeners to that parent (React's own are passive, so `preventDefault` would
  not stop iOS overscroll) and only engages on a vertical pull at `scrollTop === 0`, leaving horizontal
  carousel swipes and ordinary scrolling alone. The server half is `refreshDiscoveryAction`
  (`src/lib/actions/discovery.ts`): it probes the catalogue, then calls `next/cache` `refresh()` so the
  re-rendered route ships in the same round trip. Do not add a second `router.refresh()`; that would
  duplicate the request.
- The settings Appearance card is a disclosure (`AppearanceSection`): collapsed by default, a real
  `<button>` with `aria-expanded`/`aria-controls`, wrapping the existing `AppearancePicker` and
  `THEMES`. Never add a second theme selector or theme list.
- Log out lives only at the bottom of `/settings`, as a full-width card button (`<form action={logoutAction}>`),
  and only for signed-in viewers. The profile header no longer carries a logout control.
- Bottom navigation labels are single words (`Home`, `Explore`, `Saved`, `Settings`) and the
  settings tab uses the `gear` icon. `/profile` stays reachable from the header avatar; the bottom
  bar is not a profile tab.
- Action results surface through `Alert` (`src/components/ui/Alert.tsx`): errors are
  `role="alert"` / assertive, the other tones are `role="status"` / polite, every alert carries a
  labelled close button, and nothing auto-dismisses. `useStatusAlert()` / `useAuthAlert()` own the
  dismissal state; `routeAuthMessage()` (`src/lib/auth/fieldErrors.ts`) keeps password complaints on
  the field so one failure is never reported twice.
- Accounts without a stored date of birth cannot publish, edit or restore events.
  `enforce_verified_organiser()` (`0011_age_verification.sql`) is the authority; the UI gate is
  `requireVerifiedAdult()` and the one-field screen is `/verify-age` (`set_my_date_of_birth`).
- Members change their name at most once every 30 days. `update_my_name()`
  (`0023_name_change_limit.sql`) is the only writer: the 0002 grant is reduced to `avatar_url`, a
  guard trigger refuses every other path, and `my_name_status()` is the only read of
  `full_name_changed_at`. Eligibility is the database clock - never a client timestamp or flag - and
  the row is locked `for update`, so two devices racing cannot both win. Saving the stored name
  returns `unchanged` and costs no allowance. `getMyNameStatus()` in `src/lib/services/profile.ts`
  and `updateNameAction` only report what the RPC decided.
- Event covers are private. `events.hero_image_url` holds an https link or an object path
  (`<organiser-uuid>/<file>`). Sign paths server-side with `resolveEventImages()` in
  `src/lib/services/storage.ts`; never call `getPublicUrl()` and never send a raw path to the browser.
  `can_read_event_image()` (`0010_private_event_images.sql`) decides who may read a file.
- Stored text is capped in SQL as well as in Zod (`0012_content_limits.sql`), because a client can
  call the RPCs directly. Timezones must be real IANA names; `normaliseTimezone()` guards rendering.
- `next` parameters always go through `safeNextPath()`, which resolves against a throwaway base so
  `//host`, `/\host` and control-character tricks cannot leave the site.
- The canonical production origin is `https://www.oblee.online` (`PRODUCTION_SITE_URL`). Every
  answer from `resolveSiteUrl()` passes through `canonicalOrigin()`, which rewrites
  `www.oblee.online`, the bare apex `oblee.online` and the retired `oblee-liart.vercel.app` alias to
  it, so no canonical, sitemap entry, `robots.txt` line or auth email can name the old host.
  `getOrigin()` in `src/lib/utils/request.ts` canonicalises the request origin for the same reason.
- SEO origins are resolved per request by `getSiteUrl()` (`src/lib/site-url.server.ts`): explicit
  non-local `NEXT_PUBLIC_SITE_URL`, then `VERCEL_PROJECT_PRODUCTION_URL`, then the request host,
  then `VERCEL_URL`, then the official origin in a production build (localhost otherwise). `sitemap.xml` and `robots.txt` are `force-dynamic` for this
  reason. Never reintroduce a module-level `siteUrl` constant; `VERCEL_PROJECT_PRODUCTION_URL` is
  optional and is absent when Vercel system environment variables are disabled.
- Back and close controls go through `canGoBack()` / `goBackToOrigin()` in
  `src/lib/navigation/history.ts` so the screen a page was opened from comes back; the route's own
  `backHref` / `fallback` is only used for a direct entry (shared link, new tab).
  `NavigationMemory` in `AppShell` keeps that trail and each screen's `.body` scroll offset, because
  pages scroll inside `.body` where the browser's own scroll restoration cannot reach.

- Saved-event reminders live in `event_reminders`. Saving writes one day-before and one event-day
  row from `notification_preferences` (clock time in the member's time zone, calendar date from the
  event's). `dispatch_due_notifications()` (service role) and `dispatch_my_due_notifications()` (the
  signed-in member, used by `NotificationLive`) both prune reminders for unsaved, cancelled,
  archived, removed or already-started events before inserting. Keep the two in step.
- Category alerts are already end to end: `notify_new_event()` (`0016_notifications.sql`) runs on
  insert because `create_event()` inserts `published`; it reads `notification_category_subscriptions`
  (written by `set_notification_preferences`), skips private events and the organiser, and dedupes on
  `category_match:<event_id>`. `listNotifications()` signs the cover only for those rows, and
  `NotificationList` adds the thumbnail, category chip, "Published" date and "View event".
  `NotificationLive` chimes once per live `category_match` (`src/lib/notifications/sound.ts`) and
  stays silent for catch-up on reopen. No push, email or scheduler involvement.

- `claim_pending_notifications()` leases a notification once (10-minute lease, 5 attempts), so the
  push sender can retry transient failures without sending twice. Never send push from a page or a
  second scheduler.
- Push needs `NEXT_PUBLIC_VAPID_PUBLIC_KEY` (build-time), `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` and
  `PUSH_DISPATCH_SECRET`. Next inlines `NEXT_PUBLIC_*` at build time, so a missing public key
  silently disables `ensurePushSubscription()` until the next deployment.
- `public/sw.js` only navigates to a same-origin absolute path; `//host` and `/\host` fall back to
  `/notifications`. A focused tab suppresses the OS notification and leaves the popup to
  `NotificationLive`.
- `/api/notifications/diagnostics` is the read-only health check (dispatch secret or an admin
  session). It must stay aggregate: no user ids, endpoints, keys or bodies, and the fallback must
  never call an RPC just to see whether it exists. `verdict.scheduler` is only `running` when the
  job is active and its latest `cron.job_run_details` run succeeded recently; otherwise it is
  `disabled`, `never_run`, `failing`, `stalled`, `not_scheduled` or `unknown`.

- The master-admin dashboard lives under `/admin` behind `requireAdmin()`, but the authority is
  `0024_admin_dashboard.sql`: `is_master_admin()` recognises one verified email, and every
  `admin_*` RPC, `set_user_suspended()`, `restore_event()` and `admin_broadcast_notification()`
  is `security definer` with an `is_admin()` guard that also refuses self-demotion, suspending
  yourself and touching the master account. Never filter authority in the browser; a page may
  hide a control, the database must still refuse the call.
- Admin pages read through `src/lib/services/admin.ts` (directory), `admin-metrics.ts` (overview,
  series, breakdowns, analytics) and `admin-system.ts` (storage, notifications, audit, health).
  Each returns `null` when its RPC is missing, and the page renders `Unavailable` — never a zero
  that looks like real data. Health checks are independent and report `unverified`, not healthy,
  when they cannot be read.
- The dashboard shell is `.admin` inside the phone frame: `.app:has(.admin)` widens the frame on
  desktop and `AdminNav` is the only navigation. Do not add a second nav or a second theme.
- Visitor analytics are first-party. `PageViewTracker` in `AppShell` posts one beacon per route
  change to `/api/analytics/collect`, which drops query strings, skips `/admin`, `/api` and
  `/_next`, and stores only day, path, device class, referrer host and a daily salted hash in
  `page_views` (`record_page_view()`). No IP, user agent or user id is stored, Do Not Track is
  honoured. `ANALYTICS_SALT` is required: without it the route stores nothing, because a public
  salt would make the hashes reversible. Three bounds live in `record_page_view()`: the unique
  constraint drops repeats of (visitor, path, day), one visitor gets 300 distinct paths a day and
  the table gets 5,000 rows a day. Retention is `prune_page_views_internal(120)`, scheduled daily
  at 03:17 UTC by 0024 when pg_cron exists; the admin-guarded `prune_page_views()` wraps it and
  logs to the audit trail. Raise the caps together, never one alone.

Gotchas:
- Event statuses are only `published` / `archived` / `removed` (no draft).
- The splash hides itself via `html[data-splash="seen"]`; it runs once per browser session.
- `weekendRange` targets the upcoming Friday for Monday-Thursday.
- Dates are constructed with `toInstant(date, time, tz)`; Africa/Lagos is a fixed UTC+1.

- Notification sound (`src/lib/notifications/sound.ts`): device-local preference `oblee:notification-sound`
  (ON unless `"off"`), toggled in `NotificationSettings`. Unlock on `touchend`/`click`/`keydown` (iOS ignores
  `pointerdown`) and keep listening; `playNotificationSound(id)` resumes a suspended/interrupted context and
  dedupes by id. The toggle's confirmation uses `previewNotificationSound()` called straight from the tap.
  Mobile browsers suspend Web Audio while the page is closed or backgrounded; do not claim
  background sound.
