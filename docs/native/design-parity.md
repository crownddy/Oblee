# Oblee native design parity specification

Status: proposal for review. No app code has been written. Nothing in this document changes
the website.

The website is the design authority. The Android and iOS apps must look like the website, not
like a generic native app with Oblee colours. This document records what the website actually
renders, which parts translate 1:1 to native, and which parts need a native control to stay
usable.

## 1. Non-negotiables

1. No new visual identity, no new palette, no new typeface, no extra themes.
2. The six appearances stay six: Classic (default), Dark mode, Glassmorphism, Minimalist,
   Vibrant 3D, Christmas. Same names, same order, same descriptions, same swatches.
3. Brand assets, terminology, icons and copy come from the website unchanged.
4. Native substitutions are limited to the list in section 11. Anything else needs approval
   before implementation.
5. A screen that is not listed in section 10 is out of scope for the first release.

## 2. Reference material

| Source | Path |
| --- | --- |
| Design tokens and all component CSS | `src/app/globals.css` (3,482 lines) |
| Visual prototype the site was ported from | `design/oblee-prototype.html` |
| Theme list, category palette, cover palettes | `src/lib/constants.ts` |
| Theme persistence | `src/lib/theme.ts`, `src/components/layout/ThemeScript.tsx` |
| Icon set (path data) | `src/components/ui/Icon.tsx` |
| Screens | `src/app/**/page.tsx` |
| Brand files | `public/brand/` |
| Screenshots | `docs/native/screenshots/` |

Screenshots were captured on 4 December 2026 at 390 x 844 CSS px, Chromium headless, demo
catalogue (Supabase not configured), reduced motion, splash dismissed. The same viewport is
used for parity checks.

| Screenshot | What it shows |
| --- | --- |
| `home-classic.png`, `home-dark.png`, `home-glass.png`, `home-min.png`, `home-vibe.png`, `home-xmas.png` | Home in all six themes |
| `explore-classic.png`, `explore-dark.png` | Explore with event rows |
| `event-detail-classic.png`, `event-detail-xmas.png` | Event detail with hero and action bar |
| `login-classic.png`, `login-dark.png` | Log in |
| `register-classic.png` | Register |
| `settings-classic.png` | Settings signed out |

## 3. Brand

- Mark: pin-shaped balloon with a cut-out figure, `public/brand/mark.png` (33 x 40 in the
  header). App icon should be derived from the same mark on the brand purple, not redrawn.
- Wordmark: `public/brand/wordmark.png` (light themes), `wordmark-white.png` (dark and xmas).
  The header swaps at 26 px height. Dark and Christmas hide the light wordmark.
- Tagline: "find the party you love", 10 px, `--mute`, under the wordmark.
- Christmas adds `public/brand/santa-hat.png` on the logo and on every carousel card.
- Purple identity: `#6a47f5` primary, `#8466ff` secondary. Category colours are separate and
  must not be replaced by the brand purple.
- Terminology that must not drift: Oblee, organiser, event, owambe, Saved, Explore, Settings,
  "Post an event", "Tonight", "Table Reservations", "RSVP", "find the party you love".
- Icons: 24 x 24 viewBox, `stroke-width: 2`, round caps and joins, no fills except when
  explicitly filled (heart when saved, star when active). The same path strings can be reused
  verbatim with `react-native-svg`.

## 4. Layout model

The website draws a 400 px wide phone frame on desktop and goes full-bleed below 520 px.

| Token | Web value | Native translation |
| --- | --- | --- |
| Frame | `width: 400px`, `height: min(860px, 100dvh - 40px)`, radius 40, 8 px ring in `--ink`, `0 30px 80px` shadow | Drop the frame. The device is the frame. Keep the 40 px radius only in the tablet/desktop web view, never on phones. |
| Horizontal gutter | 18 px (`.pad`, `.fx`, `.msh`) | 18 px |
| Top padding | 14 px header + 16 px body | `SafeAreaInsets.top` + 14/16 |
| Bottom bar | `padding: 10px 16px calc(12px + safe-area-inset-bottom)` | `10px 16px (12 + insets.bottom)` |
| Scroll container | `.body` scrolls, header and bar are fixed | Screen content scrolls, header and custom tab bar are outside the scroll view |
| Section header | margin `22px 0 12px` | 22 / 12 |

## 5. Colour

### 5.1 Semantic tokens (Classic)

| Token | Value | Used for |
| --- | --- | --- |
| `--pri` | `#6a47f5` | Primary actions, active tab, links, focus |
| `--pri2` | `#8466ff` | Gradient end on buttons and the FAB |
| `--bg` | `#ffffff` | Screen, cards, header, bar |
| `--bg2` | `#f5f3ff` | Chips, segmented control, notes, date chip |
| `--ink` | `#16132e` | Primary text, toast background |
| `--mute` | `#6f6d88` | Secondary text, placeholders, inactive tabs |
| `--line` | `#e8e5f6` | Borders and dividers |
| `--sh` | `rgba(70, 45, 160, 0.25)` | Frame shadow |

### 5.2 The six themes

Each theme overrides the base tokens it needs plus a small number of component rules; Classic
is the base and overrides none. No theme introduces a new component.

| Theme | `--pri` | `--pri2` | `--bg` | `--bg2` | `--ink` | `--mute` | `--line` | Extra rules |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Classic (`""`) | `#6a47f5` | `#8466ff` | `#fff` | `#f5f3ff` | `#16132e` | `#6f6d88` | `#e8e5f6` | None |
| Dark mode (`dark`) | `#6a47f5` | `#8466ff` | `#17142b` | `#221d3e` | `#f2f0ff` | `#aaa7c9` | `#352f5c` | Body `#0d0a1c`; frame ring `#2a2550`; `color-scheme: dark`; white wordmark |
| Glassmorphism (`glass`) | `#6a47f5` | `#8466ff` | `rgba(255,255,255,.5)` | `rgba(255,255,255,.45)` | `#1b1240` | `#4f4a78` | `rgba(255,255,255,.8)` | Body gradient `135deg` and frame gradient `160deg` over `#c9bbff, #ffc2e4 50-55%, #b9e7ff`; three radial colour blobs; 16 px blur + saturate 1.5 on surfaces; sheet `rgba(255,255,255,.85)` with 20 px blur |
| Minimalist (`min`) | `#111` | `#333` | `#fff` | `#f4f4f4` | `#111` | `#777` | `#e6e6e6` | Cards, covers, inputs, search bar and option rows radius 8; covers, previews, banners and hero `grayscale(.9)`; buttons solid black, no shadow; category dots black |
| Vibrant 3D (`vibe`) | `#7b2ff7` | `#ff2e93` | `#fffaf0` | `#ffe8b8` | `#1a0f3d` | `#5c4f82` | `#1a0f3d` | Body `#fff3d6`; 2 px ink borders on cards, chips, inputs, sheets; 3-4 px offset shadows; buttons gradient with 5 px shadow, press translates 4 px; tab bar top border 2 px |
| Christmas (`xmas`) | `#e63946` | `#b0172a` | `#0f2a24` | `#17382f` | `#fdf6ee` | `#b9cfc6` | `#2b5648` | Body `#07191a`; frame ring `#1d4a3b`; white wordmark; snow overlay; Santa hats on the logo and every carousel card; `color-scheme: dark` |

Implementation rule: a theme is data, not a branch in each component. Components read tokens;
only the handful of documented component-level overrides (radius in Minimalist, borders and
offset shadows in Vibrant, blur in Glass, decorations in Christmas) may be conditional.

### 5.3 Fixed colours outside the theme tokens

| Group | Values |
| --- | --- |
| Categories (12) | Party `#6a47f5`, Music `#8b5cf6`, Concert `#8b5cf6`, Festival `#ec4899`, Food `#f97316`, Network `#0ea5a4`, Fashion show `#d946ef`, Webinar `#3b82f6`, Carnival `#f59e0b`, Owambe `#ef4444`, Trade show `#0891b2`, Church `#059669` |
| Quick filters (7) | All `#6a47f5`, Today `#ff4d8d`, Weekend `#ff8a3d`, Music `#12b5a6`, Festival `#8b5cf6`, Food `#ff5a7a`, Network `#3b82f6` |
| Cover palettes (5) | `#6a47f5→#ff4fa3`, `#ff8a3d→#7a3df0`, `#16b6ff→#8a3dff`, `#ff4fa3→#ffb347`, `#2ad4a0→#5b3df0` |
| Alerts | error `#d93a4a`, success `#12805c`, warning `#b26a00`, info `#2f6fed` |
| Password strength | weak `#d93a4a`, fair `#f59e0b`, strong `--pri` |
| Avatar | gradient `135deg #22d3ee, #ff4fa3` |

Cover cards use a radial highlight plus a linear gradient: `radial-gradient(circle at 78% 14%,
rgba(255,255,255,.55), transparent 36%), linear-gradient(160deg, colorFrom, colorTo)`.

## 6. Typography

Family: **Plus Jakarta Sans**, weights 400, 500, 600, 700, 800, loaded by `next/font` on web.
Fallback stack: system-ui, -apple-system, Segoe UI, sans-serif. Native should bundle the same
five weights with `expo-font`; do not substitute the platform font.

| Role | Size | Weight | Line height | Letter spacing | Example |
| --- | --- | --- | --- | --- | --- |
| Body | 14 | 400 | 1.45 | 0 | Default text |
| Page title | 18 | 800 | default | -0.01em | "Discover events around you" |
| Section title | 18 | 800 | default | 0 | "Upcoming Events", "Notifications" |
| Hero title | 26 | 800 | 1.1 | -0.02em | Event name on detail |
| Sheet title | 18 | 800 | default | 0 | Modal headings |
| Carousel caption | 19 | 800 | default | -0.02em | Featured event name |
| Card title | 15 | 700 | default | 0 | Event row title |
| Button | 15 | 700 | default | 0 | "Log in", "Book Table" |
| Input | 16 | 400 | default | 0 | Text fields (16 px prevents iOS zoom) |
| Label | 12.5 | 600 | default | 0 | "Email", "Password" |
| Secondary | 12.5 | 400 | default | 0 | `.sub`, `.czi p` |
| Note | 12 | 400 | default | 0 | Preview-mode note |
| Meta | 13.5 | 400 | default | 0 | Detail rows |
| Card meta | 11 | 400 | default | 0 | Venue and time inside a cover |
| Tag | 10 | 700 | default | 0 | Category pill |
| Price badge | 10 | 800 | default | 0.02em when free | "FREE", "₦15,000" |
| Date tile | 9 / 20 | 600 / 800 | 1.15 | 0.04em (month/weekday) | "MON 7 DEC" |
| Nav label | 10.5 | 500 (700 active) | 1.15 | 0 | Home, Explore, Saved, Settings |
| Carousel day | 42 | 800 | 0.9 | -0.04em | "7" |
| Carousel month | 11 | 700 | default | 0.06em | "DEC" |

## 7. Spacing, radii, elevation

Spacing steps in use: 2, 3, 4, 6, 8, 10, 12, 14, 16, 18, 22, 24, 28.

| Radius | Value | Used for |
| --- | --- | --- |
| 6 | 6 | Cover tags |
| 8 | 8 | Category pill, price badge; all cards in Minimalist |
| 10 | 10 | Bookmark button |
| 11 | 11 | Segmented control thumb |
| 12 | 12 | Date chip, theme swatch, search button |
| 14 | 14 | Date tile, inputs, notes, alerts, toast, radio cards |
| 15 | 15 | Primary button |
| 16 | 16 | Search bar, option rows, empty state |
| 18 | 18 | Event cover, cards |
| 22 | 22 | Carousel card |
| 26 | 26 | Detail sheet top, modal sheet top |
| 40 | 40 | Desktop frame only |
| 99 | 99 | Chips, dots, pill |

Elevation:

| Element | Classic | Minimalist | Vibrant 3D |
| --- | --- | --- | --- |
| Button | `0 6px 16px rgba(106,71,245,.3)` | none | `0 5px 0 #1a0f3d` |
| Card | none | none | `3px 4px 0 #1a0f3d` + 2 px border |
| FAB | `0 8px 22px rgba(106,71,245,.5)` | none | `0 5px 0 #1a0f3d` + 3 px border |
| Carousel card | `0 18px 34px rgba(30,15,80,.35)` | same | same |
| Sheet | none | none | 2 px border |
| Header | 1 px bottom border | 1 px bottom border | 2 px bottom border |

## 8. Motion

| Interaction | Web | Native |
| --- | --- | --- |
| Carousel slide | `transform .55s cubic-bezier(.2,.8,.2,1)`, `opacity/filter .4s` | Reanimated timing, 550 ms, same easing `Easing.bezier(.2,.8,.2,1)` |
| Carousel caption | `fi .4s` fade and 6 px rise | 400 ms fade + translateY 6 → 0 |
| Carousel autoplay | 5 s, paused when the document is hidden, off with reduced motion | 5 s, paused when the app is backgrounded, off with reduced motion |
| Modal sheet | `up .25s ease-out` | 250 ms translateY 30 → 0 with fade |
| Splash | `clip-path` circle collapse `.75s cubic-bezier(.7,0,.3,1)` | Reanimated circle mask, 750 ms; native launch screen shows the mark before JS is ready |
| Toast | `translateY(-160%)` → 0, `.3s` | 300 ms slide from top |
| Vibrant press | `translateY(4px)` + shadow shrink `.1s` | 100 ms press feedback |
| Reduced motion | all of the above disabled | `AccessibilityInfo.isReduceMotionEnabled`, disable snow, autoplay, slide (jump) |

## 9. Component inventory and native mapping

| Component | Web source | Spec summary | React Native implementation |
| --- | --- | --- | --- |
| App frame | `.app`, `.page`, `.body`, `.pad` | 400 px frame on desktop, full-bleed on phones; fixed header/bar, scrolling body | `Screen` (SafeAreaView + ScrollView) and `ScreenHeader` / `BottomBar`; no frame |
| Header | `SiteHeader`, `.fx`, `.hdr` | Logo mark 33 x 40, wordmark 26 px high, tagline 10 px; bell (signed in) and 40 px avatar; 1 px bottom border | `Header` with `Image` (mark + wordmark variant), `NotificationBell`, `Avatar` |
| Bottom bar | `BottomNav`, `.bar.nav` | 4 tabs + centre FAB; 62 px items, 48 px tap height, 10.5 px labels; FAB 54 px, 4 px `--bg` border, raised 16 px | Custom `TabBar` passed to React Navigation; `Fab` with `LinearGradient` |
| Search | `.sb` | 48 px pill, radius 16, 1 px border, search icon, 13 px placeholder, clear button | `TextInput`; `returnKeyType="search"`; same 320 ms debounce |
| Date chip | `.dbtn` | 36 px, radius 12, `--bg2`, calendar icon, 12.5/700; active state `--pri` with white text | `Pressable` opening the platform date picker (section 11) |
| Quick filters | `.cats` | 7 circles 48 px, 2 px active ring, 10.5 px label, horizontally scrollable | `QuickFilters` in a horizontal `ScrollView` |
| Featured carousel | `FeaturedCarousel`, `.cz*` | 166 x 226 cards, radius 22, 3D offsets, arrows 40 px, caption, dots (6 px, active 20 px pill) | `FeaturedCarousel` with Reanimated transforms; `expo-image` for covers |
| Event row | `EventCard`, `.ev`, `.db`, `.pc` | Date tile 50 px + cover 108 px high, radius 18; tag, price badge, bookmark, title, meta, organiser and tags | `EventRow` (two-column `View`) + `CoverCard` |
| Bookmark | `SaveButton`, `.bm` | 30 px, radius 10, white 92%, 4 px z-index above the link | `SaveButton` with `Pressable`, optimistic state |
| Chips | `.chip`, `.chips` | Pill, `--bg2`, 12/600, `--pri` | `Chip` |
| Section header | `.sec` | 18/800 left, 13/600 `--pri` action right | `SectionHeader` |
| Buttons | `.btn` | 52 px, radius 15, gradient, 15/700; outline and warning variants; disabled 45% | `Button` with `LinearGradient` |
| Inputs | `.in`, `.fl`, `.note` | 50 px, radius 14, 1 px border, 16 px text; label 12.5/600 | `Field` + `Input` |
| Segmented control | `.seg` | Two cells, `--bg2`, radius 14, active `--pri` | `Segmented` |
| Radio cards | `.rad`, `.two` | 48 px, radius 14, active `--pri` border and `--bg2` | `ChoiceRow` |
| Theme option | `.opt` | 42 px swatch radius 12, name 14, description 12, 1.5 px border, active `--pri` | `ThemeOption` |
| Card | `.card` | Radius 18, 14 px padding, 1 px border, 12 px top margin | `Card` |
| Accordion | `.card.acc`, `.acc-head` | 62 px minimum header, 38 px tinted icon, 14/700 label, 12 px description, chevron rotates 90° when open | `Accordion` |
| Bottom sheet | `Modal`, `.ovl`, `.msh` | Scrim `rgba(10,5,35,.5)`, sheet radius 26 top, 20/18 padding + safe bottom, max 88% | `BottomSheet` (`@gorhom/bottom-sheet` or custom Reanimated) |
| Alert | `Alert`, `.alert` | 14 px radius, tone border 32%, tone background 8%, icon, title 13/700, close 34 px | `Alert` |
| Toast | `.toast` | Ink background, bg text, radius 14, 13 px, slides from top 16 | `Toast` provider |
| Empty state | `.emp` | Dashed `--line` border, radius 16, 24 px padding, centred | `EmptyState` |
| Pager | `Pager`, `.pgr`, `.pgb` | Centred 12 px count line, 38 px page buttons with radius 12 | `Pager` |
| Splash | `Splash`, `.spl` | Grid background, logo pin, circular clip collapse, once per session | `Splash` + native launch screen |
| Christmas extras | `.snow`, `.hat` | 40 snowflakes, hats on logo and carousel cards | `Snow`, `SantaHat`, enabled only in `xmas`. The prototype's `.jetw` jet row has CSS but is not rendered by the app, so it is not ported. |
| Map | `MapEmbed` | Google Maps iframe inside a card | Static map preview + "Get directions in Google Maps" handoff (section 11) |

## 10. Screens and parity matrix

| Screen | Route | Verdict | Notes |
| --- | --- | --- | --- |
| Home | `/` | Visually identical | Header, title, search, date chip, quick filters, carousel, "Upcoming Events" list, pager. Pull-to-refresh becomes native `RefreshControl`. |
| Explore | `/explore` | Visually identical | Same search, date and quick filters without the title and carousel. |
| Event detail | `/events/[id]` | Visually identical | 290 px hero, 26 px top-radius sheet overlapping by 24 px, meta rows, security and identity cards, chips, table reservations, RSVP, map card, sticky action bar. Directions and share use native handoffs. |
| Saved | `/saved` | Visually identical | Signed out redirects to `/login?next=/saved`, exactly like the web. |
| Settings | `/settings` | Visually identical | Reachable signed out: Appearance disclosure, Notifications with a sign-in card, Privacy and safety, Terms of service. Log out appears only when signed in. |
| Profile | `/profile` | Visually identical | Signed out redirects to `/login?next=/profile`; the signed-in screen keeps the same header, stats and organiser sections. |
| Notifications | `/notifications` | Visually identical | Signed out redirects to `/login?next=/notifications`. Permission prompt replaces the web push prompt. |
| Log in / Register / Forgot / Reset | `/login`, `/register`, `/forgot-password`, `/reset-password` | Visually identical, native keyboard handling | Same fields, labels, password checklist, preview-mode notice. Date of birth uses the native picker. |
| Verify email / Verify age | `/verify-email`, `/verify-age` | Visually identical | One-field age screen keeps `set_my_date_of_birth` semantics. |
| Event wizard | `/events/new`, `/events/[id]/edit` | Visually identical, native pickers | Steps, progress bar, previews and copy unchanged. Date, time, cover image and venue selection use native controls. |
| Legal | `/privacy`, `/terms` | Adapted | Same copy, rendered natively instead of a webview. Needs approval. |
| Admin | `/admin/**` | Out of scope for v1 | Not proposed for the first release; needs approval. |

## 11. Approved native adaptations

These are the only places where native controls may differ visually. Each keeps the website's
layout, labels and colours around it.

1. **Safe areas and status bar.** Content starts below the notch and ends above the home
   indicator. Status bar content is dark on Classic, Glass and Minimalist, light on Dark and
   Christmas. The website already uses `env(safe-area-inset-*)`.
2. **Bottom navigation.** Keep the website's four tabs plus the centre FAB as a custom tab bar.
   Do not switch to the platform tab bar, which would change heights, labels and the FAB.
   Keep the Android back gesture and iOS swipe-back.
3. **Date and time selection.** The website uses `<input type="date">` styled as a chip. Native
   opens the platform picker from the same chip; the chip keeps its exact appearance and the
   chosen date is shown the same way.
4. **Image picking.** Event covers use the platform photo picker or camera, then upload to the
   same private bucket. The 180 px preview card is unchanged.
5. **Share.** The share icon opens the system share sheet with the same event URL.
6. **Directions and maps.** "Get Directions" and "Get directions in Google Maps" open the
   installed maps app. The map card shows a static preview instead of the iframe.
7. **Pull to refresh.** Native `RefreshControl` in `--pri`, same behaviour as the web gesture.
8. **Keyboard.** `KeyboardAvoidingView` and scroll-to-focused-field. Inputs stay 16 px so iOS
   does not zoom.
9. **Haptics.** Light impact when saving an event, success notification when a form submits.
   No haptics on navigation.
10. **Push notifications.** `expo-notifications` replaces web push. This needs backend work
    (device token table and a sender) and is **not** part of visual parity; it needs approval.
11. **Permissions.** Notification permission is requested in context, with the same copy as the
    website's notification settings.
12. **Dynamic type.** Support it, but cap scaling at 1.2x inside cards, the carousel and the tab
    bar to protect the fixed geometry. Needs approval.
13. **Accessibility.** Mirror the web labels: "Main", "Featured events", "Previous event",
    "Next event", "Post an event", "Save <event>", "Search by date".
14. **Launch screen and app icon.** Mark on brand purple. The in-app splash keeps the grid and
    the circular collapse once per session, like the web.
15. **Reduced motion.** Disable snow, autoplay and slide animations; keep instant state changes.

## 12. Proposed React Native architecture

Recommendation: Expo (managed) with TypeScript and `expo-router`, in the same repository under
`apps/mobile`, so tokens and copy stay next to the web source.

### 12.1 Theme layer

```
apps/mobile/src/theme/
  tokens.ts        # spacing, radii, type scale, fixed palettes
  themes.ts        # the six themes as data, copied 1:1 from globals.css
  ThemeProvider.tsx
  useTheme.ts
```

- `ThemeProvider` stores the selected theme with the same semantics as the web (`oblee-prefs`
  with `{ mode }`, empty string for Classic), so the selected appearance persists across launches
  and reads the same way as the website.
- Components consume `useTheme()`; no component hard-codes a hex value except the fixed
  palettes in `tokens.ts`.
- A unit test asserts that `themes.ts` matches `src/lib/constants.ts` (names, order, swatches)
  and the token values in `globals.css`, so the two cannot drift.

### 12.2 Primitives

`AppText`, `Card`, `Button`, `Chip`, `Field`, `Input`, `Segmented`, `ChoiceRow`, `Sheet`,
`Alert`, `Toast`, `Screen`, `Header`, `TabBar`, `Fab`, `EmptyState`, `Pager`, `Accordion`.

### 12.3 Feature components

`FeaturedCarousel`, `EventRow`, `CoverCard`, `SaveButton`, `SearchField`, `DateChip`,
`QuickFilters`, `ThemeOption`, `Snow`, `SantaHat`, `Splash`, `MapPreview`,
`NotificationBell`, `NotificationList`, `EventWizard` steps.

### 12.4 Libraries

| Need | Choice | Why |
| --- | --- | --- |
| Gradients | `expo-linear-gradient` | Buttons, covers, avatars, FAB |
| Blur (Glass) | `expo-blur` | 16 px blur, 20 px on the sheet |
| Icons | `react-native-svg` | Reuse the exact path strings from `Icon.tsx` |
| Fonts | `expo-font` | Plus Jakarta Sans 400-800 |
| Images | `expo-image` | Signed URLs, caching, placeholders |
| Animation | `react-native-reanimated` | Carousel, sheet, splash, snow |
| Data | `@supabase/supabase-js` | Same RLS and RPCs; no service keys in the app |
| Storage | `@react-native-async-storage/async-storage` | Theme preference |
| Notifications | `expo-notifications` | Native push (needs backend work) |

### 12.5 Data and rules

The app talks to Supabase exactly like the website: `getViewer()` equivalent for identity,
`can_view_event()` for private events, `enforce_verified_organiser()` for publishing, private
cover images through signed URLs. No rule is re-implemented client-side.

## 13. Parity acceptance checklist

- Side-by-side screenshots at 390 x 844 for Home in all six themes, plus Explore, Event detail,
  Saved, Settings, Profile, Notifications, Log in, Register, Verify age and the wizard.
- Every colour in the app comes from `themes.ts` or `tokens.ts`; a lint rule forbids raw hex
  values in components.
- Copy matches the website string for string, including empty states and error messages.
- Icons use the same path data; no platform icon substitutions.
- Theme names, order, descriptions and swatches match `THEMES`.
- Carousel geometry, event card geometry, tab bar and FAB match the measurements in section 9.
- Reduced motion, large text and screen reader checks pass without layout breakage.
- No new themes, no new colours, no new screens.

## 14. Decisions needed before implementation

1. **Hero title overlap.** At 390 x 844 the sheet's top edge covers the bottom 8 px of the event
   title (`hero` height 290, `padding` 16, sheet `margin-top: -24`), so descenders are clipped in
   `event-detail-classic.png`. The prototype has the same geometry. Should native reproduce it
   exactly, or nudge the title up by 8 px?
2. **Admin screens.** Out of scope for v1 as proposed. Confirm.
3. **Legal pages.** Native text (proposed) or an in-app webview?
4. **Push.** Native push needs a device token table and dispatch changes. Approve the backend
   work or ship v1 without push?
5. **Dynamic type cap.** 1.2x inside fixed-geometry components, or full scaling with reflow?
6. **Tablet.** Keep the 400 px centred frame on tablets, or use a wider layout? The website
   keeps the frame; native tablets would look unusual with it.
7. **Christmas availability.** The website offers Christmas all year. Keep that, or limit it to
   December in the app?
