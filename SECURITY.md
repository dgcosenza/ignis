# Security Policy

Maintained by **Daniel G. Cosenza from FNX Labs**.

## Supported Versions

Only the latest release on `main` receives active security patches and dependency updates.

## Built-In Security Controls

- **Mandatory authentication secret:** Refuses to start if `PASSWORD` is unset and warns loudly on default passwords.
- **Docker secrets & `*_FILE` support:** Loads `/run/secrets/*`, `PASSWORD_FILE`, and `SECRET_FILE` prior to initialization without exposing secrets in environment inspection.
- **Strict mass-assignment allowlists:** Application, category, and bookmark controllers explicitly filter writable fields.
- **Zero-vulnerability dependency baseline:** Enforced in CI via `npm audit --audit-level=low` on both frontend and production server dependency trees, plus wall-clock native timers replacing `node-schedule`.
- **Content-Security-Policy & Helmet:** Strict script/frame/object directives enabled by default.
- **Automated scanning:** Every push and pull request runs Gitleaks secret scanning and GitHub CodeQL analysis for JavaScript/TypeScript.

## Reporting a Vulnerability

Please report security vulnerabilities privately via [GitHub Security Advisories](https://github.com/dgcosenza/ignis/security/advisories/new). Do not open public issues for undisclosed security flaws.

For vulnerabilities specific to the hardened container image packaging, open a private advisory on [`dgcosenza/ignis-docker`](https://github.com/dgcosenza/ignis-docker/security/advisories/new).
