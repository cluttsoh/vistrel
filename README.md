# Vistrel Cloud

Multi-tenant web app for churches (and later schools and businesses) to manage,
schedule and monitor content on NovaStar T/TU-series LED poster players through
the VNNOX / NovaCloud Open Platform API. Live at **vistrel.cloud** (Netlify site `vistrelcloud`, https://vistrelcloud.netlify.app).

Product spec: v1 spec doc and clickable mockups (linked from the project).
Brand: Vistrel Cloud lockups from the brand pack (`public/brand/`), Montserrat + Inter,
Midnight `#0A0F1A`, Cloud blue `#3B6BFF`.

## Stack and why

| Layer | Choice | Why |
| --- | --- | --- |
| Web app | Next.js 16 (App Router, TypeScript, Tailwind 4) | Server Components and Server Actions keep secrets (Supabase secret key, VNNOX AppSecret) on the server; one codebase serves the mobile-first church portal and the staff admin. |
| Hosting | Netlify | Native Next.js support, preview deploys per PR, and Scheduled Functions for the publish worker. |
| Database, auth, files | Supabase (Postgres 17) | Row-level security enforces tenant isolation in the database itself; built-in email/magic-link/Google sign-in; private storage with signed URLs for media players download. |
| Player platform | `src/lib/vnnox` adapter | All VNNOX code sits behind one `PlayerPlatform` interface, so a LAN SDK or another vendor can replace it (spec risk table). |

## How tenants stay separated

- `organizations` is the tenant root (`kind` = church, school, business, other; UI wording follows `kind`, nothing hard-codes "church").
- Every tenant row carries `org_id`; composite foreign keys stop a row pointing at another tenant's panel or media.
- RLS policies call helpers in the non-exposed `private` schema (`is_member`, `has_org_role`, `can_read_org`). Suspended tenants are locked out.
- Roles: `owner`, `admin`, `editor`, `contributor` per organization; staff roles `platform_owner`, `support`, `installer`, `read_only` in `platform_staff`.
- Staff can read any tenant ("view as", read-only). Changing a tenant's data needs an **assist** support session with a reason; it lasts 2 hours and every change is tagged with it in `audit_log`, which the tenant owner can see.
- VNNOX player IDs (`panel_vnnox`), workgroups (`organization_vnnox`), the call log and raw publish payloads are never granted to client roles. Only server code with the service role reads them.
- Media lives in the private `media` bucket under `<org_id>/...`; storage policies use the same helpers.

`supabase/tests/rls_isolation.sql` proves it: cross-tenant reads and writes, role limits,
suspension, invitations, support sessions and the queue. It passed locally and on the live project (in a rolled-back transaction).

## Project layout

```
src/app/login, auth/*        sign-in (password, magic link, Google), callbacks, sign-out
src/app/o                    organization picker (accepts pending invitations)
src/app/o/[slug]/*           tenant portal: Now playing, Screens (+ simulator), Create, Library, Playlists, Plan ahead, Brand kit, Settings
src/app/admin/*              staff admin: fleet, organizations (people, campuses, details, demo church), view-as/assist,
                             panel registry + panel page (NovaStar registration), staff accounts, audit log
src/app/account              name and password for any signed-in user
src/lib/admin/*              accounts/invites/sign-in links, NovaStar registry state for staff pages
src/lib/publish/registry.ts  sends queued iot-add registrations, links player IDs by serial number
src/app/api/vnnox/callback   VNNOX screenshot/status callbacks (stub)
src/lib/supabase/*           browser, server, proxy and service-role clients
src/lib/vnnox/*              PlayerPlatform interface, mock, live transport, signing, rate limiter
src/lib/schedule/resolve.ts  what plays when: one engine for the simulator, Plan ahead and the worker
src/lib/content/data.ts      server loaders (screens, playlists, schedules) + queue a screen update
src/components/panel-simulator.tsx   in-browser stand-in for an LED poster
src/lib/design/*             graphics editor: document model, canvas renderer, templates, brand kit loaders
src/lib/publish/program.ts   builds a screen's program (default + next 14 days of windows)
src/lib/publish/enqueue.ts   queues one program job per screen after a change
src/lib/publish/worker.ts    drains publish_jobs through the player platform
netlify/functions/publish-worker.mts   runs the worker every minute
netlify/functions/refresh-programs.mts re-sends every screen's two-week plan nightly
supabase/migrations          schema, RLS, functions, storage (versions match the live project)
supabase/tests               RLS tests + stubs for running them on plain Postgres
```

## Local development

```bash
npm install
cp .env.example .env.local      # fill in SUPABASE_SECRET_KEY
npm run dev                     # http://localhost:3000
npm test                        # unit tests (VNNOX signing, rate limiter, worker)
npm run typecheck && npm run lint
TEST_DATABASE_URL=postgres://... npm run db:test   # migrations + RLS tests on a scratch DB
```

## Netlify setup (one time)

1. Add new site from Git, pick `cluttsoh/vistrel`, branch `main`. Netlify reads `netlify.toml`.
2. Environment variables: everything in `.env.example`, with `NEXT_PUBLIC_SITE_URL` set to the live address (`https://vistrelcloud.netlify.app` until the domain is attached, then `https://vistrel.cloud`) and the real `SUPABASE_SECRET_KEY` (mark it secret).
3. Domain management: add `vistrel.cloud` and follow Netlify's DNS instructions.

## Supabase dashboard settings (one time)

- Authentication > Sign In / Providers: turn **off** "Allow new users to sign up" (invite only). Enable Google if wanted.
- Authentication > URL Configuration: Site URL `https://vistrel.cloud`; redirect URLs `https://vistrel.cloud/**`, `https://vistrelcloud.netlify.app/**`, `https://*--vistrelcloud.netlify.app/**` (deploy previews), `http://localhost:3000/**`.
- Authentication > Emails: point the Invite and Magic Link templates at
  `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=invite&next=/o` (use `type=magiclink` for magic links) so links work on any device.
- First staff account only: invite yourself from Authentication > Users, sign in once, then in the SQL Editor run
  `insert into public.platform_staff (user_id, role) select id, 'platform_owner' from auth.users where email = 'you@example.com';`
  Every later staff member is added from **Admin > Staff**.
- Email: Supabase's built-in mailer only sends a few emails an hour and only to the project's own team.
  Before real customers, set up custom SMTP (Authentication > Emails > SMTP settings). Until then staff
  use "Sign-in link" next to a person in the admin and send it themselves; people can set a password at `/account`.

## VNNOX status

The live adapter (`VNNOX_MODE=live`) signs requests (AppKey, Nonce, CurTime, SHA-256
CheckSum), rate-limits to stay under 15/s and 1,500/h, times out, maps errors and logs every
call. Every method is mapped to the official OpenAPI pages at developer-en.vnnox.com
(checked 2026-12-16). Bodies live in `src/lib/vnnox/mapping.ts`.

| Method | Endpoint | Access |
| --- | --- | --- |
| listPlayers | `GET /v2/player/list` | basic |
| getPlayerStatus | `POST /v2/player/current/online-status` | basic |
| registerPlayers | `POST /v2/player/iot-add` (primary account; ID arrives when the player first connects) | advanced |
| publishProgram | `POST /v2/player/program/normal` (one full-screen page per slide; page schedules) | advanced |
| startEmergency / cancelEmergency | `POST /v2/player/emergency-program/page` / `.../cancel` | advanced |
| setBrightness | `POST /v2/player/real-time-control/brightness` | advanced |
| setScreenPower | `POST /v2/player/real-time-control/screen-status` (black screen; the power endpoint needs a relay) | advanced |
| restart | `POST /v2/player/real-time-control/reboot` | advanced |
| requestScreenshot | `POST /v2/player/real-time-control/screen-capture` (result POSTed to noticeUrl) | advanced |

"Advanced" calls answer 403 `INSUFFICIENT_PERMISSIONS` on an account without enterprise
authentication; the adapter raises `VnnoxPermissionError` (not retried). Our account was approved
on 2026-12-17 and advanced calls now pass the permission check (re-tested). VNNOX checks that a
player is ours before it validates a body, so request bodies get their first real check once a
panel is on the account. VNNOX has no playlist priorities, so the base playlist's
pages get schedules for every gap the scheduled programs leave, then all day after the
planned horizon. Fades are sent as cuts: the fade effect's name is not in the public docs.

Panel registration: registering a NovaStar serial in the admin queues it (`panel_vnnox.registration`).
The worker sends queued serials with `iot-add`; while enterprise auth is pending VNNOX answers 403 and the
panel shows "Waiting for NovaStar approval" (one button re-sends them all). In live mode the worker
looks unbound serials up in `GET /v2/player/list` every 15 minutes and links the player ID. Mock mode
marks registrations "simulated" and never writes fake player IDs. `panels.vendor` is `novastar` or
`huidu` (reserved; Huidu panels sit in the registry but nothing is sent).

Check credentials without changing anything: `VNNOX_APP_KEY=... VNNOX_APP_SECRET=... npm run vnnox:check`.

Demo screens: `panel_vnnox.simulated` (Admin > panel > "Make it a demo screen") keeps a panel on
the in-memory stand-in even when `VNNOX_MODE=live`. In live mode `createPlayerPlatform` returns a
`RoutedPlayerPlatform`: player IDs starting `mock-` go to the mock, the rest to VNNOX. Demo screens
are never registered with NovaStar. Demo Church's screens are marked by the demo_screens migration.

Going live: run the demo_screens migration, get one real panel on the account (its player ID shows
in `npm run vnnox:check`), link it in the panel registry, then set `VNNOX_MODE=live` in Netlify and
redeploy. In live mode, jobs for real screens with no player ID fail on purpose.

## How content reaches a screen

1. Uploads go straight from the browser to the private `media` bucket under `<org_id>/`.
   Pictures are resized in the browser to the screen's exact pixels (fill, or fit over a
   blurred backdrop); the MD5 NovaStar needs is computed there too.
2. Playlists are saved in one transaction by `save_playlist()` (one audit entry per save).
3. Schedules: weekly blocks, date ranges (optionally on certain weekdays and hours) and one
   default playlist per screen. "Takes over" plans get priority 10. Ties go to one-time plans,
   then plans aimed at the screen (not its group), then the newest.
4. Every change queues a `program` job per screen. The worker builds the program at send time:
   the default playlist as the base, plus each scheduled playlist with concrete, non-overlapping
   windows for the next 14 days (Vistrel resolves priorities, so the player never has to). That
   maps onto VNNOX `POST /v2/player/program/normal` once the endpoint body is confirmed.
5. In `VNNOX_MODE=mock`, screens without a VNNOX player id use a mock player, so jobs succeed.

## Designs, templates and the brand kit

- A design is a JSON document (`src/lib/design/types.ts`) in real screen pixels. One renderer
  (`render.ts`, plain Canvas 2D so Safari matches Chrome) draws the editor, the gallery cards and
  the final image, so a preview can't differ from the panel.
- Templates (`templates.ts`) are written on a 1080×1920 poster and laid out again for each
  screen: type scales with the width, spacing follows the height, and side-by-side groups get a
  wide arrangement. Colours, fonts, logo and the service-times line come from `brand_kits`.
- Saving renders in the browser, uploads one JPEG per screen to `<org_id>/`, then `saveDesign`
  records them as ordinary `media` rows (`media.design_id`, `design_part`). Playlists and the
  publish worker use them unchanged. Saving again replaces the images in place and queues the
  screens that show them. Deleting a design keeps its images in the library.
- Fonts are self-hosted from `@fontsource` packages; QR codes use `qrcode-generator`.

## Canva import

- Library > Import from Canva (`/o/<slug>/library/canva`). Each person connects their own Canva
  account (Canva Connect API, OAuth with PKCE: `/api/canva/connect` then `/api/canva/callback`).
  Scopes: `design:meta:read`, `design:content:read`, `profile:read`. Nothing is written to Canva.
- Tokens live in `canva_connections` (service role only), encrypted with a key derived from
  `CANVA_CLIENT_SECRET` (`src/lib/canva/seal.ts`). Canva refresh tokens are single-use, so each
  refresh saves the new pair at once. Disconnect deletes the row and revokes the token at Canva.
- Import runs in three short server calls the browser drives (no long request): start the export,
  poll until Canva is done (the server copies files into `<org_id>/canva-tmp/` for pictures, or
  straight to `<org_id>/` for MP4s), then the browser sizes each picture with the same code as
  uploads (`src/lib/content/fit.ts`) and `finishCanvaImport` records ordinary `media` rows. So the
  approval and campus rules are exactly the uploader's. The steps carry an HMAC-signed ticket so
  the browser can't change the design, page or graphic.
- `media.canva_design_id/canva_page/canva_fit/canva_synced_at` remember the source. "Update from
  Canva" on a library card re-exports that page at the same size and swaps the file in place;
  screens that show it are queued, and a contributor's update goes back to waiting for approval.
- Until `CANVA_CLIENT_ID` and `CANVA_CLIENT_SECRET` are set, the page explains that Canva import is
  coming and points people to Upload. The Canva redirect URL must be
  `<NEXT_PUBLIC_SITE_URL>/api/canva/callback` (or set `CANVA_REDIRECT_URL`). Before Canva approves
  the integration, only the developer account that created it can connect.

## Screens side by side (groups)

- `panel_groups` + `panel_group_members` (ordered left to right; a screen hangs in one group).
  Owners and admins manage them on the Screens page, with a live side-by-side preview.
- `wiring = 'separate'`: every screen has its own player and program. Where a playlist holds a
  design made for a group of the same size, each screen plays its own slice
  (`src/lib/schedule/walls.ts`, shared by the simulator and the worker). Adding several slices of
  one design in a row counts once, so the screens stay in step.
- `wiring = 'chained'`: the screens are daisy-chained over HDMI and the first screen's player
  drives the row as one wide canvas (set once in ViPlex Express). Only that player gets programs:
  each page carries one picture per screen side by side (`ProgramSlide.tiles`). Program jobs for
  the other screens are redirected to it, and plans are made for the group.

## Emergency messages

- `/o/<slug>/emergency`: four presets (severe weather, lockdown, lost child, evacuate) or your own
  words, every or chosen screens, 15 minutes to "until I end it" (players stop after 24 hours, the
  VNNOX cap). Editors and up can start and end one; a red bar shows on every page while it's on.
- The browser draws the alert at each screen size (`src/lib/emergency/presets.ts`, same renderer as
  designs; a chained wall gets one wide picture), uploads it under `<org_id>/emergency/`, then
  `start_emergency()` records it (one open alert per org; a new one replaces it) and the app queues
  priority-100 `emergency` jobs. `end_emergency()` queues cancels, and screens fall back to their plan.
- Live mode needs NovaStar enterprise auth (approved 2026-12-17). Demo screens get a simulated takeover.

## Next build steps

Team invitations from Settings; countdown/clock widgets and seasonal packs for the editor; text
alerts to staff when an emergency starts; then the VNNOX bench test to map each endpoint.
