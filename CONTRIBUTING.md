# Contributing to Ignis

Thank you for your interest in contributing to **Ignis**! Bug reports, security improvements, documentation fixes, and focused pull requests are welcome.

## Before You Start

- Search existing issues and pull requests to avoid duplicates.
- Report security vulnerabilities privately per [`SECURITY.md`](SECURITY.md).
- Never include credentials, tokens, private IP addresses, or personal database exports in issues, pull requests, or commits.

## Local Development

Requirements: Node.js 22.12+ (Node 26 LTS recommended) and npm.

```bash
# Install server and client dependencies
npm ci
npm --prefix client ci

# Run backend unit and compatibility tests
npm test

# Typecheck and build the React/Vite frontend
npm --prefix client run typecheck
npm --prefix client run build

# Verify zero dependency vulnerabilities
npm audit --omit=dev --audit-level=low
npm --prefix client audit --audit-level=low
```

## Pull Request Guidelines

1. Fork the repository and create a focused topic branch from `main`.
2. Add or update unit tests in `test/` for any server-side behavior change.
3. Ensure `npm test`, `npm --prefix client run typecheck`, `npm --prefix client run build`, and `npm audit` all pass locally.
4. Preserve full backwards compatibility with existing Flame `db.sqlite`, `config.json`, `themes.json`, `flame.css`, and `.secret` data volumes unless explicitly discussing a breaking change.
5. Keep commits clean and present-tense (for example `feat: add keyboard shortcut for category filter`).

## License

By contributing, you agree that your contributions will be licensed under the MIT License in [`LICENSE`](LICENSE).
