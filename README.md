# Ignis

**Self-hosted startpage and categorized application dashboard**, forked from [`AlexStapleton/Flame-Revamped`](https://github.com/AlexStapleton/Flame-Revamped) (based on [`pawelmalak/flame`](https://github.com/pawelmalak/flame)) and maintained by **Daniel G. Cosenza from FNX Labs**.

[![CI](https://github.com/dgcosenza/ignis/actions/workflows/ci.yml/badge.svg)](https://github.com/dgcosenza/ignis/actions/workflows/ci.yml)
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
- **Optional Dashboard Login (`REQUIRE_LOGIN`):** Protect the entire dashboard, private APIs, uploaded icons, and live weather WebSocket behind a hardened login gate with `HttpOnly` `SameSite=Lax` cookies (`__Host-ignis_session` over HTTPS), server-side `jti` token revocation on logout, CSRF protection, constant-time password and optional username verification, and brute-force rate limiting.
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

Using Docker Compose with `PASSWORD_FILE` (recommended):

```yaml
services:
  ignis:
    image: dgcosenza/ignis:latest
    container_name: ignis
    restart: unless-stopped
    security_opt:
      - no-new-privileges:true
    environment:
      - PASSWORD_FILE=/run/secrets/password
    secrets:
      - password
    volumes:
      - ./data:/app/data
    ports:
      - "5005:5005"

secrets:
  password:
    file: ./secrets/password
```

---

## Authentication

Ignis requires a non-empty password on startup to protect administrative routes (`/api/apps`, `/api/app-categories`, `/api/bookmarks`, `/api/categories`, `/api/config`, `/api/backup`).

Provide the password using any of the following methods (highest precedence first):

1. `PASSWORD_FILE=/path/to/secret` (e.g., `/run/secrets/password`)
2. Docker secret mounted at `/run/secrets/password`
3. `PASSWORD` environment variable

Optionally require a username alongside the password using `USERNAME`, `USERNAME_FILE`, or `/run/secrets/username`. Both password and username checks use constant-time SHA-256 digest comparisons.

### Full Dashboard Login (`REQUIRE_LOGIN`)

By default, visitors can view public pinned items without signing in (100% backwards-compatible with existing Flame and Ignis setups). To require authentication before viewing any dashboard content:

- Set `REQUIRE_LOGIN=true` (or `1`) in your environment to enforce login server-side and lock the setting, or
- Enable **Require login to view dashboard** under **Settings -> General -> Security** when `REQUIRE_LOGIN` is unset.

When dashboard login is enabled:

- All private APIs (`/api/apps`, `/api/apps/status`, `/api/app-categories`, `/api/categories`, `/api/bookmarks`, `/api/config`, `/api/weather`, `/api/pihole`, `/api/calendar`, `/api/queries`, `/api/themes`, `/api/backup`, `/api/icons`, `/api/version`, `/api/changelog`), `/uploads/*`, and WebSocket upgrades (`/socket`) fail closed with `401 Unauthorized` unless authenticated.
- `GET /health` remains unauthenticated so container healthchecks continue reporting `healthy`, and `GET /api/auth/session` returns HTTP `200` with non-sensitive display metadata (`authenticated`, `requireLogin`, `usernameRequired`, `customTitle`, `theme`).
- Browser sessions use `HttpOnly; SameSite=Lax; Path=/` cookies (`__Host-ignis_session` with `Secure` over HTTPS / `X-Forwarded-Proto: https`, and `ignis_session` on plain HTTP localhost/dev) instead of `localStorage`. `Authorization: Bearer <token>` and `Authorization-Flame: Bearer <token>` remain supported for API and CLI clients.
- `POST /api/auth/logout` clears the session cookie and revokes the token `jti` server-side so replayed cookies or tokens return `401`.
- Login endpoints (`POST /api/auth/login` and `POST /api/auth`) enforce brute-force rate limiting (5 failed attempts per client IP per 15 minutes, returning `429` with `Retry-After`), and cookie-authenticated mutations enforce same-origin CSRF validation (`Origin`/`Referer` host match or `X-Requested-With: ignis`).

JWT signing keys are loaded from `SECRET_FILE`, `/run/secrets/secret`, `SECRET` (when not `CHANGE_ME`), or persisted automatically in `data/.secret` (`0600`). Existing Flame-Revamped `data/secret.key` files are automatically detected and preserved.

---

## Configuration & Environment Variables

| Variable | Default | Description |
| --- | --- | --- |
| `PORT` | `5005` | HTTP listening port |
| `NODE_ENV` | `production` | Runtime environment (`production` or `development`) |
| `PASSWORD` | *(required)* | Admin password (or supply via `PASSWORD_FILE` / `/run/secrets/password`) |
| `PASSWORD_FILE` | *(unset)* | Path to a file containing the admin password |
| `USERNAME` | *(unset)* | Optional admin username; when set, login requires matching username + password |
| `USERNAME_FILE` | *(unset)* | Path to a file containing the optional admin username |
| `REQUIRE_LOGIN` | *(unset)* | Set to `true`/`1` to require login for the entire dashboard (locks Settings toggle), `false`/`0` to disable, or leave unset to control via `config.json` (defaults to `false`) |
| `SHOW_APP_STATUS` | *(unset)* | Set to `true`/`1` or `false`/`0` to enforce live status + ping latency display on application tiles (locks Settings toggle), or leave unset to control via **Settings -> General -> Apps** (defaults to `true`) |
| `STATUS_CHECK_INTERVAL_SEC` | *(unset)* | Override server-side HTTP status check interval in seconds (clamped `15` to `3600`, locks Settings input), or leave unset to control via `config.json` (defaults to `60`) |
| `SECRET` | *(auto-generated)* | JWT signing secret (auto-persisted in `data/.secret` if unset or `CHANGE_ME`) |
| `SECRET_FILE` | *(unset)* | Path to a file containing the JWT signing secret |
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
