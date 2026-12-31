# Ignis

**Self-hosted startpage and categorized application dashboard**, forked from [`AlexStapleton/Flame-Revamped`](https://github.com/AlexStapleton/Flame-Revamped) (based on [`pawelmalak/flame`](https://github.com/pawelmalak/flame)) and maintained by **Daniel G. Cosenza from FNX Labs**.

[![CI](https://github.com/dgcosenza/ignis/actions/workflows/ci.yml/badge.svg)](https://github.com/dgcosenza/ignis/actions/workflows/ci.yml)
[![OpenSSF Best Practices](https://www.bestpractices.dev/projects/18974/badge)](https://www.bestpractices.dev/projects/18974)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Container Image](https://img.shields.io/badge/Docker-dgcosenza%2Fignis-2496ED?logo=docker&logoColor=white)](https://github.com/dgcosenza/ignis-docker)

---

## Highlights

- **Categorized Applications:** Organize services into ordered, pinnable, visibility-aware application categories (`AppCategory`) with dedicated headers, drag-and-drop management, full search matching, and JSON backup/restore support.
- **Live Online/Offline Status & Ping Latency:** Server-side HTTP probe engine with `HEAD` + automatic `405`/`501` minimal `GET` fallback (supporting CasaOS, Proxmox VE, Plex, Stirling-PDF, and auth-gated services), bounded concurrency, single-flight caching, visibility-aware polling, WCAG AA+ status pills, and monospace millisecond latency on every application tile (`GET /api/apps/status`, `POST /api/apps/status/refresh`).
- **Uniform Dynamic Tile Grid:** Responsive CSS grid paired with a `ResizeObserver` height synchronizer ensures every application card maintains a uniform height across rows and breakpoints without layout jitter.
- **Built-In Midnight Dark Theme (`ignis-midnight`):** Ships out of the box with a refined deep-slate midnight palette (`#0B1020` canvas, `#121A2F` elevated surfaces, `#60A5FA` accents) plus theme-adaptive CSS variables so all 17 built-in and custom themes render cleanly.
- **100% Drop-In Flame Compatibility:** Seamlessly upgrades existing Flame and Flame-Revamped installations with zero manual migration:
  - Preserves `data/db.sqlite` (automatic idempotent schema migration `10_app-categories`), `data/config.json`, `data/themes.json`, `data/customQueries.json`, and `data/flame.css`.
  - Reads both legacy `data/.secret` and `data/secret.key` (creating `data/.secret` with mode `0600` on fresh installs).
  - Supports `PASSWORD`, `PASSWORD_FILE`, `SECRET`, `SECRET_FILE`, and `/run/secrets/*` Docker secrets before startup validation.
  - Accepts existing Flame JSON backups (`flameBackup: true`) and Docker/Kubernetes `flame.*` auto-discovery labels.
- **Optional Dashboard Login (`REQUIRE_LOGIN`):** Protect the entire dashboard, private APIs, uploaded icons, and live weather WebSocket behind a unified Mission Control style login screen with username or email sign-in (`USERNAME` / `LOGIN_EMAIL` / editable alias), selectable session duration (`1d / 7d / 14d / 30d`, default `7d`), native OpenSSL RFC 9106 Argon2id (`PASSWORD_HASH_FILE` / `PASSWORD_HASH`), optional WebAuthn Passkeys (Conditional UI autofill + Signal API sync), optional RFC 6238 2FA TOTP (AES-256-GCM encrypted at rest, local SVG QR code, 8 single-use recovery codes, atomic replay protection, 5-attempt lockout), `HttpOnly` `SameSite=Lax` cookies (`__Host-ignis_session` over HTTPS), restart-persistent SQLite WAL `jti` revocation and IPv4 + IPv6 `/64` rate limiting, and strict `Sec-Fetch-Site` + `Origin`/`Referer` CSRF protection.
- **Security-First Engineering:**
  - Strict field allowlists on application, category, and bookmark controllers to prevent mass assignment.
  - Native wall-clock-aligned timers replacing `node-schedule` (zero vulnerable transitive cron dependencies).
  - Helmet security headers, strict CSP defaults, rate-limited auth, guest-isolated widgets (weather, Pi-hole, calendar), and **0 npm audit vulnerabilities**.
- **Built-In Brand Icons:** Ships with crisp fire-flame `favicon.ico` and Apple Touch icons (`57x57` through `180x180`) directly in the compiled frontend bundle.

---

## Quick Start (Hardened Container Image)

Production-ready, rootless, multi-arch (`linux/amd64`, `linux/arm64`), Cosign-signed, SBOM + SLSA Level 3 container images are published daily by [`dgcosenza/ignis-docker`](https://github.com/dgcosenza/ignis-docker) across Docker Hub, GitHub Container Registry, and GitLab Container Registry:

```bash
docker run -d \
  --name ignis \
  -p 5005:5005 \
  -e PASSWORD="replace-with-strong-password" \
  -v ignis_data:/app/data \
  dgcosenza/ignis:latest
```

Using Docker Compose with zero-plaintext `PASSWORD_HASH_FILE` (recommended):

```bash
# Generate an RFC 9106 Argon2id PHC hash without echoing or passing password on CLI args:
docker run --rm -i dgcosenza/ignis:latest node /app/utils/hashPassword.js > ./secrets/password_hash
chmod 600 ./secrets/password_hash
```

```yaml
services:
  ignis:
    image: dgcosenza/ignis:latest
    container_name: ignis
    restart: unless-stopped
    security_opt:
      - no-new-privileges:true
    environment:
      - PASSWORD_HASH_FILE=/run/secrets/password_hash
      - REQUIRE_LOGIN=true
      # Optional login screen branding:
      # - AUTH_TITLE=Ignis
      # - AUTH_SUBTITLE=Self-Hosted Startpage
    secrets:
      - password_hash
    volumes:
      - ./data:/app/data
    ports:
      - "5005:5005"

secrets:
  password_hash:
    file: ./secrets/password_hash
```

---

## Authentication

Ignis requires admin authentication credentials on startup to protect administrative routes (`/api/apps`, `/api/app-categories`, `/api/bookmarks`, `/api/categories`, `/api/config`, `/api/backup`).

Authentication runs exclusively on **Node.js native OpenSSL RFC 9106 Argon2id** (`crypto.argon2('argon2id', ...)`, defaults: `m=65536` KiB / 64 MiB, `t=4` passes, `p=1`, 16-byte CSPRNG salt, 32-byte tag) with **zero external npm dependencies**:

1. `PASSWORD_HASH_FILE=/path/to/hash` (e.g., `/run/secrets/password_hash`) - **recommended**, zero plaintext password in container env or disk
2. Docker secret mounted at `/run/secrets/password_hash`
3. `PASSWORD_HASH` environment variable (PHC `$argon2id$v=19$m=...,t=...,p=...$...$...` string)
4. Legacy fallback: `PASSWORD_FILE`, `/run/secrets/password`, or `PASSWORD` (hashed once into memory with Argon2id + CSPRNG salt at startup and immediately cleared from `process.env`)

Generate a PHC Argon2id hash locally or in a container using `node utils/hashPassword.js` (reads safely from TTY with hidden input or piped stdin).

- **Anti-DoS Concurrency Semaphore:** Concurrent Argon2id verifications are bounded by `ARGON2_MAX_CONCURRENCY` (default `2`, clamped `1..8`, keeping peak memory bounded to `128 MiB` in a `256 MiB` container) with a 16-slot waiter queue returning `503 Service Unavailable` + `Retry-After: 2` under saturation.
- **Anti-Timing Oracle:** Optional username checks (`USERNAME`, `USERNAME_FILE`, or `/run/secrets/username`) use constant-time SHA-256 comparison, and failed usernames, empty passwords, or passwords exceeding 256 bytes always execute a full dummy Argon2id verification (`m=65536,t=4,p=1`) to eliminate username enumeration by response latency.

### Full Dashboard Login (`REQUIRE_LOGIN`)

By default, visitors can view public pinned items without signing in (100% backwards-compatible with existing Flame and Ignis setups). To require authentication before viewing any dashboard content:

- Set `REQUIRE_LOGIN=true` (or `1`) in your environment to enforce login server-side and lock the setting, or
- Enable **Require login to view dashboard** under **Settings -> General -> Security** when `REQUIRE_LOGIN` is unset.

When dashboard login is enabled:

- All private APIs (`/api/apps`, `/api/apps/status`, `/api/app-categories`, `/api/categories`, `/api/bookmarks`, `/api/config`, `/api/weather`, `/api/pihole`, `/api/calendar`, `/api/queries`, `/api/themes`, `/api/backup`, `/api/icons`, `/api/version`, `/api/changelog`), `/uploads/*`, and WebSocket upgrades (`/socket`) fail closed with `401 Unauthorized` unless authenticated.
- `GET /health` remains unauthenticated so container healthchecks continue reporting `healthy`, and `GET /api/auth/session` returns HTTP `200` with non-sensitive display metadata (`authenticated`, `requireLogin`, `usernameRequired`, `customTitle`, `theme`).
- Browser sessions use `HttpOnly; SameSite=Lax; Path=/` cookies (`__Host-ignis_session` with `Secure` over HTTPS / `X-Forwarded-Proto: https`, and `ignis_session` on plain HTTP localhost/dev) instead of `localStorage`. `Authorization: Bearer <token>` and `Authorization-Flame: Bearer <token>` remain supported for API and CLI clients.
- `POST /api/auth/logout` clears the session cookie and persists the revoked token `jti` into SQLite WAL (`auth_revoked_sessions`, auto-pruning expired entries) so replayed cookies or tokens return `401` even across container restarts.
- Login endpoints (`POST /api/auth/login` and `POST /api/auth`) enforce persistent SQLite WAL brute-force rate limiting (5 failed attempts per IPv4 address or IPv6 `/64` prefix per 15 minutes, surviving container restarts, returning `429` with `Retry-After`, strictly honoring `TRUST_PROXY`).
- Strict Fetch Metadata + Origin CSRF protection rejects `Sec-Fetch-Site: cross-site`/`same-site` and untrusted `Origin`/`Referer` headers with `403` on `/api/auth/login`, `/api/auth/logout`, WebSocket upgrades, and all cookie-authenticated mutations while preserving `Authorization: Bearer` API clients.

JWT signing keys are loaded from `SESSION_SECRET_FILE`, `/run/secrets/session_secret`, `SESSION_SECRET`, `SECRET_FILE`, `/run/secrets/secret`, `SECRET` (when not `CHANGE_ME`), or persisted automatically in `data/.secret` (`0600`). Existing Flame-Revamped `data/secret.key` files are automatically detected and preserved.

---

## Configuration & Environment Variables

| Variable | Default | Description |
| --- | --- | --- |
| `PORT` | `5005` | HTTP listening port |
| `NODE_ENV` | `production` | Runtime environment (`production` or `development`) |
| `PASSWORD_HASH_FILE` | *(recommended)* | Path to a file containing an RFC 9106 Argon2id PHC hash (takes precedence over `PASSWORD` / `PASSWORD_FILE`) |
| `PASSWORD_HASH` | *(unset)* | RFC 9106 Argon2id PHC hash (`$argon2id$v=19$m=...,t=...,p=...$...$...`); takes precedence over `PASSWORD` / `PASSWORD_FILE` |
| `PASSWORD` | *(legacy)* | Legacy plaintext admin password (hashed once with Argon2id on startup and cleared from `process.env`) |
| `PASSWORD_FILE` | *(legacy)* | Path to a file containing the legacy plaintext admin password |
| `ARGON2_MAX_CONCURRENCY` | `2` | Max concurrent Argon2id verifications (clamped `1..8`; prevents OOM under brute-force floods) |
| `USERNAME` | *(unset)* | Optional admin username; when set, login requires matching username or configured email + password |
| `USERNAME_FILE` | *(unset)* | Path to a file containing the optional admin username |
| `LOGIN_EMAIL` | *(unset)* | Optional login email alias (`IGNIS_EMAIL` also supported; editable in Settings -> About -> Account Security) |
| `IGNIS_WEBAUTHN_RP_ID` | *(auto)* | Optional WebAuthn Passkey Relying Party domain override (derived automatically from sanitized request `X-Forwarded-Host` / `Host` when unset) |
| `IGNIS_WEBAUTHN_ORIGIN` | *(auto)* | Optional comma-separated WebAuthn allowed origin override (derived automatically from sanitized request host + `https://` when unset) |
| `AUTH_TITLE` | `Ignis` | Optional login page and browser tab title branding (`LOGIN_TITLE` alias also supported; falls back to `config.customTitle` or `Ignis`) |
| `AUTH_SUBTITLE` | `Self-Hosted Startpage` | Optional login page subtitle branding (`LOGIN_SUBTITLE` alias also supported) |
| `REQUIRE_LOGIN` | *(unset)* | Set to `true`/`1` to require login for the entire dashboard (locks Settings toggle), `false`/`0` to disable, or leave unset to control via `config.json` (defaults to `false`) |
| `SHOW_APP_STATUS` | *(unset)* | Set to `true`/`1` or `false`/`0` to enforce live status + ping latency display on application tiles (locks Settings toggle), or leave unset to control via **Settings -> General -> Apps** (defaults to `true`) |
| `STATUS_CHECK_INTERVAL_SEC` | *(unset)* | Override server-side HTTP status check interval in seconds (clamped `15` to `3600`, locks Settings input), or leave unset to control via `config.json` (defaults to `60`) |
| `SESSION_SECRET` | *(unset)* | Optional dedicated JWT signing secret decoupled from `SECRET` and password credentials |
| `SESSION_SECRET_FILE` | *(unset)* | Path to a file containing the dedicated JWT signing secret |
| `SECRET` | *(auto-generated)* | JWT signing secret fallback (auto-persisted in `data/.secret` if unset or `CHANGE_ME`) |
| `SECRET_FILE` | *(unset)* | Path to a file containing the JWT signing secret fallback |
| `TRUST_PROXY` | `false` | Reverse-proxy hop count (e.g., `1` behind Nginx/Traefik) for accurate rate limiting, HTTPS cookie detection, and access logs |
| `CSP` | *(enabled)* | Set to `off` only if custom CSS requires disabling the default Content-Security-Policy |

---

## Building from Source

```bash
git clone https://github.com/dgcosenza/ignis.git
cd ignis

# Build frontend
npm --prefix client ci
npm --prefix client run typecheck
npm --prefix client run build

# Install server dependencies and run tests
npm ci
npm test

# Start server (requires PASSWORD or PASSWORD_FILE)
cp -r client/dist public
PASSWORD="replace-with-strong-password" NODE_ENV=production npm start
```

---

## Supporting Ignis (100% Free & Open Source)

Ignis is 100% free and open source under the MIT License (donation-only, no software sales or paid tiers), maintained by **Daniel G. Cosenza from FNX Labs** (IT Professional • SysAdmin • SRE • DevSecOps • Containers • Geek • Retro Gamer, [fnxlabs.net.ar](https://www.fnxlabs.net.ar/)). Pre-built, rootless, multi-arch (`linux/amd64`, `linux/arm64`), Cosign-signed, SBOM + SLSA Level 3 hardened container images (`dgcosenza/ignis`) are published daily by [`dgcosenza/ignis-docker`](https://github.com/dgcosenza/ignis-docker) across [Docker Hub](https://hub.docker.com/r/dgcosenza/ignis), [GitHub Container Registry (GHCR)](https://github.com/dgcosenza/ignis-docker/pkgs/container/ignis), and [GitLab Container Registry](https://gitlab.com/dgcosenza/containers/container_registry), and indexed in the [FNX Labs Container Catalog](https://dgcosenza.github.io/).

Support ongoing development and daily CI maintenance with voluntary donations:

- **Patreon:** [patreon.com/c/dgcosenza](https://www.patreon.com/c/dgcosenza)
- **PayPal.Me:** [paypal.me/dgcosenza](https://www.paypal.me/dgcosenza)
- **Ko-fi (PayPal / Card):** [ko-fi.com/dgcosenza](https://ko-fi.com/dgcosenza) (one-time tips or monthly support)
- **Crypto (BNB Smart Chain - BEP20 ONLY):** `USDC, USDT, BTC (BTCB), ADA` to `0x4B8b80F6718B3Fdf7a20B3F7884701877093EC51` (BNB Smart Chain (BEP20) ONLY. Need a native BTC or native ADA address? Request via [support@fnxlabs.net.ar](mailto:support@fnxlabs.net.ar).)
- **Support overview:** [dgcosenza.github.io/#support](https://dgcosenza.github.io/#support)

See [SUPPORT.md](SUPPORT.md) for full donation and community support channels, and [danielcosenza.com](https://danielcosenza.com/) for open-source documentation and engineering notes.

---

## Upstream Lineage & License

Ignis is licensed under the [MIT License](LICENSE).

- Original **Flame** created by [Paweł Malak](https://github.com/pawelmalak/flame) (MIT).
- **Flame-Revamped** maintained by [Alex Stapleton](https://github.com/AlexStapleton/Flame-Revamped) (MIT).
- **Ignis** fork, categorized application groups, uniform tile layout, Midnight theme, and security hardening maintained by **Daniel G. Cosenza from FNX Labs**.

See [`THIRD-PARTY-NOTICES.md`](THIRD-PARTY-NOTICES.md) for complete attribution.
