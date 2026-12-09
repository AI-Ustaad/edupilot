# EduPilot

Multi-tenant School / College Management SaaS (Next.js 14 App Router, React 18,
TypeScript, Firebase Admin / Firestore + Auth, Stripe, Zod, Jest + ts-jest).
Every document is scoped by `tenantId` taken from the authenticated session —
never from the request body or URL for authorization.

## How to run

```bash
npm ci            # install dependencies (Node 20+)
cp .env.example .env.local   # fill in values; never commit real values
npm run dev       # http://localhost:3000
npm run build     # production build
npm run start     # serve the production build
```

## Environment variables (names only — see `.env.example`)

Copy `.env.example` to `.env.local` and fill in the values. Never print or
commit real values.

| Group | Variables |
|---|---|
| App | `NODE_ENV`, `NEXT_PUBLIC_APP_URL`, `NEXT_PUBLIC_BASE_URL`, `VERCEL_DEPLOYMENT_ID`, `VERCEL_REGION` |
| Firebase (client) | `NEXT_PUBLIC_FIREBASE_API_KEY`, `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN`, `NEXT_PUBLIC_FIREBASE_PROJECT_ID`, `NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET`, `NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID`, `NEXT_PUBLIC_FIREBASE_APP_ID` |
| Firebase (Admin SDK, server-side) | `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY`, `FIREBASE_STORAGE_BUCKET`, `FIRESTORE_EMULATOR_HOST` |
| Stripe | `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_STARTER_PRICE_ID`, `STRIPE_PROFESSIONAL_PRICE_ID`, `STRIPE_ENTERPRISE_PRICE_ID` |
| AI | `GEMINI_API_KEY`, `GEMINI_BASE`, `GEMINI_MODEL` |
| Email | `RESEND_API_KEY`, `SENDGRID_API_KEY`, `SENDGRID_FROM_EMAIL` |
| SMS / WhatsApp | `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_PHONE_NUMBER` |
| Rate limiting / queues | `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`, `QSTASH_TOKEN`, `QSTASH_CURRENT_SIGNING_KEY`, `QSTASH_NEXT_SIGNING_KEY` |
| Ops | `ADMIN_EMAIL`, `CRON_SECRET`, `CSP_REPORT_URI` |

Missing `STRIPE_WEBHOOK_SECRET` makes the Stripe webhook refuse events with
HTTP 503 (fail closed — there is no placeholder secret). Missing
`STRIPE_SECRET_KEY` throws only when the Stripe client is actually used, not
at import time.

## Tests, typecheck, lint

```bash
npm test              # jest (full suite)
npm run test:coverage # jest with coverage
npm run typecheck     # npx tsc --noEmit — must be 0 errors
npm run lint          # next lint — 0 errors (warnings are tracked, see below)
npm run lint:changed  # fail if a file changed vs `main` adds an `as any` cast
```

Quality gates: `tsc --noEmit` 0 errors, full jest suite 0 failures,
`npm run lint` 0 errors.

### The `any` rule

`@typescript-eslint/no-explicit-any` is `warn` in `.eslintrc.json`
(`@typescript-eslint/eslint-plugin` is a devDependency). Do not add new
`as any` casts anywhere; `npm run lint:changed` enforces that on changed
files. A pre-existing backlog of `: any` annotations remains in older files
and is being removed file-by-file as those files are touched — the rule will
be escalated to `error` for changed files (lint-staged or a CI diff check)
once that backlog is cleared.

## Layering rules (enforced)

```
route → service → repository → Firestore
```

- **Routes** (`app/api/**`) never import `@/lib/firebase-admin` and never
  query Firestore directly. Enforced by
  `__tests__/architecture/layering.test.ts` (explicit, shrinking allow-list
  for the few routes not yet migrated).
- **Services** use repositories (`repositories/*.repository.ts`) and their
  interfaces (`interfaces/I*.ts`). Do not add new `adminDb` calls in routes
  or services.
- **Reads never write business data.** A GET handler must not invent,
  backfill, or "self-heal" stored data. Data fixes go in explicit,
  dry-run-by-default migration scripts under `scripts/migrations/`.
- **Tenant isolation:** every query is scoped by the `tenantId` from the
  authenticated session/context.
- **Fail closed:** missing secret, missing config, unknown tenant, invalid
  signature → reject with a clear status. Never fall back to a placeholder
  that makes a check pass.
- **Logging:** use `logger` (`@/lib/logger/logger`) — never `console.log` in
  `app`, `lib`, `services`, `repositories`, `components`, or `hooks`.
  `lib/logger/logger.ts` is the single permitted console sink.
- **No hardcoded tenant facts:** no school name, city, email, tenantId,
  academic year, term, or class/section list as a literal in application
  logic. The academic year comes from `AcademicYearService` (stored current
  record, else derived from today's date); sections come from the tenant's
  published configuration. Neutral fallback is `"Your School"`.

## Repository layout

| Path | Contents |
|---|---|
| `app/` | Next.js App Router pages and `app/api/v1/` routes |
| `components/`, `hooks/` | UI components and client hooks |
| `lib/` | Shared utilities, auth, AI, events, logger |
| `services/` | Business logic (one service per domain) |
| `repositories/` | Firestore access (one repository per collection) |
| `interfaces/` | Repository/service interfaces |
| `types/`, `documents/`, `dto/`, `validators/` | Shared types and validation |
| `scripts/migrations/` | Explicit, dry-run-by-default data migrations |
| `scripts/` | Helper scripts; `scripts/lint-changed.sh` gates `as any` on diffs |
| `docs/` | Living docs (architecture, engineering, product, security, …) |
| `docs/archive/audits/` | Archived audit / report documents moved out of the repo root (T12) |
| `scripts/archive/` | Archived one-off build / audit helper scripts moved out of the root (T12) |
| `__tests__/` | Jest tests, including `__tests__/architecture/` layering tests |

Only `README.md`, `VERSION`, and config files live at the repo root.

## Security notes

- The repo is public. Never put secrets, real env values, real emails, or
  real student data in code, logs, tests, reports, or committed documents.
  Archived files were checked during the T12 move; only placeholder/example
  values were found (see the T12 report).
- Never deploy from a remediation branch; the owner deploys. Do not run
  migrations against production without explicit written owner approval.
