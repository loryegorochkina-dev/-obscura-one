# OBSCURA ONE — Work Translator

Source release 007: the translator beta sources from `OBSCURA_ONE_TRANSLATOR_003.zip` now live at the repository root. Use branch `feature/one-translator-release-003` for test deployment. This is the private translator slice, with a public HTTPS page and an authenticated, allowlisted API. Payments, other suite applications, webhooks and S3 are disabled.

## Structure and commands

Requires Node 22.16+ within 22.x and npm. TypeScript is executed with Node's type stripping; there is no `dist/` build or frontend compilation.

```sh
npm ci --include=dev --ignore-scripts --no-audit --no-fund
npm run typecheck
npm test
npm audit --audit-level=high
```

- `src/`: HTTP server, Telegram HMAC/freshness/allowlist validation, translator and PostgreSQL quota store.
- `clients/work_translator_client.html`: mobile client, served at `/work-translator` (also `/` and `/apps`).
- `migrations/003_translator_beta_usage.sql`: separate beta metadata tables; draft/translation text is not stored in PostgreSQL.
- `scripts/migrate.ts`: explicit beta database initialization; `scripts/live-smoke.ts`: opt-in real LLM test.
- `tests/`: unit/HTTP fixtures, isolated PostgreSQL integration and optional browser checks.
- `evidence/`: historical 002/003 summaries and images plus current fixture browser results. See `VERIFICATION_007.json` for release-007 scope; none of these certify live deployment. Historical `.log` files stay in Git history via the original ZIP.
- `docs/archive/PACKAGE_MANIFEST_003.json` and `AUDIT_GEMINI_RU.md`: historical archive manifest and upstream audit. Their hashes/statuses describe the original package, not the current tree.

The committed lockfile is authoritative. CI installs from it without rewriting it and checks dependencies, TypeScript, unit/HTTP behavior, real isolated PostgreSQL, hosted startup and Docker build. No live AI calls or Render deployment are part of CI.

## Local beta startup

Copy `.env.example` to `.env` and privately supply a dedicated beta PostgreSQL URL, a test bot token, allowed Telegram user IDs and an LLM key. Never commit credentials. Apply migration 003 to that dedicated database only:

```sh
TMA_BETA_DB_INIT=1 npm run migrate:beta
npm start
```

For Render or Docker, supply environment variables directly and use `npm run start:hosted`. It requires `TMA_BETA_DB_INIT=1`, applies the idempotent migration and starts the same server. Missing configuration, unavailable database or missing schema stops startup; there is no in-memory fallback. `/healthz` is liveness; `/readyz` checks database/schema access and explicitly does not certify live LLM access.

## Render beta

Use the root `render.yaml` on the working branch. It selects a free native Node service, disables automatic deployment and creates no database or paid resources. Docker is an alternative deployment path with the same hosted startup command. See [DEPLOY_RU.md](DEPLOY_RU.md) for required settings, the release record and remaining acceptance steps.

The app verifies Telegram authentication before reading translation requests. Quotas persist in PostgreSQL; failed requests release successful-use quota and still count toward an attempt cap. The LLM transport rejects invalid or unavailable output without pseudo-translations. A model's self-audit is not independent evidence of translation quality. Live provider access, semantic quality, Render HTTPS and physical iPhone acceptance remain later stages.

## Additional checks

Against an explicitly dedicated **test** database:

```sh
TMA_RUN_PG_TEST=1 TEST_DATABASE_URL='postgresql://...' npm run test:postgres
```

This creates and removes a random isolated schema, checking concurrency, duplicate IDs, failed requests, restart persistence and user isolation. It never uses the application's `DATABASE_URL`.

Optional browser checks require Python Playwright and Chromium:

```sh
python tests/offline_browser.py
python tests/browser_acceptance.py
```

These use synthetic text and fixture Telegram/LLM/quota dependencies. They do not certify real Telegram or AI. Live AI testing is explicitly opt-in via `TMA_LIVE_SMOKE=1 npm run smoke:llm` and may incur provider charges; it is outside release 007.
