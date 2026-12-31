## [1.4.1] - 2026-12-31

**Configurable Login Branding & CodeQL Zero-Alert Security Hardening**
- **Configurable Login Page Branding (`AUTH_TITLE`, `LOGIN_TITLE`, `AUTH_SUBTITLE`):** Allow operators to customize the login page heading, subtitle, browser `<title>`, WebAuthn Relying Party name, and TOTP issuer via environment variables in `docker-compose.yml` with safe defaults (`Ignis` and `Self-Hosted Startpage`), exposed cleanly through `GET /api/auth/session`.
- **Unbiased Recovery Code Generation (`utils/authSecurityStore.js`):** Replace modulo indexing with `crypto.randomInt` when generating single-use 2FA recovery codes to resolve CodeQL `js/biased-cryptographic-random` with 0 open security alerts.

---

## [1.4.0] - 2026-12-31

**Unified Mission Control Login, Passkeys (WebAuthn), Optional 2FA TOTP, Email Alias & Accessible Back-to-Top**
- **Username or Email Login (`controllers/auth/login.js`, `utils/authConfig.js`, `db/migrations/13_passkey_totp_email.js`):** Support optional `LOGIN_EMAIL` / `IGNIS_EMAIL` environment variables (and `*_FILE` Docker secrets) plus an editable login email alias stored in SQLite (`auth_profile`), matching configured username or case-insensitive email in constant time while preserving Argon2id anti-timing verification.
- **Optional WebAuthn Passkeys (`controllers/auth/passkey.js`, `controllers/auth/security.js`, `utils/webauthnOrigin.js`, `client/src/utility/webauthn.ts`):** Add discoverable WebAuthn passkey sign-in and credential management using `@simplewebauthn/server` v14 (including post-quantum ML-DSA readiness), auto-derived sanitized RP ID and origin (`IGNIS_WEBAUTHN_RP_ID` / `IGNIS_WEBAUTHN_ORIGIN` optional overrides), Conditional UI autofill (`autocomplete="username webauthn"`, `getClientCapabilities()`, `parseRequestOptionsFromJSON()`, `toJSON()`), `userVerification: "preferred"` with `requireUserVerification: false`, HTTP `404` on unknown credentials, and progressive WebAuthn Signal API synchronization (`signalUnknownCredential`, `signalAllAcceptedCredentials`, `signalCurrentUserDetails`).
- **Optional RFC 6238 2FA TOTP (`controllers/auth/mfa.js`, `utils/authSecurityStore.js`):** Add 100% opt-in 2FA TOTP with AES-256-GCM secrets encrypted at rest via HKDF-SHA256, staged activation (`totp_pending_secret_enc`), local inline SVG QR codes (zero external CDN), 8 single-use hashed recovery codes, atomic SQLite `totp_last_step` replay protection, short-lived `pending_mfa` cookies rejected across all protected and security routes, 5-attempt pending-session lockout, passkey second-factor fallback, preserved `1d / 7d / 14d / 30d` session durations, and current-password-verified disable.
- **Unified Mission Control Login Screen & Account Security UI (`LoginView.tsx`, `AccountSecurity.tsx`, `AuthForm.tsx`):** Restyle the login view with the dark/light glass canvas, 36px ambient grid, glowing emblem, status pills, `Username or Email` + `Password` + `Session duration` (`1d / 7d / 14d / 30d`, default `7d`) controls, inline 2FA step, and Passkey login button, paired with an Account Security management panel under **Settings -> About**.
- **Accessible Theme-Adaptive Back-to-Top Control (`client/src/components/UI/BackToTop/BackToTop.tsx`):** Add a `48x48` theme-matched floating back-to-top button using an `IntersectionObserver` sentinel, `prefers-reduced-motion` handling, and keyboard focus restoration on activation and scroll-hide.

---

## [1.3.2] - 2026-12-29

**Deep Security Hardening & Bug Fixes**
- **Cloud Metadata & Link-Local SSRF Guard (`utils/ssrfGuard.js`):** Block cloud metadata endpoints (`169.254.0.0/16`, `100.100.100.200`, `192.0.0.192`, `fe80::/10`, `fd00:ec2::254`, IPv4-mapped/NAT64/6to4/IPv4-compatible IPv6 encodings, obfuscated numeric/octal/hex IPv4 literals, trailing-dot metadata FQDNs) and DNS rebinding across app status probes (`utils/checkAppStatus.js`, `utils/appStatusMonitor.js`), Docker API fetches (`controllers/apps/docker/useDocker.js`), remote version/text fetches (`utils/fetchText.js`), iCal feeds (`utils/calendar.js`, replacing `redirect: 'follow'` with validated manual hops), and Pi-hole API calls (`utils/pihole.js`) while preserving loopback and LAN self-hosted services.
- **Concurrent Brute-Force Rate-Limit TOCTOU Fix (`utils/authRateLimit.js`):** Track per-bucket in-flight attempts synchronously before awaiting SQLite / Argon2id so parallel bursts cannot bypass `maxAttempts` prior to the first persisted failure.
- **Icon Upload Content & Magic-Byte Validation (`middleware/multer.js`):** Enforce strict MIME-to-extension pairing, verify magic bytes for PNG/JPEG/WebP/ICO uploads, reject active/scriptable SVG payloads (scripts, event handlers, `foreignObject`, `DOCTYPE`/`ENTITY`, dangerous URIs/CSS, entity-encoded bypasses), and immediately delete rejected uploads via `cleanupUploadedFile`.
- **Backup Import & Restore Hardening (`utils/backup/validate.js`, `utils/backup/restore.js`):** Reject prototype-pollution keys (`__proto__`, `constructor`, `prototype`), excessive nesting depth, invalid `defaultTheme`, oversized `customCss`, and malformed collection entries; enforce explicit Sequelize model column allowlists on `bulkCreate` and sanitize restored themes and search queries.
- **Proxy Trust Consistency & Integration Fixes (`utils/trustProxy.js`, `Socket.js`, `api.js`, `utils/sessionCookie.js`, `useDocker.js`, `useKubernetes.js`):** Share strict `parseTrustProxy` between Express and WebSocket `/socket`, fail closed on `config.json` load errors in `Socket.js`, honor Express `req.secure` instead of spoofed `X-Forwarded-Proto` when `trust proxy` is disabled, fix a `TypeError` crash on Traefik 1.x `Host` labels without `:`, and sanitize discovered `flame.icon` / `flame.pawelmalak/icon` URLs.

---

## [1.3.1] - 2026-12-29

**Security Hardening & Zero-Alert CodeQL Baseline**
- **Express Rate Limiting Across All API & Asset Endpoints (`middleware/rateLimit.js`, `api.js`):** Add `express-rate-limit` middleware across `/api` (300 req/min general, 120 req/min mutations), `/uploads` (600 req/min), and `/app/changelog` (300 req/min) using consistent IPv4 and IPv6 `/64` bucketing via `extractClientIp` while preserving strict SQLite WAL Argon2id failed-attempt rate limiting on `/api/auth/login` and `/api/auth/validate` (resolving 66 `js/missing-rate-limiting` CodeQL alerts with 0 new dependencies).
- **Canonical Upload Path Containment (`utils/uploadCleanup.js`, `middleware/multer.js`):** Consolidate uploaded icon cleanup across app and bookmark controllers into a shared helper enforcing strict basename validation and canonical `data/uploads` containment checks before unlinking temporary files (resolving 4 `js/path-injection` alerts).
- **Strong KDF Binding & Credential Logging Hygiene (`utils/passwordAuth.js`, `utils/passwordFingerprint.js`, `utils/argon2id.js`):** Upgrade legacy credential binding and runtime fallback cache key derivation from SHA-256 to `crypto.scryptSync`, clarify `bindingMaterial` naming in `passwordFingerprint`, switch length-error constant references to `MAX_INPUT_BYTES`, and omit the default password literal from startup warning logs (resolving 3 `js/insufficient-password-hash` alerts and 1 `js/clear-text-logging` alert).
- **Docker Sync ReDoS & SSRF Hardening (`controllers/apps/docker/useDocker.js`, `controllers/config/updateConfig.js`, `utils/backup/validate.js`, `utils/backup/restore.js`):** Replace backtracking trailing-slash regexes with linear-time `stripTrailingSlashes`, enforce strict `dockerHost` URL/host/port/metadata validation (blocking credentials, paths, query strings, fragments, and cloud metadata IPs), disable HTTP redirects on Docker TCP fetches, and invalidate config cache cleanly on write (resolving 2 `js/polynomial-redos` alerts and 1 `js/request-forgery` alert).
- **Client Redirect Validation & Helmet CSP Hardening (`client/src/utility/redirectUrl.ts`, `api.js`):** Add `sanitizeRedirectUrl` enforcing strict relative-path and `http:`/`https:` URL navigation (blocking `javascript:`, `data:`, and protocol-relative `//` URLs), and keep Helmet `contentSecurityPolicy` enabled unconditionally while preserving the documented `CSP=off` escape hatch via post-Helmet header removal (resolving 1 `js/xss-through-dom` alert and 1 `js/insecure-helmet-configuration` alert).
- **OpenSSF Best Practices Passing Badge (`#18974`) & Regression Tests (`test/codeqlSecurity.test.js`):** Register `dgcosenza/ignis` at 100% Passing on OpenSSF Best Practices and expand automated server test coverage to 352 passing tests with 0 open CodeQL alerts and 0 npm audit vulnerabilities.

---

## [1.3.0] - 2026-12-27

**Native OpenSSL RFC 9106 Argon2id Authentication & Persistent SQLite Auth State**
- **Zero-Dependency Native OpenSSL Argon2id (`utils/argon2id.js`, `utils/passwordAuth.js`, `utils/hashPassword.js`):** Implement strict RFC 9106 Argon2id PHC encoding/parsing/verification (`$argon2id$v=19$m=65536,t=4,p=1$...`, 16-byte CSPRNG salt, 32-byte tag, strict parameter bounds) using Node.js native OpenSSL `crypto.argon2('argon2id', ...)` with **0 new npm dependencies** and **0 added CVEs**. Support `PASSWORD_HASH` and `PASSWORD_HASH_FILE` (taking precedence over legacy `PASSWORD` / `PASSWORD_FILE` for zero-plaintext deployments), automatically hash legacy plaintext passwords once at startup with Argon2id and immediately discard the plaintext reference from `process.env`, and ship `utils/hashPassword.js` for safe TTY/stdin hash generation.
- **OOM-Safe Argon2id Anti-DoS Semaphore:** Bound concurrent Argon2id verifications via `ARGON2_MAX_CONCURRENCY` (default `2`, clamped `1..8`, keeping peak Argon2id memory at `128 MiB` inside `256 MiB` containers) with a bounded 16-slot waiter queue returning `503 Service Unavailable` and `Retry-After: 2` under saturation.
- **Constant-Time Anti-Timing Oracle:** Compare optional usernames via constant-time SHA-256 `crypto.timingSafeEqual` and always execute full async Argon2id verification against a pre-computed `DUMMY_ARGON2ID_HASH` (`m=65536,t=4,p=1`) when the username fails or the password is empty or exceeds 256 bytes, eliminating username enumeration by response latency.
- **Persistent SQLite WAL Rate Limiting & Session Revocation (`db/migrations/12_auth-hardening.js`, `utils/authRateLimit.js`, `utils/tokenRevocation.js`):** Add indexed `auth_rate_limits` and `auth_revoked_sessions` tables in `data/db.sqlite`. Bucket IPv6 clients to their canonical `/64` prefix (and unwrap IPv4-mapped IPv6 addresses) while strictly honoring `TRUST_PROXY`, persist failed login and validation attempts across container restarts with automatic pruning, and persist revoked session `jti` values on `POST /api/auth/logout` so replayed cookies and JWTs continue returning `401` even after container restarts.
- **Strict Fetch Metadata CSRF & Session Signing Decoupling (`middleware/csrfProtection.js`, `Socket.js`, `utils/secret.js`):** Reject `Sec-Fetch-Site: cross-site` and `same-site`, as well as untrusted `Origin` or `Referer` headers, with `403` on `/api/auth/login`, `/api/auth/logout`, WebSocket upgrades, and all cookie-authenticated mutations while preserving `Authorization: Bearer` API/CLI clients. Add optional `SESSION_SECRET` / `SESSION_SECRET_FILE` support to decouple JWT signing keys from passwords and legacy `SECRET`.

---

## [1.2.0] - 2026-12-27

**Live Application Status & Ping Latency**
- **Server-Side HTTP Status & Ping Monitor (`utils/appStatusMonitor.js`):** Probe stored SQLite application URLs server-side with zero open SSRF (strict `http:`/`https:` protocol allowlist, never accepting user-supplied target URLs), bounded concurrency (`6` workers), single-flight coalescing, `.unref()` background scheduling with clean `SIGTERM`/`SIGINT` shutdown, and automatic cache invalidation on app create/update/delete/sync/restore.
- **Smart Real-World HTTP Fallback:** Probe with `HEAD` (`redirect: 'manual'`, 4000ms timeout, `Ignis-StatusProbe/1.2` User-Agent) and automatically retry once with a minimal `Range: bytes=0-0` `GET` on HTTP `405` (e.g. CasaOS), HTTP `501` (e.g. Proxmox VE `pveproxy`), or socket-level `HEAD` resets, classifying HTTP `< 500` as `Online` with real millisecond latency and HTTP `>= 500` or network/timeout errors as `Offline`.
- **Protected Status Endpoints (`GET /api/apps/status`, `POST /api/apps/status/refresh`):** Enforce the same dashboard auth middleware and `REQUIRE_LOGIN` fail-closed gate (`401` unauthenticated), emit `Cache-Control: no-store`, and protect manual refresh sweeps with authentication, same-origin CSRF checks, and a 10-second server-side cooldown (`429` with `Retry-After`).
- **Tile Status Pill & Monospace Ping Footer:** Render a crisp bottom footer on every application tile with an `Online` / `Offline` / `Checking` pill badge, circular status dot, tabular-nums monospace latency (`ms`, `Timeout`, `HTTP 503`, or `--`), descriptive tooltip, WCAG AA+ dynamically derived dark and light theme tokens across all 10 Midnight + 16 Classic + custom themes, visibility-aware polling (pauses when tab is hidden), and zero layout shift (`0.0px` tile height variance).
- **Configurable Settings & Environment Overrides:** Add `showAppStatus` (default `true`, env override `SHOW_APP_STATUS`) and `statusCheckInterval` (default `60`, clamped `15` to `3600` seconds, env override `STATUS_CHECK_INTERVAL_SEC`) under **Settings -> General -> Apps**.

**UI Alignment & Responsive Polish Across All Sections**
- **Unified Buttons, Inputs & Selects:** Standardize button heights (`40px`), form input and select heights (`42px`), and custom-inset `<select>` chevrons across Login, Applications, Bookmarks, and all Settings pages.
- **Settings, Tables & Modal Fixes:** Align Settings sidebar links (`Go back` and `Sign out` on the exact same vertical axis), add responsive spacing between paired buttons on Pi-hole, Calendar, Docker, Theme Builder, and About pages, move About's `Save changes` beside `Check for updates` with aligned column headlines, widen Theme Preview grid tracks so active theme names never truncate, fix HTML table cell button alignment with horizontal scroll safety on mobile, and balance the mobile dashboard top bar.

---

## [1.1.0] - 2026-12-27

**Dashboard Login & Session Hardening**
- **Optional Full Dashboard Login (`REQUIRE_LOGIN`):** Add backwards-compatible dashboard authentication controlled via the `REQUIRE_LOGIN` environment variable (`true`/`1` or `false`/`0`, locking the setting when explicitly set) or the **Require login to view dashboard** toggle under **Settings -> General -> Security** (defaults to `false` so existing installs are never locked out).
- **Optional Username Support (`USERNAME` / `USERNAME_FILE`):** Support single-password login by default as well as optional username + password authentication loaded from `USERNAME`, `USERNAME_FILE`, or `/run/secrets/username`, verified with constant-time SHA-256 comparisons and bound into JWT credential fingerprints.
- **Fail-Closed API, Uploads & WebSocket Gate:** When login is required, return `401 Unauthorized` on unauthenticated calls to all private APIs, `/uploads/*`, and `/socket` WebSocket upgrades while keeping `/health` unauthenticated for Docker healthchecks and serving `GET /api/auth/session` as HTTP `200` with non-sensitive display metadata only (`authenticated`, `requireLogin`, `usernameRequired`, `customTitle`, `theme`).
- **Hardened `HttpOnly` Cookie Sessions & Server-Side Revocation:** Issue HS256 JWTs with unique `jti` identifiers in `HttpOnly; SameSite=Lax; Path=/` cookies (`__Host-ignis_session; Secure` on HTTPS / `X-Forwarded-Proto: https`, `ignis_session` on plain HTTP), remove browser `localStorage` token storage, keep `Authorization: Bearer` and `Authorization-Flame: Bearer` backwards-compatible for CLI/API callers, and add `POST /api/auth/logout` with bounded server-side `jti` revocation and active WebSocket disconnection so replayed sessions fail with `401`.
- **Brute-Force Rate Limiting & CSRF Protection:** Enforce 5 failed login attempts per client IP per 15-minute window across `POST /api/auth/login` and `POST /api/auth` (returning `429` with `Retry-After`, honoring `TRUST_PROXY`), validate `Origin`/`Referer` host match or `X-Requested-With: ignis` on cookie-authenticated mutations (returning `403` on cross-origin attempts), and set `Cache-Control: no-store` on auth endpoints and authenticated private API responses.

**UI & Performance**
- **Theme-Adaptive Login View & Sign-Out Controls:** Add a centered, WCAG AAA-contrast Login view styled dynamically with Ignis theme variables (Midnight Collection and all built-in/custom themes), inline Ignis flame SVG emblem, password visibility toggle, session duration selector (`1 day`, `7 days`, `14 days`, `30 days`), accessible `role="alert"` error banners, and **Sign out** buttons in both the dashboard header and Settings sidebar.
- **Code-Split Dashboard Router:** Defer loading `react-router-dom` and dashboard views until authenticated or open-mode rendering, achieving Lighthouse `100 / 100 / 100 / 100` on both Desktop and Mobile with zero console errors, zero failed requests, and zero horizontal overflow.

---

## [1.0.4] - 2026-12-26

**Themes & UI**
- **10-Theme Midnight Collection:** Ship 10 curated dark palettes (`ignis-midnight`, `midnight-arctic`, `midnight-jade`, `midnight-emerald`, `midnight-amber`, `midnight-ember`, `midnight-crimson`, `midnight-amethyst`, `midnight-nord`, `midnight-obsidian`) alongside `fnx-catalog` and all 16 classic themes (27 built-in themes total).
- **Dynamic HSL + WCAG Theme Engine:** Compute surface elevation, border, hover, glow, focus ring, and contrast-verified text tokens dynamically from any theme's 3 base colors (built-in or custom) so every dark and light theme renders with cohesive depth and legible contrast.
- **Idempotent Built-In Theme Sync:** Merge updated built-in themes into existing `data/themes.json` on startup without overwriting, reordering, or duplicating user custom themes.
- **Single-Pass Zero-Flicker Tile Equalizer:** Synchronize application tile heights in a single layout pass without flicker across breakpoints, paired with refreshed card, header, modal, and settings styling.

**Performance & Database**
- **SQLite WAL, Query Indexes & Graceful Shutdown:** Enable `WAL` journal mode, `busy_timeout=5000`, `synchronous=NORMAL`, `temp_store=MEMORY`, `cache_size=-8000`, and pre-backup `wal_checkpoint(TRUNCATE)`; add idempotent migration `11_query-indexes` for hot dashboard and status-check queries; handle `SIGTERM`/`SIGINT` cleanly by stopping background jobs, draining connections, checkpointing/optimizing SQLite, and closing the access log.
- **Async Caching & 0-RTT Empty `flame.css`:** Cache themes, custom search queries, and `index.html` asynchronously in memory, and omit `<link rel="stylesheet" href="/flame.css">` from HTML responses whenever `flame.css` is empty.
- **Lighthouse 100x4 Accessibility & Performance Polish:** Remove unused static Roboto font binaries, improve semantic structure, ARIA labels, keyboard focus indicators, and WCAG color contrast across views.

**Security**
- Add HTTP server `headersTimeout` and `requestTimeout` bounds, centralize strict reorder payload validation, tighten error/log/upload handling, and maintain 0 npm audit vulnerabilities across server and client dependencies.

---

### v1.0.3 (2026-12-26) - Security Hardening & Reliability Fixes

**Security**
- Enforce strict column allowlist (`orderId`, `name`, `createdAt`) on `useOrdering` across config updates, backup restores, and all Sequelize queries.
- Validate custom search query templates and uploaded/external app & bookmark icons against dangerous URL schemes (`javascript:`, `vbscript:`, `data:`, `blob:`, `file:`) on create, update, and backup import; sanitize query/theme payloads and block modification or deletion of built-in themes.
- Add rate limiting on `POST /api/auth/validate` and migrate `express-rate-limit` to the named `{ rateLimit }` export (eliminating runtime deprecation warnings).
- Mask `dockerHost`, `updateUrl`, and non-default update check URLs for unauthenticated guests; strip credentials/query strings from remote fetch errors; restrict app status checks to `http:` and `https:` schemes.
- Persist `data/config.json` and pre-import safety backups with `0600` file permissions (`0700` on `data/backups`).
- Harden client icon/link handling: escape image/SVG extension regexes, reject path traversal in upload icon names, add `noopener,noreferrer` to `window.open` and external `target="_blank"` links, guard notification click URLs, and URL-encode dynamic theme/query path parameters.

**Bug Fixes**
- Fix `morgan` access log filter to check `req.originalUrl` so `/health` probes are actually skipped instead of flooding `/app/log/access.log`.
- Guard `requireBody`, `updateCSS`, `buildDockerRequest`, and all reorder endpoints against malformed/missing payloads so invalid input returns HTTP 400 instead of HTTP 500.
- Fix unawaited `forEach(async () => {})` race in `deleteCategory` by wrapping bookmark and category deletion in a single Sequelize transaction.
- Prevent partial bookmark updates from corrupting `categoryId`, and clean up uploaded icon files when validation rejects a request.

---

### v1.0.1 (2026-12-24) - Accessibility & SEO 100/100 Polish

**Accessibility**
- Wrap primary page views in semantic `<main>` landmarks (`Home`, `Apps`, `Bookmarks`, `Settings`) while keeping `<header>` as a top-level banner landmark on the homepage.
- Fix heading hierarchy across homepage, categorized/uncategorized app grids, and subpages so headings never skip levels (`h1` → `h2` → `h3` → `h4`) while preserving exact card and section typography.
- Add accessible `aria-label` attributes to the search bar (`role="search"`), dashboard icon picker search input, and floating Settings gear link.
- Render notification toast titles as styled `<p>` elements rather than out-of-order `<h4>` headings.

**SEO**
- Serve valid `text/plain` `/robots.txt` (`User-agent: *` / `Allow: /`) via both static build output (`client/public/robots.txt`) and an explicit Express route so it never falls through to SPA HTML.
- Refine `<meta name="description">` in `client/index.html`.

---

### v1.0.0 (2026-12-24) - Ignis Initial Release

Independent open-source fork of [`AlexStapleton/Flame-Revamped`](https://github.com/AlexStapleton/Flame-Revamped) (`v2.1.0` @ `0d6221d8`), maintained by Daniel G. Cosenza from FNX Labs. 100% drop-in compatible with existing Flame and Flame-Revamped `db.sqlite`, `config.json`, `themes.json`, `flame.css`, and `.secret` data volumes.

**New Features & Visual Polish**
- **Categorized Applications (`AppCategory`):** Full backend model, idempotent database migration (`10_app-categories`), REST API (`/api/app-categories`), management UI, search integration, and JSON backup/restore support.
- **Uniform Dynamic Tile Grid:** Responsive application grid with a `ResizeObserver` height synchronizer so every tile maintains uniform height across rows and breakpoints.
- **Built-In Midnight Dark Theme (`ignis-midnight`):** Deep-slate dark theme (`#0B1020` / `#121A2F` / `#60A5FA`) baked in as the default theme alongside theme-adaptive surface tokens and full `flame.css` override compatibility.
- **Built-In Brand Icons:** Fire-flame `favicon.ico` and Apple Touch icons (`57x57`–`180x180`) compiled directly into the frontend bundle.

**Security & Reliability**
- Early loading of `/run/secrets/*`, `PASSWORD_FILE`, and `SECRET_FILE` before startup password/secret validation.
- Seamless `data/.secret` and `data/secret.key` compatibility with strict `0600` file creation on fresh installs.
- Strict mass-assignment field allowlists on apps, bookmarks, and categories controllers.
- Native wall-clock-aligned periodic timers replacing `node-schedule` (eliminating vulnerable transitive `cron-parser`).
- Updated `ws` (`^8.23.1`) and `tar` (`^8.1.0`) overrides for 0 npm audit vulnerabilities across client and production server dependencies.

---

### Unreleased (Upstream Flame-Revamped)
Weather and Pi-hole are now only shown to logged-in users, and calendars are hidden from visitors by default.

**Upgrade notes**
- Visitors who aren't logged in no longer see the weather or Pi-hole widgets. This is enforced by the server, not just hidden: `/api/weather` and `/api/pihole` return nothing to them, the visitor copy of the settings leaves out the weather key, location and Pi-holes, and the live weather connection (`/socket`) only sends updates after it authenticates with the login token. There is no setting to show them to visitors.
- Calendars are hidden from visitors by default. Existing installs are switched to hidden once on upgrade, because earlier versions stored "visible" for everyone. To show events to visitors, set Settings > Calendar > "Visitors who aren't logged in" to "See events"; that choice is kept from then on.

**Performance**
- Calendars: a large feed (several years of history) could freeze the whole server while it was parsed, for up to about a minute on a 10 MB feed, every 5 minutes. Parsing is now about 100 times faster (10 MB: 46 s to 0.5 s). Each calendar is cached for 15 minutes, a feed that hasn't changed (HTTP 304 or identical content) isn't parsed again, and calendars are parsed one at a time.
- Calendars: hourly and minutely repeating events that started years ago now show up. Before, they showed no events at all. A series that is still too long to expand logs a warning instead of being cut off silently.
- The app grid no longer flashes to a spinner and back every minute while logged in, and the header clock no longer re-renders the widgets every second.
- The weather is only fetched from WeatherAPI while a dashboard is open, and refreshed when one is opened. The Pi-hole widget's two v6 requests run in parallel. Browser requests time out after 15 seconds, and polls no longer pile up.

### v2.0.0 (2026-10-11)
Calendar widget, and a weather widget with a 3-day forecast and alerts. The major version marks a feature milestone: there are no breaking changes, and upgrading from any 1.x release needs nothing beyond pulling the new image. Calendar setup steps are in the README under "Calendar widget".

**Upgrade notes**
- Nothing to do. The new settings (`calendars`, `CALENDAR_SECRETS`, `calendarShowNext`, `calendarShowUpcoming`, `calendarDays`, `calendarHideFromGuests`) are added to `config.json` on startup, and nothing shows until a calendar is added under Settings > Calendar.
- Nothing to do. Migration `09_weather-details` adds the new weather columns, and the new settings (`weatherForecast`, `weatherAlerts`) are added to `config.json` on startup. On the first start after upgrading, Flame fetches the weather once so the forecast shows right away.

**Changes**
- New calendar widget that reads one or more calendars (up to 10) from their private iCal links, such as Google's "Secret address in iCal format" or Outlook's published ICS link. It shows the next event on one line under the greeting ("10:30 Dentist · in 2h 15m"), and an "Upcoming" section above Applications with one column per day and a colored dot per calendar. Both parts can be turned off under Settings > Calendar, and the Upcoming section shows 1 to 7 days (4 by default).
- Flame's server downloads the calendars through `GET /api/calendar` and expands recurring events (including moved and cancelled occurrences) with the `ical.js` library. Each calendar is cached for 5 minutes. `GET /api/calendar/update` (admin only) skips the cache and is used by the settings page to test the links.
- New config keys: `calendars` (name and color per calendar) and `CALENDAR_SECRETS` (the iCal links by calendar id). `CALENDAR_SECRETS` is handled like the other secrets: hidden from visitors who aren't logged in, left out of backup exports, kept when a backup is restored, and never written to the log or put in error messages. With `calendarHideFromGuests` on, visitors who aren't logged in get no events at all.
- The weather widget now shows feels-like, today's high and low, a 3-day forecast and a severe weather alert line that opens the alert's details. Hovering or focusing it lists humidity, cloud, chance of rain, wind and gusts, UV, air quality, pressure, visibility, sunrise and sunset.
- Flame calls WeatherAPI's `forecast.json` (3 days, air quality, alerts) instead of `current.json`. It is still one call per 15 minutes, about 3,000 a month on the free plan's 100,000.
- Settings > Weather has more choices for the extra value (chance of rain, rain, wind, UV, air quality, pressure, visibility), a metric or imperial setting for those units (the existing `isKilometer` key), and switches for the forecast and alerts.
- Saving weather settings fetches new weather only when the key or location changed, so changing units or display options spends no API call.

**Fixes**
- Logging in from the settings page now reloads the settings with the admin's values. Before, until the page was reloaded, the Weather, Pi-hole and Calendar pages opened with the masked values visitors get: the weather API key showed as "true" (and saving stored "true" as the key), and Pi-hole addresses were empty.
- When the weather changed, the old animated icon kept running and drew over the new one.
- After the dashboard's live connection drops and comes back (for example after a Flame restart), the widget reloads the weather instead of showing old data until the next update.
- A new location now shows on open dashboards right away. Before, it was fetched but not pushed until the next 15-minute update. Adding a key also no longer calls WeatherAPI twice.
- A bad key now shows WeatherAPI's reason (for example "API key is invalid.") in Settings, instead of "External API request failed".
- °C is rounded to whole degrees, like °F.

### v1.9.1 (2026-10-10)
README refresh and three fixes (PR #32).

**Upgrade notes**
- The published v1.9.1 image reports its version as 1.9.0, because the tag was created without a version bump. v2.0.0 includes everything in 1.9.1.

**Fixes**
- On a fresh install, the first start left the default theme as a name ("tron") instead of its colors, so new visitors got an unstyled white page until Flame was restarted. Migration `01_new-config` rewrote `config.json` after the theme had been converted. The theme is now converted again after migrations run.
- Reloading `/applications` or `/bookmarks` while logged in no longer sends you to the homescreen. The page now waits for the stored login to be checked before deciding.
- The Kubernetes manifest in `k8s/base` now uses the `alexstapo/flame-revamped` image and reads `PASSWORD` from a Secret named `flame`. Before, it used an old upstream image and set no password, so Flame refused to start.

**Docs**
- The README is rewritten for 1.9.0, with new screenshots. Docker secrets, Kubernetes and the image build are described as they actually work.

### v1.9.0 (2026-10-10)
Pi-hole widget for one or more Pi-holes, v5 and v6. Setup steps are in the README under "Setting up the Pi-hole widget".

**Upgrade notes**
- Nothing to do. The new settings (`piholes`, `PIHOLE_SECRETS`, `piholeDisableSeconds`) are added to `config.json` on startup, and the widget stays hidden until a Pi-hole is added under Settings > Pi-hole.

**Changes**
- New Pi-hole widget in the header, with one row per Pi-hole: today's queries, blocked queries and percent blocked, the blocklist size, and whether blocking is on. Set it up under Settings > Pi-hole. It supports Pi-hole v5 and v6 (chosen per Pi-hole) and up to 10 Pi-holes.
- Flame's server makes the Pi-hole calls through `GET /api/pihole`, which returns one entry per Pi-hole so a down Pi-hole doesn't hide the others. For v6 it keeps one session open per Pi-hole and logs in again only when Pi-hole expires it. v5 uses `api.php?summaryRaw` with the API token. Each result is cached for 30 seconds, so many open tabs still mean one call per Pi-hole. `GET /api/pihole/update` (admin only) skips the cache and is used by the settings page to test the connection.
- New config keys: `piholes` (name, address, version and certificate option per Pi-hole) and `PIHOLE_SECRETS` (passwords and tokens by Pi-hole id). `PIHOLE_SECRETS` is handled like the weather key: hidden from visitors who aren't logged in, left out of backup exports, and kept when a backup is restored. Visitors only see each Pi-hole's name. Error details, which can name the Pi-hole host, are only shown to the admin.
- When logged in, clicking a Pi-hole's shield pauses its blocking, and clicking the dimmed shield turns it back on (`POST /api/pihole/:id/blocking`, admin only). The pause lasts 5 minutes by default. It can be set to 30 seconds, 30 minutes, 1 hour or "until clicked again" under Settings > Pi-hole (`piholeDisableSeconds`, where 0 means until clicked again). For v6, the tooltip shows when blocking comes back on.
- An optional "Skip certificate check" setting per Pi-hole allows an `https://` address with a self-signed certificate.
- The CSP is unchanged, since the browser only talks to Flame.

### v1.8.2 (2026-10-10)
Docker image CVE cleanup. Details, scan results and what each CVE could reach are in [docs/IMAGE_CVE_REVIEW.md](docs/IMAGE_CVE_REVIEW.md).

**Upgrade notes**
- The published v1.8.2 image reports its version as 1.8.1, because the tag was created before the version bump merged. v1.9.0 includes everything in 1.8.2.
- The published image now runs on Alpine (`node:24-alpine`) instead of Debian 12 (`node:24-bookworm-slim`). Pulling the new image is all that's needed. The `node` user is still uid 1000, so existing data volumes keep working, and `curl` is still in the image for compose healthchecks. The container has `sh` but no `bash`.

**Changes**
- The image's server build and runtime stages move to `node:24-alpine`. The v1.8.1 image had about 350 Debian package CVEs (5 critical), almost all without a Debian fix and none reachable by Flame. The Alpine base has one, which `apk upgrade` fixes at build time.
- npm, npx, corepack and yarn are removed from the runtime image. Flame starts with `node server.js` and never uses them, and npm's bundled dependencies (undici, tar, brace-expansion, ip-address and others) were the source of all 21 Node.js CVEs in the scan.
- The runtime image no longer installs the system SQLite library, which was unused: the sqlite3 module uses its own bundled SQLite. The single-arch `.docker/Dockerfile` also drops the unused `jq` and `sqlite` CLI.

### v1.8.1 (2026-10-10)
Dependency modernization and small fixes. The full plan and the source of each build warning are in [docs/DEPENDENCY_MODERNIZATION.md](docs/DEPENDENCY_MODERNIZATION.md).

**Upgrade notes**
- The Docker images now run on Node 24 LTS instead of Node 22. Pulling the new image is all that's needed.
- Running without Docker now needs Node 22.12 or newer (`engines.node` is `>=22.12.0`). Node 20 is no longer supported.
- **If Flame reaches the internet through a proxy** (`HTTP_PROXY` / `HTTPS_PROXY`), also set `NODE_USE_ENV_PROXY=1`. Without it, the weather widget and the update check will stop working. Node 24, which the Docker image uses, supports the flag, and so do recent Node 22 releases. axios read those variables itself, but Node's built-in fetch only does when that flag is set.
- Migrations now use a built-in runner instead of umzug. It uses the same `SequelizeMeta` table, so nothing changes for existing databases, and rolling back to v1.8.0 still works.

**Changes**

- Server: express 5.3.0, express-rate-limit 8.7.1, express-static-gzip 3.0.2, helmet 8.3.0, ws 8.22.0.
- Client: react / react-dom 19.3.0, @types/react / @types/react-dom 19.3.0, @types/node 24.19, prettier 3.9.
- Removed unused client packages: `react-jwt`, `cross-env`, `@types/react-redux`, `@types/react-router-dom` (react-redux and react-router ship their own types).
- Replaced umzug with a small built-in migration runner (`db/migrator.js`). It uses the same `SequelizeMeta` table, so existing databases carry on unchanged, and a database migrated by this version still works with v1.8.0. This removes the `lodash.get` and `lodash.isequal` build warnings and the 4 moderate `sprintf-js` advisories that S7 had accepted. `npm audit` on the server is now clean.
- Docker images and CI now run on Node 24 (the current LTS), up from Node 22. `engines.node` is now `>=22.12.0`, since Node 20 reached end of life in April 2026. The multiarch image compiles sqlite3 with node-gyp directly instead of using the `--build-from-source` flag, which npm 11 deprecates.
- Client: @redux-devtools/extension 4 (same `composeWithDevTools` API, now ESM-only).
- Client build: `vite-plugin-compression` (unmaintained since 2022) is replaced by `vite-plugin-compression2`, with the same max-level gzip and brotli settings. The .gz and .br files are byte-for-byte the same size as before.
- axios is gone from both the server and the client. Both now use the built-in `fetch`, the client through a small `utility/http.ts` wrapper that keeps the same `{ data }` / `err.response.data` shape. The local Docker socket is read with `node:http`, since fetch can't use unix sockets. One behavior change: axios honored `HTTP_PROXY`/`HTTPS_PROXY` and Node's fetch does not by default. If Flame reaches the weather API or the update check through a proxy, set `NODE_USE_ENV_PROXY=1` as well.
- Client build moves to Vite 8 (Rolldown bundler), @vitejs/plugin-react 6 and vite-plugin-svgr 5. Builds take about 1.4 s instead of 3.4 s. The vendor chunks are now set up with Rolldown's `codeSplitting` groups, and dnd-kit still loads only for logged-in users. `vite-tsconfig-paths` is removed, since tsconfig defines no paths. The config file is renamed to `vite.config.mts` so it loads as ESM. The first page load is now 12 files and 106 KB gzipped, up from 4 files and 103 KB, because Rolldown keeps the shared UI chunks separate where Rollup merged them into the entry.
- @kubernetes/client-node 2.0. **Bug fix:** Kubernetes ingress discovery hasn't worked since the move to client-node 1.x. The client now returns the ingress list itself rather than `{ body }`, so `res.body.items` threw and Flame logged "Can't connect to the Kubernetes API" even inside a cluster. A new test checks this against a fake API server.
- dotenv 18. Same API, and its startup log line no longer carries an advertising "tip".
- `docker-secret` is replaced by about 15 lines in `utils/init/initDockerSecrets.js` that behave the same way (files in `/run/secrets`, values trimmed, folders skipped). Its 2.x releases list babel-jest and @babel/preset-env as runtime dependencies, which would have added about 900 packages and 11 audit findings to the image.
- TypeScript 7 (the native compiler), with a new `npm run typecheck` script in the client, which CI now runs. `moduleResolution` is now `bundler`, since TS 7 removes `node`. The leftover Create React App type reference is replaced with `src/vite-env.d.ts`. The client now type-checks with 0 errors.
- Fixed: the settings menu now highlights the current tab. NavLink's `activeClassName` was dropped in React Router 6, and it also named a CSS class that doesn't exist.
- Fixed: the "Save changes" button in App details gets its intended spacing and width back. `Button` now accepts a `className`.
- The client's starting config now includes the 8 settings it was missing (`automaticUpdates`, `useDefaults`, `updateUrl`, `showPopups`, `statusCheckInterval`, `dashboardWidth`, `appsColumns`, `bookmarksColumns`), with the server's defaults, so nothing reads as undefined before the real config loads.
- `npm run dev-server` now uses Node's built-in `node --watch` instead of nodemon. This clears the 3 high `npm audit` findings (braces via nodemon's chokidar). Dev only, the Docker image is unaffected.

### v1.8.0 (2026-10-10)
Security, performance and bug-fix release. Full findings and verification notes are in [docs/SECURITY_PERFORMANCE_REVIEW.md](docs/SECURITY_PERFORMANCE_REVIEW.md).

**Upgrade notes**
- Everyone has to log in once after upgrading. Tokens are now bound to the admin password, and older tokens carry no fingerprint, so they are rejected.
- A Content-Security-Policy is now on by default. If a custom setup breaks, `CSP=off` turns it off and logs a warning.
- Migration `08_app-source` adds an `apps.source` column. It runs automatically on startup.

**Security**
- Fixed an XSS through SVG icons (S1). `external-svg-loader` is replaced by `SafeSvgIcon`, which sanitizes each SVG with DOMPurify before inserting it.
- Blocked dangerous URL schemes (`javascript`, `vbscript`, `data`, `blob`, `file`) in apps, bookmarks, Docker/Kubernetes discovery, backup import and the search bar's open-first-result (S2).
- `/health` is now a cheap liveness check. It no longer reads `access.log`, can't be made to report unhealthy by unauthenticated requests, and no longer leaks the log (S3/P2).
- Capped WebSocket payloads (1 KB, `/socket` only) and the size of unauthenticated JSON bodies (100 KB; backup import keeps 10 MB) (S4).
- Added a Content-Security-Policy via helmet (S5).
- Tokens are bound to the admin password (keyed `pwf` fingerprint claim) and the JWT algorithm is pinned to HS256, so changing `PASSWORD` invalidates every previously issued token (S6).
- Resolved dependency advisories: client 0; server 4 moderate in `sprintf-js` via umzug's CLI, which Flame never runs, so they are accepted (S7).
- Docker integration: `dockerHost` accepts `https://host:2376`, the container query is fixed, and the README documents a read-only socket proxy (S8).
- Closed guest data leaks in `GET /api/apps/:id` and bookmarks inside private categories. Backup import now filters config to known keys (S9).
- Least-privilege images: only `data/`, `log/` and `public/` are writable by `node`, and the multiarch image has a HEALTHCHECK. The k8s manifests set a security context, resource limits and probes (S9).
- The update check now runs on the server with caching, so viewers' browsers no longer contact GitHub (S9).
- Fixed a crash where one malformed WebSocket frame, sent unauthenticated, killed the server (S10).

**Performance**
- The homescreen no longer loads the full Material Design Icons set. Icon paths come with the apps and categories responses, and `GET /api/icons` serves any others. Homescreen JS went from 759 KB to about 114 KB (P1).
- Docker/Kubernetes sync is paused while nobody is viewing, applies changes in one transaction, and only unpins apps it discovered itself, so manually added apps stay pinned and the homescreen no longer flickers (P3).
- Status checks can't overlap, and probes stop reading as soon as headers arrive (P4).
- The homescreen re-renders less, and the weather socket reconnects after a server restart (P5).
- Static files are cached, and reorders run in one transaction (P6).
- Smaller bundles: DOMPurify, skycons and the drag-and-drop grids load lazily (guests never download dnd-kit), and `react-dom` is in the cached vendor chunk.
- Admins no longer fetch apps and bookmarks twice on load.

**Fixes**
- `/api/changelog` no longer returns 500 in the single-arch image (B1).
- Imported custom CSS survives a restart (B2).
- Setting a weather API key takes effect without a restart (B3).
- Categories with no public bookmarks no longer 404 for guests (B4).
- Icon URLs on hosts without a dot (for example `http://nas/icon.png`) are no longer treated as uploads.

### v1.7.1 (2026-06-25)
- Fixed mobile/touch dashboards being unscrollable: the homescreen app and bookmark grids set `touch-action: none` on every pinned card, so touching a card (which fills the single-column mobile viewport) gave the browser nowhere to start a scroll, and the `PointerSensor`'s 8px drag threshold turned any swipe into a reorder. Cards now use `touch-action: pan-y`, and the grids use a `MouseSensor` (desktop, unchanged 8px threshold) plus a `TouchSensor` with a 200ms press-and-hold activation. A quick swipe now scrolls; a press-and-hold then drag reorders - the standard mobile rearrange gesture. Desktop mouse/keyboard reordering is unchanged.

### v1.7.0 (2026-06-06)
- Added a configurable **dashboard width** (Settings → Interface → Layout). The page container is now a percentage-based, centered width driven by a `--dashboard-width` CSS variable instead of a fixed 250px side padding, which had squeezed the grid inward when zooming in (`Ctrl +`) on large screens. Default 75%.
- Added configurable **grid column counts** for the applications and bookmarks grids (separate settings, next to dashboard width). The wide-screen (≥900px) column count is user-set; narrower breakpoints ramp down and are capped at the setting so smaller screens never show more columns than configured. Defaults of 4/4 reproduce the previous layout.
- Both settings thread through the existing config pipeline (`initialConfig.json` allow-list, so `initConfig` migrates existing `config.json` on startup) and are applied as CSS variables on load, mirroring the theme system.

### v1.6.4 (2026-06-06)
- Security: cleared the High-severity node-tar advisories (CVE-2026-23745, CVE-2026-23950, CVE-2026-31802 - symlink/hardlink path traversal and a Unicode-collision extraction race) flagged in Docker Hub image scans. `tar` reached the image only as an install-time transitive dependency of sqlite3 5.1.7 (the EOL tar 6.x line, which is not backported); bumping **sqlite3 5.1.7 => 6.0.1** moves the chain onto the patched **tar 7.5.16** (via node-gyp 12) with no overrides. sqlite3 is consumed only through Sequelize, so there is no application API change.
- Security: overrode **uuid => ^11.1.1** to clear the moderate CVE-2026-41907 (missing buffer bounds check in v3/v5/v6) pulled in transitively via Sequelize; `npm audit` is now clean. Verified Sequelize UUID generation still works on uuid 11.
- The multi-arch image now compiles **sqlite3 from source** (`--build-from-source=sqlite3`). sqlite3 6.0.1's published linux prebuilt is linked against glibc 2.38, newer than the `node:22-bookworm-slim` runtime's 2.36, which crashed the container at boot (`GLIBC_2.38 not found`, `ERR_DLOPEN_FAILED`); the from-source build links the runtime's own glibc. Validated end-to-end via `buildx`: both linux/amd64 and linux/arm64 images build and boot to `/health` 200 with all migrations applied.
- Added an `engines` floor of Node >=20.17.0 (required by sqlite3 6; the Docker images already run Node 22).

### v1.6.0 (2026-06-05)
- Removed all references to the upstream `spiicytuna` fork across the README, dev build scripts, and docs; image/clone instructions now point at `AlexStapleton/Flame-Revamped` and the `alexstapo/flame-revamped` Docker Hub image. Fixed the Kubernetes ingress label examples to the `flame.pawelmalak/*` namespace the code actually reads.
- Dependency major bumps (Vite 8, TypeScript 6, sqlite3 6, docker-secret 2, @redux-devtools/extension 4, @types/node 25) were attempted but **deferred** - they broke the multi-arch Docker build (Vite 8's native rolldown bindings fail `npm ci` under Alpine/musl; sqlite3 6's arm64 stage is unvalidated). The dependency tree in this release is unchanged from v1.5.1; the bumps will return on a dedicated branch validated against a Linux-built lockfile and a live `buildx` run.

### v1.5.1 (2026-06-05)
- Fixed the update checker to track this fork (AlexStapleton/Flame-Revamped, `main`) instead of the upstream repo it was branched from - the App Version panel now reports this fork's releases.
- Unified the app version onto this fork's v1.x release line (was 2.4.3). Entries below v1.5.0 use the prior 2.x app-version lineage inherited from upstream Flame.
- Bumped CI/publish GitHub Actions to Node 24-compatible versions.
- Updated server dependencies: axios 1.16.1 => 1.17.0, umzug 3.8.2 => 3.8.3, @types/express 4 => 5, concurrently 6 => 10.
- Updated client dependencies: react/react-dom 19.2.5 => 19.2.7, react-redux 9.2.0 => 9.3.0, react-router-dom 7.16.0 => 7.17.0, vite 7.3.2 => 7.3.5, @types/react 19.2.14 => 19.2.17, @types/node 24.12.2 => 24.13.1.
- Held back majors pending dedicated testing: sqlite3 6 and docker-secret 2 (native/runtime - need multi-arch build validation); Vite 8 + React/SVGR plugins and TypeScript 6 (Vite's rolldown bundler migration).

### v1.5.0 (2026-06-05)
- Added config/data import & export - one-click Backup & Restore in Settings (apps, bookmarks, categories, config, themes, queries, custom CSS), with a pre-import safety snapshot. Secrets (weather API key) are excluded from exports.

### v2.4.3 (2025-12-20)
- Updated axios 1.11.0 => 1.13.2
- Updated dotenv 10.0.0 => 17.2.3
- Updated express 4.17.1 => 5.2.1
- Updated jsonwebtoken 9.0.2 => 9.0.3
- Updated nodemon 3.1.10 => 3.1.11
- Updated prettier 3.6.2 => 3.7.4
- Updated react 19.1.1 => 19.2.3

### v2.4.2 (2025-09-15)
- Updated prettier v2.4.1 => 3.6.2
- Updated skycons-ts v0.2.0 => 1.0.0 (animated weather icons)
- Updated sequelize v6.37.7 => 6.9.0
- Updated sqlite3 v5.0.2 => 5.1.7 
- Updated umzug v2.3.0 => 3.8.2
- Minor update to database migration tool to support umzug 3.8.2 along with logging output to console

### v2.4.1 (2025-09-09)
- Updated nodemon 2.0.14 => 3.1.10 (security/vulnerability)
- Updated @types/node 16.11.6 => 24.3.1 (security/vulnerability)
- Updated redux-devtools-extension (requires Redux 3) => @redux-devtools/extension (Redux 5 and beyond)
- Updated codebase to remove extinct react-beautiful-dnd for @dnd-kit (security/vulnerability)

### v2.4.0 (2025-09-06)
- Fixed secure route blocking logging in via settings
- Fixed hardcoded JWT key (issue from orig repo: pawelmalak[#465](https://github.com/pawelmalak/flame/issues/465))
- Updated mdi icons to newest version 7.4.xx
- Complete security overhaul since 2023 update on original repo

### v2.3.1 (2023-07-23)
- Fixed bug where "Open search results in the same tab" setting was not respected if "Local search" was set as primary search provider ([#270](https://github.com/pawelmalak/flame/issues/270))
- Fixed bug where search bar had rounded input field on iOS ([#394](https://github.com/pawelmalak/flame/issues/394))
- Updated link to Material Design Icons reference page ([#414](https://github.com/pawelmalak/flame/issues/414))
- Fixed bug where color inputs in theme creator/editor were too small ([#429](https://github.com/pawelmalak/flame/issues/429))
- Changed input labels in settings for more consistent naming ([#430](https://github.com/pawelmalak/flame/issues/430))

### v2.3.0 (2022-03-25)
- Added custom theme editor ([#246](https://github.com/pawelmalak/flame/issues/246))
- Added option to set secondary search provider ([#295](https://github.com/pawelmalak/flame/issues/295))
- Fixed bug where pressing Enter with empty search bar would redirect to search results ([#325](https://github.com/pawelmalak/flame/issues/325))
- Fixed bug where user could create empty app or bookmark which was causing page to go blank ([#332](https://github.com/pawelmalak/flame/issues/332))
- Added new theme: Mint

### v2.2.2 (2022-03-21)
- Added option to get user location directly from the app ([#287](https://github.com/pawelmalak/flame/issues/287))
- Fixed bug with local search not working when using prefix ([#289](https://github.com/pawelmalak/flame/issues/289))
- Fixed bug with app description not updating when using custom icon ([#310](https://github.com/pawelmalak/flame/issues/310))
- Changed permissions to some files and directories created by Flame
- Changed some of the settings tabs

### v2.2.1 (2022-01-08)
- Local search will now include app descriptions ([#266](https://github.com/pawelmalak/flame/issues/266))
- Fixed bug with unsupported characters in local search [#279](https://github.com/pawelmalak/flame/issues/279))
- Background tasks optimization ([#283](https://github.com/pawelmalak/flame/issues/283))

### v2.2.0 (2021-12-17)
- Added option to set custom description for apps ([#201](https://github.com/pawelmalak/flame/issues/201))
- Fixed fatal error while deploying Flame to cluster ([#242](https://github.com/pawelmalak/flame/issues/242))

### v2.1.1 (2021-12-02)
- Added support for Docker secrets ([#189](https://github.com/pawelmalak/flame/issues/189))
- Changed some messages and buttons to make it easier to open bookmarks editor ([#239](https://github.com/pawelmalak/flame/issues/239))

### v2.1.0 (2021-11-26)
- Added option to set custom order for bookmarks ([#43](https://github.com/pawelmalak/flame/issues/43)) and ([#187](https://github.com/pawelmalak/flame/issues/187))
- Added support for .ico files for custom icons ([#209](https://github.com/pawelmalak/flame/issues/209))
- Empty apps and categories sections will now be hidden from guests ([#210](https://github.com/pawelmalak/flame/issues/210))
- Fixed bug with fahrenheit degrees being displayed as float ([#221](https://github.com/pawelmalak/flame/issues/221))
- Fixed bug with alphabetical order not working for bookmarks until the page was refreshed ([#224](https://github.com/pawelmalak/flame/issues/224))
- Added option to change visibilty of apps, categories and bookmarks directly from table view
- Password input will now autofocus when visiting /settings/app

### v2.0.1 (2021-11-19)
- Added option to display humidity in the weather widget ([#136](https://github.com/pawelmalak/flame/issues/136))
- Added option to set default theme for all new users ([#165](https://github.com/pawelmalak/flame/issues/165))
- Added option to hide header greetings and date separately ([#200](https://github.com/pawelmalak/flame/issues/200))
- Fixed bug with broken basic auth ([#202](https://github.com/pawelmalak/flame/issues/202))
- Fixed bug with parsing visibility value for apps and bookmarks when custom icon was used ([#203](https://github.com/pawelmalak/flame/issues/203))
- Fixed bug with custom icons not working with apps when "pin by default" was disabled

### v2.0.0 (2021-11-15)
- Added authentication system:
  - Only logged in user can access settings ([#33](https://github.com/pawelmalak/flame/issues/33))
  - User can set which apps, categories and bookmarks should be available for guest users ([#45](https://github.com/pawelmalak/flame/issues/45))
  - Visit [project wiki](https://github.com/pawelmalak/flame/wiki/Authentication) to read more about this feature
- Docker images will now be versioned ([#110](https://github.com/pawelmalak/flame/issues/110))
- Icons can now be set via URL ([#138](https://github.com/pawelmalak/flame/issues/138))
- Added current time to the header ([#157](https://github.com/pawelmalak/flame/issues/157))
- Fixed bug where typing certain characters in the search bar would result in a blank page ([#158](https://github.com/pawelmalak/flame/issues/158))
- Fixed bug with MDI icon name not being properly parsed if there was leading or trailing whitespace ([#164](https://github.com/pawelmalak/flame/issues/164))
- Added new shortcut to clear search bar and focus on it ([#170](https://github.com/pawelmalak/flame/issues/170))
- Added Wikipedia to search queries
- Updated project wiki
- Lots of changes and refactors under the hood to make future development easier

### v1.7.4 (2021-11-08)
- Added option to set custom greetings and date ([#103](https://github.com/pawelmalak/flame/issues/103))
- Fallback to web search if local search has zero results ([#129](https://github.com/pawelmalak/flame/issues/129))
- Added iOS "Add to homescreen" icon ([#131](https://github.com/pawelmalak/flame/issues/131))
- Added experimental script to import bookmarks ([#141](https://github.com/pawelmalak/flame/issues/141))
- Added 3 new themes

### v1.7.3 (2021-10-28)
- Fixed bug with custom CSS not updating

### v1.7.2 (2021-10-28)
- Pressing Enter while search bar is focused will now redirect to first result of local search ([#121](https://github.com/pawelmalak/flame/issues/121))
- Use search bar shortcuts when it's not focused ([#124](https://github.com/pawelmalak/flame/issues/124))
- Fixed bug with Weather API still logging with module being disabled ([#125](https://github.com/pawelmalak/flame/issues/125))
- Added option to disable search bar autofocus ([#127](https://github.com/pawelmalak/flame/issues/127))

### v1.7.1 (2021-10-22)
- Fixed search action not being triggered by Numpad Enter
- Added option to change date formatting ([#92](https://github.com/pawelmalak/flame/issues/92))
- Added shortcuts (Esc and double click) to clear search bar ([#100](https://github.com/pawelmalak/flame/issues/100))
- Added Traefik integration ([#102](https://github.com/pawelmalak/flame/issues/102))
- Fixed search bar not redirecting to valid URL if it starts with capital letter ([#118](https://github.com/pawelmalak/flame/issues/118))
- Performance improvements

### v1.7.0 (2021-10-11)
- Search bar will now redirect if valid URL or IP is provided ([#67](https://github.com/pawelmalak/flame/issues/67))
- Users can now add their custom search providers ([#71](https://github.com/pawelmalak/flame/issues/71))
- Fixed bug related to creating new apps/bookmarks with custom icon ([#83](https://github.com/pawelmalak/flame/issues/83))
- URL can now be assigned to notifications. Clicking on "New version is available" popup will now redirect to changelog ([#86](https://github.com/pawelmalak/flame/issues/86))
- Added static fonts ([#94](https://github.com/pawelmalak/flame/issues/94))
- Fixed bug with overriding app icon created with docker labels

### v1.6.9 (2021-10-09)
- Added option for remote docker host ([#97](https://github.com/pawelmalak/flame/issues/97))

### v1.6.8 (2021-10-05)
- Implemented migration system for database

### v1.6.7 (2021-10-04)
- Add multiple labels to Docker Compose ([#90](https://github.com/pawelmalak/flame/issues/90))
- Custom icons via Docker Compose labels ([#91](https://github.com/pawelmalak/flame/issues/91))

### v1.6.6 (2021-09-06)
- Added local search (filter) for apps and bookmarks ([#47](https://github.com/pawelmalak/flame/issues/47))

### v1.6.5 (2021-08-28)
- Added support for more URL schemes ([#74](https://github.com/pawelmalak/flame/issues/74))

### v1.6.4 (2021-08-17)
- Added Kubernetes integration ([#72 continued](https://github.com/pawelmalak/flame/issues/72))

### v1.6.3 (2021-08-09)
- Added support for custom SVG icons ([#73](https://github.com/pawelmalak/flame/issues/73))
- Added Deezer and Tidal to search queries

### v1.6.2 (2021-08-06)
- Fixed changelog link
- Added support for Docker API ([#14](https://github.com/pawelmalak/flame/issues/14))

### v1.6.1 (2021-07-28)
- Added option to upload custom icons for bookmarks ([#52](https://github.com/pawelmalak/flame/issues/52))
- Fixed custom icons not updating ([#58](https://github.com/pawelmalak/flame/issues/58))
- Added changelog file

### v1.6.0 (2021-07-17)
- Added support for Steam URLs ([#62](https://github.com/pawelmalak/flame/issues/62))
- Fixed bug with custom CSS not persisting ([#64](https://github.com/pawelmalak/flame/issues/64))
- Added option to set default prefix for search bar ([#65](https://github.com/pawelmalak/flame/issues/65))

### v1.5.0 (2021-06-24)
- Added ability to set custom CSS from settings ([#8](https://github.com/pawelmalak/flame/issues/8) and [#17](https://github.com/pawelmalak/flame/issues/17)) (experimental)
- Added option to upload custom icons ([#12](https://github.com/pawelmalak/flame/issues/12))
- Added option to open links in a new or the same tab ([#27](https://github.com/pawelmalak/flame/issues/27))
- Added Search bar with support for 3 search engines and 4 services ([#44](https://github.com/pawelmalak/flame/issues/44))
- Added option to hide applications and categories ([#48](https://github.com/pawelmalak/flame/issues/48))
- Improved Logger

### v1.4.0 (2021-06-18)
- Added more sorting options. User can now choose to sort apps and categories by name, creation time or to use custom order ([#13](https://github.com/pawelmalak/flame/issues/13))
- Added reordering functionality. User can now set custom order for apps and categories from their 'edit tables' ([#13](https://github.com/pawelmalak/flame/issues/13))
- Changed get all controllers for applications and categories to use case-insensitive ordering ([#36](https://github.com/pawelmalak/flame/issues/36))
- New apps will be placed correctly in the array depending on used sorting settings ([#37](https://github.com/pawelmalak/flame/issues/37))
- Added app version to settings with option to check for updates manually ([#38](https://github.com/pawelmalak/flame/issues/38))
- Added update check on app start ([#38](https://github.com/pawelmalak/flame/issues/38))
- Fixed bug with decimal input values in Safari browser ([#40](https://github.com/pawelmalak/flame/issues/40))

### v1.3.0 (2021-06-14)
- Added reverse proxy support ([#23](https://github.com/pawelmalak/flame/issues/23) and [#24](https://github.com/pawelmalak/flame/issues/24))
- Added support for more url formats ([#26](https://github.com/pawelmalak/flame/issues/26))
- Added ability to hide main header ([#28](https://github.com/pawelmalak/flame/issues/28))
- Fixed settings not being synchronized ([#29](https://github.com/pawelmalak/flame/issues/29))
- Added auto-refresh for greeting and date ([#34](https://github.com/pawelmalak/flame/issues/34))

### v1.2.0 (2021-06-10)
- Added simple check to the weather module settings to inform user if the api key is missing ([#2](https://github.com/pawelmalak/flame/issues/2))
- Added ability to set optional icons to the bookmarks ([#7](https://github.com/pawelmalak/flame/issues/7))
- Added option to pin new applications and categories to the homescreen by default ([#11](https://github.com/pawelmalak/flame/issues/11))
- Added background highlight while hovering over application card ([#15](https://github.com/pawelmalak/flame/issues/15))
- Created CRON job to clear old weather data from the database ([#16](https://github.com/pawelmalak/flame/issues/16))
- Added proxy for websocket instead of using hard coded host ([#18](https://github.com/pawelmalak/flame/issues/18))
- Fixed bug with overwriting opened tabs ([#20](https://github.com/pawelmalak/flame/issues/20))

### v1.1.0 (2021-06-09)
- Added custom favicon and changed page title ([#3](https://github.com/pawelmalak/flame/issues/3))
- Added functionality to set custom page title ([#3](https://github.com/pawelmalak/flame/issues/3))
- Changed messages on the homescreen when there are apps/bookmarks created but not pinned to the homescreen ([#4](https://github.com/pawelmalak/flame/issues/4))
- Added 'warnings' to apps and bookmarks forms about supported url formats ([#5](https://github.com/pawelmalak/flame/issues/5))

### v1.0.0 (2021-06-08)
Initial release of Flame - self-hosted startpage using Node.js on backend and React on frontend.
