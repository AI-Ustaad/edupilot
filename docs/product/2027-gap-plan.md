# EduPilot — 2027 Product Gap Plan (T13, plan only)

- **Status:** PLAN ONLY — no code was written or changed in this pass.
- **Branch:** `fix/phase3-remediation` (T13 commit, after T1–T12)
- **Baseline audited:** `fee5fbf` (2026-12-09), as remediated through T12.
- **Method:** every gap below was checked against the code on this branch
  (`grep` / read) before sizing. Each item states whether the gap was
  **CONFIRMED** in code (with file references), **PARTIALLY CONFIRMED**, or
  **UNKNOWN** (could not be verified from code alone, with how to verify).
  Where the task's premise did not match the code, the plan says so and
  re-scopes the work to what the code actually shows. Do not treat a
  premise correction as the gap being closed.
- **Sizing:** S = days, M = 1–3 weeks, L = 1 month+. Sizes assume one
  engineer who knows the codebase; add 50% if the work is done by someone
  new to the repo. Dependencies and risks are per item.
- **Secrets:** this document names environment variables only, never values.

---

## 0. Verification summary

| # | Gap | Verdict |
|---|-----|---------|
| 1 | 1BILL / Raast QR fee collection | CONFIRMED absent |
| 2 | Offline-first / PWA | PARTIALLY CONFIRMED — manifest file exists but is dead; no live service worker |
| 3 | WhatsApp-native workflows | CONFIRMED — WhatsApp is a stub; no inbound path |
| 4 | AI feature repair | MIXED — Generate buttons exist on the AI pages; the real defects are elsewhere (see §4) |
| 5 | Analytics/Billing counters vs Dashboard | CONFIRMED divergent, incl. hardcoded fallbacks |
| 6 | Audit-log timestamps / user names ("N/A") | CONFIRMED root cause (names never stored); timestamp "N/A" only for legacy/malformed rows |
| 7 | Seeded realistic QA tenant | CONFIRMED absent |

---

## 1. 1BILL / Raast QR fee collection — Size: M

### Verification: CONFIRMED absent

- `lib/payments/` contains exactly four modules: `jazzcash.ts` (178 lines),
  `easypaisa.ts` (211 lines), `gateway-config.ts` (66 lines),
  `notify-channels.ts` (26 lines). No other gateway module exists.
- `grep -rniE "1bill|raast"` across `app lib services components` returns
  zero hits. `.env.example` has no 1BILL/Raast entries.
- What exists today is **hosted-checkout (page redirection) only**:
  - `lib/payments/jazzcash.ts:2` — "JazzCash hosted-checkout (page
    redirection) integration"; `jazzcash.ts:104` builds signed form fields
    POSTed to the JazzCash checkout URL.
  - `lib/payments/easypaisa.ts:2` — "Easypaisa (Easypay merchant services)
    hosted-checkout integration"; form POST to `/easypay/Index.jsf`
    (`easypaisa.ts:17`).
  - Callback verification routes exist for both:
    `app/api/v1/payments/callback/jazzcash/`,
    `app/api/v1/payments/callback/easypaisa/`; Easypaisa verifies the
    callback amount against the initiated transaction and rejects mismatches
    (`easypaisa.ts:173-193`).
  - `lib/payments/gateway-config.ts:7-9` wires the two gateways and the
    `PaymentGateway` type in `documents/PaymentTransactionDocument.ts`.
- What 1BILL/Raast would add (not present today): a **bank-transfer / QR
  rail**. 1BILL is a bill-payment aggregator (parent pays from any bank app
  against a bill reference); Raast QR is an instant-payment QR the parent
  scans in any banking app. Neither is a hosted redirect — both need an
  invoice/reference issued by EduPilot, a status check (poll or webhook),
  and reconciliation against the fee ledger. That is a different
  integration shape from the two existing gateways, not a copy-paste of one.

### Scope

1. **S — Discovery / commercial first.** Confirm with the owner: which
   aggregator or bank provides 1BILL onboarding for the school, and whether
   Raast QR goes through the same provider or a direct bank merchant
   account. Get sandbox credentials and the provider's status-check API
   contract. (Owner decision; blocks everything below.)
2. **M — Build.** New `lib/payments/raast.ts` (+ `onebill.ts` if a separate
   aggregator) following the existing gateway pattern: config from env
   (names only, e.g. `RAAST_MERCHANT_ID`, `ONEBILL_API_KEY`), signed
   reference issuance per fee invoice, QR payload generation, a callback /
   status-poll endpoint under `app/api/v1/payments/callback/`, amount and
   reference verification against the initiated transaction (mirror the
   Easypaisa mismatch-reject rule, `easypaisa.ts:173-193`), and reuse of the
   existing fee-ledger write path so a Raast/1BILL payment lands in the same
   ledger as JazzCash/Easypaisa. Extend `PaymentGateway` and
   `gateway-config.ts`; add the gateway to the admin payments-config UI.
3. **S — QA.** Sandbox end-to-end: issue reference → pay in sandbox →
   callback → ledger shows PAID; mismatch-amount and duplicate-callback
   cases; idempotency (same reference paid twice credits once).

### Dependencies

- Owner: provider/aggregator choice + sandbox merchant account (same
  blocker class as the T3 note: payment-provider availability for
  Pakistan-based entities — confirm before building).
- Existing fee-ledger write path and `PaymentTransactionDocument` (must not
  fork a second ledger).
- T9 CSRF/origin-check exemptions: the new callback route must be exempt
  like the existing gateway callbacks (signed webhook), not like an
  authenticated mutation.

### Risks

- **Reconciliation drift:** QR/bank payments settle outside the redirect
  flow; without a status-poll job, a paid invoice can sit "pending"
  indefinitely. Mitigate with a scheduled reconciliation check.
- **Duplicate credit:** bank retries / duplicate callbacks must be
  idempotent on the bill reference.
- **Fraud surface:** a forged callback that credits fees. Mitigate by
  verifying signature + amount + reference server-side, never trusting the
  callback body alone (same rule as T3).
- **Scope creep:** 1BILL and Raast QR are two rails; do not promise both in
  one release unless the same provider covers both.

---

## 2. Offline-first / PWA — Size: M

### Verification: PARTIALLY CONFIRMED — the task premise needs correction

The task states "no manifest or service worker today". The code shows a
**dead PWA scaffold, not an absent one**:

- `public/manifest.json` EXISTS (name "EduPilot SaaS", `display:
  "standalone"`, 8 icon entries under `/icons/icon-*.png`).
- But it is **not linked anywhere**: `app/layout.tsx` contains no
  `manifest` metadata, no `themeColor`, no Apple touch-icon links.
- The icons it references **do not exist**: there is no `public/icons/`
  directory (only `public/icon.png`, `adaptive-icon.png`, `splash.png`,
  `background.png` at top level).
- `next-pwa` `^5.6.0` is in `package.json:40`, but it is **not wired in**:
  `next.config.js` ends with `module.exports =
  withNextIntl(nextConfig)` — no `withPWA` wrapper anywhere.
- There is **no live service worker**: only `public/sw.js.disabled`
  (a stale generated Workbox bundle, precaching build chunks) plus
  `public/workbox-4754cb34.js`. Nothing registers a worker at runtime
  (no `serviceWorker.register` call in `app`/`components`/`lib`).
- Net effect, confirmed: the app is **not installable, has no offline
  capability, and no background sync**. The gap is real; the fix is
  "finish and repair the scaffold", not "start from zero".

### Scope

1. **S — Repair the manifest.** Link it from the root layout metadata,
   generate the `/icons/icon-*.png` sizes the manifest declares (or shrink
   the manifest to the icons that exist), set `theme_color` /
   `background_color` to the brand values, add Apple touch icons. Delete
   the stale `sw.js.disabled` / `workbox-*.js` build artifacts from
   `public/` (they are build output, not source).
2. **S — Wire the service worker.** Re-enable `next-pwa` in
   `next.config.js` (or replace with a hand-written Workbox setup if the
   team prefers explicit control), with a runtime caching strategy scoped
   to safe GETs: static assets + `/_next/data` stale-while-revalidate,
   API GETs network-first with a short cache, **never cache auth or
   mutation responses**. Verify the worker actually registers in a
   production build.
3. **M — Offline-first data (the real work).** Pick the offline surface
   deliberately — the highest-value slice is **attendance marking**
   (teachers mark in classrooms with poor connectivity) plus read-only
   dashboard/class lists. This needs: an outbox queue for mutations
   (attendance, marks) with conflict handling on reconnect, a local cache
   (IndexedDB) of the class roster for the current day, and a visible
   online/offline indicator with "N changes pending sync". Do **not**
   attempt full offline for fees/payments in the first release (money
   movement must not be queued blindly).

### Dependencies

- Production-build verification (service workers do not run in `next dev`
  the same way); Vercel deployment to test installability.
- Attendance/marks write APIs must be idempotent before an outbox can
  safely retry (check the attendance upsert path first).
- T9 CSP: the worker script and precache origins must be allowed by the
  (currently report-only) CSP before it is flipped to enforcing.

### Risks

- **Stale-data confusion:** a teacher seeing yesterday's roster offline
  and marking against it. Mitigate with explicit "last synced at" stamps
  and a hard freshness limit for offline rosters.
- **Double-marking on reconnect:** outbox retries must be idempotent or a
  flaky connection double-submits attendance.
- **Cache poisoning during deploys:** precached chunks from an old build
  serving a new API shape. Mitigate with Workbox revision hashing (the
  default) and a cache-bust on major releases.
- **Scope creep:** "offline-first" can swallow the roadmap. Ship
  installability + offline attendance first; treat the rest as follow-ups.

---

## 3. WhatsApp-native workflows — Size: L

### Verification: CONFIRMED

- WhatsApp today is **reminders only, and even that is a stub**:
  `lib/payments/notify-channels.ts:2` — "SMS / WhatsApp reminder channels
  — STUBBED, not built (feature #3 … deferred until after sales)";
  `sendWhatsAppReminder` (`notify-channels.ts:24-25`) returns
  `{ sent: false, reason: "WhatsApp provider not connected (stub —
  deferred until after sales)" }`. `services/payment-reminder.service.ts`
  counts these as `whatsappSkipped` (`:30-32, :144-153`).
- There is **no inbound WhatsApp path**: no webhook route under
  `app/api/` for WhatsApp, no `wa.me` / WhatsApp Graph API / Meta
  WhatsApp client anywhere in `app lib services` (only the stub and the
  fee-reminder cron/job routes reference the word).
- There is **no WhatsApp entry surface**: zero `whatsapp` hits in
  `app/(protected)/attendance/page.tsx` and
  `app/(protected)/marks/page.tsx`.
- Adjacent capability that exists: `lib/notifications.ts` has a Twilio
  client (`TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`,
  `TWILIO_PHONE_NUMBER`) used for **SMS only** (`:31-40`); it is not
  wired to WhatsApp and Twilio WhatsApp is a different sender/channel.
- So "attendance/marks entry via WhatsApp" is a greenfield workflow, not
  a repair.

### Scope

1. **S — Provider decision (owner).** Meta WhatsApp Business API
   (direct, via a BSP, or via Twilio WhatsApp) vs. staying with SMS.
   Costed per conversation; needs a verified business number, approved
   message templates (utility vs. marketing categories), and opt-in
   handling for parents/teachers. This is a **commercial decision first**,
   same deferred-until-after-sales logic as the reminder stub.
2. **M — Outbound (extend the existing stub).** Replace
   `sendWhatsAppReminder` with a real provider send; keep the
   `ChannelResult` contract; fee reminders, attendance alerts and
   marks-published notices go through it. Template approval and
   per-tenant sender config in the admin payments/settings area.
3. **L — Inbound workflows (the actual gap).** A webhook receiver
   (`app/api/v1/whatsapp/webhook/`) with signature verification (fail
   closed, T3 rule), session/state machine per sender, and two flows:
   - **Attendance entry:** teacher sends class + date, receives the roster
     as an interactive list, replies present/absent per student (or
     "all present except …"), EduPilot writes via the existing attendance
     service (same validation, same tenant scoping — the sender's phone
     must map to exactly one teacher in exactly one tenant).
   - **Marks entry:** teacher sends class/subject/term, receives a
     prompted entry flow, values validated by the same validators as the
     web Marks Entry page, written through `MarksService` (never a
     parallel write path).
   Both flows need idempotency (a resent message must not double-write),
   an audit trail (same `AuditService` as web writes), and a "confirm
   before save" step.

### Dependencies

- Owner: WhatsApp Business provider + number + template approvals +
   budget (per-conversation pricing).
- Phone-number identity mapping: teachers'/parents' mobile numbers must
  be verified against the tenant directory before any write is accepted
  (a phone number is the credential here — treat it as such).
- Attendance/marks services must expose idempotent upserts usable from a
  non-web caller.
- T9: the webhook is a signed external callback — exempt from the origin
  check, verify the provider signature instead.

### Risks

- **Impersonation:** anyone with a teacher's phone number (SIM swap,
  shared phone) can submit marks. Mitigate with a PIN/OTP step for
  write flows and by never accepting a first-time sender without
  verification.
- **Ambiguous input:** free-text attendance/marks are error-prone;
  interactive list messages (or strict formats with echo-back
  confirmation) are required, not raw text parsing.
- **Template rejection / account ban:** Meta bans numbers that send
  unapproved or spammy templates. Keep outbound strictly transactional.
- **Cost surprise:** per-conversation pricing scales with every
  parent/teacher interaction; budget before launch.

---

## 4. AI feature repair — Size: M

### Verification: MIXED — the task premise is partly wrong; the real defects are narrower and different

**What the task claims vs. what the code shows:**

| Task claim | Code evidence |
|---|---|
| "AI Exam Generator … without Generate buttons" | **NOT confirmed.** `app/(protected)/ai-exam-questions/page.tsx:118-125` has a wired button ("Generate Exam Questions", `onClick={generateExam}`, `useGenerateExamQuestions` from `hooks/useAI.ts:17`). |
| "Report Comments without Generate buttons" | **NOT confirmed.** `app/(protected)/ai/report-comments/page.tsx:118-120` has a wired submit button ("Generate AI Comment", `useGenerateReportComments`, `hooks/useAI.ts:39`). |
| "AI Timetable crash" | **UNKNOWN — no crash repro in code.** The page (`app/(protected)/ai-timetable/page.tsx:140-143`) has a wired "Generate Timetable" button and error handling (`:43-50`, quota 402 / rate-limit 429 / generic error). History shows a **client-timeout failure**, not a crash: `hooks/useAI.ts` comment records the 15 s global client timeout firing before the server answered (6 Dec), fixed by a 60 s timeout in commit `9c65dba6` ("fix(ai): keep long AI generations inside the client timeout"). Whether it still fails in production (e.g. Vercel function timeout, quota exhaustion) cannot be determined from code — needs a live repro. |
| "AI tools unaware of tenant data" | **CONFIRMED for two tools, NOT for the others.** `app/api/v1/ai/exam-questions/route.ts:27` passes only the request body to `examService.generateExam(body, tenantId, user.uid)` — no syllabus, class roster, or past-paper lookup. `app/api/v1/ai/report-comments/route.ts:21-47` builds its prompt only from form fields (`studentName`, `subject`, `marks`, `attendance`) and never reads the student/marks from Firestore. By contrast, the timetable route **does** read tenant data (`app/api/v1/ai/timetable/route.ts:40`, `StaffRepository().findAll(tenantId)`), and the chatbot/agents routes **do** use the tenant snapshot (`lib/ai/tenant-snapshot.ts`, used by `app/api/v1/ai/chatbot/route.ts` and `app/api/v1/ai/agents/route.ts`). |
| "Exams ledger, Marks Entry … without Generate buttons" | **CONFIRMED.** `app/(protected)/exams/page.tsx` and `app/(protected)/marks/page.tsx` contain no "Generate" / AI hook / `/api/v1/ai` reference at all. There is no AI entry point from the two pages where teachers actually work. `app/(protected)/teacher/report-comments/page.tsx` likewise has no AI integration. |

**Additional confirmed defect found during verification (not in the task
list):** the report-comments route has a **template fallback that
fabricates data**: when the AI call is unavailable it returns canned text
with `attendanceNum || 95` and `attendanceNum || 85`
(`app/api/v1/ai/report-comments/route.ts:34,38`) — invented attendance
percentages printed on a report card. This violates the Part 1 rule
against fabricated data (same class of defect as T1) and must be fixed as
part of this item, not shipped around.

### Scope

1. **S — Live repro first (before any code).** Run each AI flow against
   the deployed app with a real tenant: exam questions, timetable,
   report comments, chatbot. Record which actually fail and how
   (timeout / 402 quota / 429 / 500 / silent no-op). The "AI Timetable
   crash" is UNKNOWN until this repro exists; do not rebuild the page on
   the basis of the label alone. Also confirm whether the Generate
   buttons fail only for some roles (the report-comments button sits
   inside `RequirePermission` with four permissions,
   `report-comments/page.tsx:117` — a permission misconfiguration can
   look exactly like a "missing button").
2. **S — Remove the fabricated fallback.** Report-comments template path
   must use only caller-supplied values and must say "attendance not
   provided" (or omit it) instead of defaulting to 95%/85%. Add a
   regression test asserting no invented attendance appears in output.
3. **M — Tenant-aware AI (the real repair).** Give the two unaware tools
   read access to tenant data through the existing repositories (no new
   direct `adminDb` calls in routes — T11 layering):
   - Exam questions: fetch the class syllabus/topics and the class's past
     exam patterns for the requested subject before prompting; include
     them in the prompt; fall back to a clear "no syllabus on file"
     message rather than generic questions.
   - Report comments: resolve `studentId` → the stored student, their
     actual marks for the term/subject and their actual attendance
     percentage; pre-fill the form from stored data instead of asking the
     teacher to type marks/attendance by hand (which is both the
     fabrication vector and a UX defect).
   - Chatbot/agents already use the tenant snapshot — verify the snapshot
     is fresh per request, not cached across tenants.
4. **S — Surface AI where teachers work.** Add an AI entry point on the
   Exams ledger (generate paper from an exam row) and Marks Entry
   (generate report comments for the selected student/term) that reuses
   the existing API routes and hooks — new buttons, no new AI service.
5. **S — Timeouts and quotas.** Confirm the server-side generation fits
   inside the platform's function timeout; if not, move long generations
   to an async job with polling (same pattern as other long jobs) rather
   than raising the client timeout again. Surface quota exhaustion
   (402) with the plan/upgrade path instead of a generic error.

### Dependencies

- Live repro (step 1) — owner/school access to a tenant with real data.
- Syllabus data existing in the tenant (if no tenant has syllabus
  records, the "tenant-aware" exam generator has nothing to read — the
  syllabus module becomes a prerequisite).
- AI quota/plan limits (`resolveAiQuotaLimit`, subscriptions) — the
  failure mode may be quota, not code.
- T11 layering: new reads go through repositories.

### Risks

- **Rebuilding the wrong thing:** if the buttons only *look* missing
  because of permissions or quota, a rebuild wastes the effort and
  leaves the real cause. The repro gates the build.
- **Fabricated report-card text:** any template/AI fallback that invents
  marks or attendance is a data-integrity defect on an official
  document. Treat as P1 inside this item.
- **Prompt injection via tenant data:** student names / syllabus text now
  flow into prompts; keep the existing output sanitisation
  (`stripMarkdown` on the report-comments page) and do not let stored
  text override system instructions.
- **Cost:** tenant-aware prompts are longer (syllabus + marks context);
  watch AI usage against plan quotas.

---

## 5. Analytics / Billing counters reading the same source as the Dashboard — Size: S

### Verification: CONFIRMED divergent

Three different counting predicates exist today, plus hardcoded fallbacks:

- **Dashboard** (`services/dashboard.service.ts`): `students` is
  `totalStudents` = all non-deleted students (`:36`, `!s.deleted`),
  while `todayAttendance.totalStudents` and `feeMonth.totalStudents`
  use `activeStudentList.length` (`:233, :258`) — i.e. only students
  whose status is active/admitted/enrolled. The Dashboard itself
  therefore reports **two different "student counts"** depending on
  which card you read.
- **Analytics** (`services/analytics.service.ts:45-46`):
  `getTenantAnalytics` starts from `DashboardService.getDashboardData`
  but falls back to `studentRepo.count(tenantId)` with a hardcoded
  fallback of **50**, and `staffRepo.count(tenantId)` with a hardcoded
  fallback of **10**:
  `Number(dashData?.students ?? (await this.studentRepo.count(tenantId).catch(() => 50)) ?? 50)`.
  A tenant whose dashboard read fails is shown 50 students / 10 staff —
  invented numbers (same defect class as T1). The fee figures in the same
  function were already reconciled to the Fees page source
  (`listFees`, comment at `:55-66`) — the student/staff counts were not.
- **Billing / subscriptions** (`app/api/v1/subscriptions/route.ts:43-96`):
  counts come from `studentRepo.countNonDeleted(tenantId)` and
  `staffRepo.countNonTerminated(tenantId)` with a `0` fallback on error
  (`:50-60`), and AI calls are counted from `ai-usage` documents for the
  current calendar month (`:62-80`). The billing page then displays
  `sub?.usage?.students ?? dash?.totalStudents`
  (`app/(protected)/settings/billing/page.tsx:90-102`) — a third fallback
  chain. `countNonDeleted` ≠ Dashboard's `!deleted` + status filter ≠
  Analytics' `count` — three predicates that can disagree on the same
  tenant (e.g. graduated/transferred students).

### Scope

1. **S — One canonical counter.** Add a single `getUsageCounts(tenantId)`
   (in the dashboard or a small usage service, backed by repositories)
   returning `{ studentsTotal, studentsActive, staffTotal, staffActive,
   aiCallsCurrentMonth }` with **explicit semantics per field** (total vs
   active), no silent fallbacks — a failed count surfaces an error/empty
   state, never an invented number. Delete the `50`/`10` fallbacks in
   `analytics.service.ts:45-46` as part of this change.
2. **S — Rewire the three consumers.** Dashboard, Analytics
   (`getTenantAnalytics`) and the subscriptions route all read
   `getUsageCounts`. Billing page drops the `?? dash?.totalStudents`
   fallback chain. Each card labels which count it shows ("enrolled
   (active)" vs "all records") so the two legitimate numbers are not
   mistaken for a bug.
3. **S — Regression tests.** One tenant fixture with a mix of
   active/graduated/transferred/deleted students and terminated staff:
   assert Dashboard, Analytics and Billing report identical numbers for
   the same field; assert a repository failure yields an error/empty
   state, never 50/10.

### Dependencies

- Agreement on the semantics: which count gates plan limits (billing)
  vs. which is displayed (dashboard). Owner decision if the plan-limit
  definition is contractual.
- Repository `count*` methods must share predicates (T11 follow-up if
  they diverge in implementation).

### Risks

- **Billing disputes:** if plan-limit enforcement has been using a
  different count than the one displayed, unifying them can newly flag
  tenants as over-limit. Announce the change and grandfather existing
  tenants for one billing cycle.
- **Low risk otherwise:** read-only unification; no data migration.

---

## 6. Audit-log timestamps / user names ("N/A" today) — Size: S

### Verification: CONFIRMED root cause (names never stored); timestamp "N/A" is narrower than the task states

- **User names are never stored — confirmed.** `AuditLogEntry`
  (`services/AuditService.ts:5-12`) has only `action, userId, tenantId,
  entityId, entityType, metadata`. `AuditLog`
  (`repositories/audit.repository.ts:7-15`) has the same shape — **no
  `userName` or `userEmail` field exists anywhere in the audit write
  path**. The audit page therefore cannot show a name: when neither is
  present it renders a truncated `userId`
  (`app/(protected)/admin/audit/page.tsx:252-256`). No caller passes a
  name (callers in `app/api/v1/admin/delete-student/route.ts`,
  `app/api/v1/classes/route.ts`, `app/api/v1/auth/register-user/route.ts`,
  etc. call `auditService.log({ action, userId, tenantId, … })` only).
  The page's search (`page.tsx:57-58`) and CSV export (`:92-95`) already
  expect `userName`/`userEmail` fields that are never populated — dead
  code paths today.
- **Timestamps: new rows are fine; "N/A" is a legacy/malformed-row
  symptom.** `AuditRepository.create` stamps every new row with
  `createdAt: dbTimestamp` (`repositories/audit.repository.ts:21-27`),
  and reads order by `createdAt`. The page's `formatDate` returns `"N/A"`
  only when the timestamp is missing or unparseable
  (`page.tsx:25-38`, `if (!d) return "N/A"` at `:38`). So a live "N/A"
  timestamp means the row was written outside this repository (older
  code path, manual write, or a `serverTimestamp` that never resolved).
  Prevalence on live data is **UNKNOWN** — it needs a Firestore query
  over the `logs` collection, which was not run (no production access in
  this pass).

### Scope

1. **S — Store the actor identity at write time.** Extend `AuditLogEntry`
   / `AuditLog` with `userName?` and `userEmail?`; resolve them once in
   `AuditService.log` from the authenticated user (the caller already has
   the user object — pass it through, do not re-read per log line), and
   persist them in `AuditRepository.create`. Backfill is **not** required
   for old rows: the page should resolve old rows' names at read time
   from the `users` collection (bounded lookup, cached) and show the
   truncated `userId` only when the user no longer exists.
2. **S — Fix the timestamp path.** Audit all writers of the `logs`
   collection: any writer bypassing `AuditRepository.create` must be
   moved onto it (T11 layering). The page's `parseTimestamp` must handle
   Firestore `Timestamp`, millis, ISO strings and `serverTimestamp`
   placeholders explicitly; a row whose timestamp still cannot be parsed
   should show "unknown" with the raw value in a tooltip, not a bare
   "N/A" that looks like missing data.
3. **S — Verify on live data (owner).** One read-only Firestore query:
   count `logs` rows per tenant missing `createdAt` or with unparseable
   values, and rows missing `userName` after the fix ships. That query
   closes the UNKNOWN above.

### Dependencies

- `users` collection readable for the read-time name resolution (same
  tenant scope; never cross-tenant).
- Callers of `AuditService.log` to pass the actor's name/email (small
  call-site change at each route).

### Risks

- **Privacy:** audit rows now contain names/emails — they were already
  visible to admins via `userId` lookup, so this is not a new exposure,
  but the CSV export (`page.tsx:92-95`) must keep the same admin-only
  access control.
- **Write amplification:** resolving the name per log call must not add a
  Firestore read per audit write; resolve from the already-authenticated
  session user.
- **Low risk otherwise:** additive fields; old rows keep rendering as
  today until the read-time resolution lands.

---

## 7. Seeded realistic QA tenant for write-path E2E tests — Size: M

### Verification: CONFIRMED absent

- No seed script exists: `scripts/` contains `migrations/`,
  `archive/`, and validation/search helpers — no `seed*` file, no
  `seedTenant` / `createTestTenant` / `qaTenant` helper anywhere in
  `scripts __tests__ e2e lib services` (only unrelated hits:
  `services/health.service.ts` `seedFromStudent`, which builds health
  diagnostics from an existing student, not a tenant seed).
- `e2e/` contains a single spec, `smoke-critical-journeys.spec.ts` —
  no seeded-data fixture, no QA tenant setup.
- Unit tests use per-test fixtures/mocks, not a shared realistic tenant.
  Consequence, already observed in this remediation: T5's failures came
  partly from fixtures that did not match real validation rules
  (guardian-email rule), and several live defects (N35 attendance,
  dashboard flicker, the AI timeout) were only visible against real data
  — exactly what a seeded QA tenant is for.

### Scope

1. **S — Design the fixture.** One tenant ("QA Academy" or similar,
   clearly marked non-production) with realistic volume and edge cases:
   ~50 students across 4–6 classes/sections with mixed statuses
   (active, graduated, transferred, one deleted), ~10 staff with mixed
   roles, one full academic year with two terms, fee records with a mix
   of paid/partial/pending (amounts that reconcile — no invented totals),
   attendance for the last 14 days (including one unmarked day),
   marks for one term, one exam with a published result, one timetable,
   one parent per student with verified guardian emails (the T5 lesson:
   fixtures must satisfy the real validators), and a subscription on the
   Free plan. Every record must be producible by the public service
   layer (call the services, do not hand-write Firestore docs) so the
   seed exercises the same validation as the app.
2. **M — Build the seeder.** `scripts/seed/qa-tenant.ts` (or equivalent):
   `--tenant <id>` (default a fixed QA id), `--apply` (absent = dry run
   that prints what would be created), `--reset` (delete only documents
   the seeder created, tagged with a marker field, never a blind
   collection wipe), `--out report.json`. Must refuse to run against a
   production project id (explicit allow-list of emulator/QA project
   ids, fail closed). Idempotent: re-running updates in place rather
   than duplicating students/fees.
3. **S — Wire the E2E.** Extend `e2e/smoke-critical-journeys.spec.ts`
   (or add `e2e/write-paths.spec.ts`) to run the write paths against the
   seeded tenant on the Firebase emulator / staging: mark attendance,
   enter a mark, record a fee payment, generate a report comment, and
   assert each write is visible in the downstream read (ledger,
   dashboard, student profile) — the exact class of bug T1/T2 fixed.
   Run it in CI against the emulator, not against production.

### Dependencies

- Decision: emulator vs. a staging Firebase project for the QA tenant
  (emulator is cheaper and safer; staging catches real-service issues
  like Auth). Owner decision.
- The seed must satisfy every current validator (guardian email, tenant
  isolation, academic-year rules from T2) — it doubles as a living
  contract test for those rules.
- CI time budget: the E2E suite must stay under the CI timeout.

### Risks

- **Seed leaking into production:** the seeder must fail closed on a
  production project id and must never run from a deploy hook. Tag all
  seeded docs so they are identifiable and removable.
- **Seed drift:** the fixture rots as validators change (the T5 failure
  mode). Mitigate by running the seeder in CI on every PR — a red seed
  run blocks the merge.
- **Realistic-but-sensitive data:** use obviously fictional names/emails
  (e.g. `qa-student-01@example.invalid`) — never real student data, and
  never the real school's data (T6 lesson).
- **Flakiness:** date-dependent seed data (attendance "today") must use a
  frozen/relative clock like the T5 date tests.

---

## 8. Recommended order (2027)

| Order | Item | Size | Why this order |
|---|---|---|---|
| 1 | §5 Counters unification | S | Read-only, removes invented numbers, unblocks trustworthy billing |
| 2 | §6 Audit-log identity | S | Small, auditability is a sales requirement |
| 3 | §7 QA tenant seed | M | Unblocks reliable verification of everything below |
| 4 | §4 AI repair (repro first) | M | Repro gates the build; fabrication fix is P1 inside it |
| 5 | §2 PWA (manifest + SW, then offline attendance) | M | Installability is quick; offline attendance is the valuable half |
| 6 | §1 1BILL / Raast QR | M | Blocked on commercial/provider decision; build after it |
| 7 | §3 WhatsApp-native workflows | L | Blocked on provider + budget + identity mapping; largest item |

## 9. Owner decisions needed before any build

1. **§1:** 1BILL/Raast provider or aggregator, sandbox merchant account,
   and whether both rails ship together.
2. **§3:** WhatsApp Business provider (Meta direct / BSP / Twilio),
   business number, template approvals, per-conversation budget, and
   whether write flows (attendance/marks) require a PIN/OTP step.
3. **§5:** Which student count defines plan-limit enforcement (active vs.
   all non-deleted), and whether to grandfather tenants for one cycle.
4. **§7:** Emulator vs. staging project for the QA tenant.
5. **§4:** Access to a live tenant with real data for the AI repro, and
   whether any tenant has syllabus records (prerequisite for tenant-aware
   exam generation).
6. **§2:** Offline scope confirmation — attendance + read-only lists
   first, or a wider offline surface.

## 10. Out-of-scope / explicitly not planned here

- New payment providers beyond 1BILL/Raast (e.g. Stripe for Pakistan —
  see the T3 business-risk note; not revisited here).
- Full offline for fees/payments (excluded from §2 first release).
- WhatsApp marketing/broadcast messaging (transactional only, §3).
- Any change to production data, any deployment, any credential creation
  — this document is a plan only.

---

*Evidence base: `lib/payments/{jazzcash,easypaisa,gateway-config,notify-channels}.ts`;
`public/manifest.json`, `public/sw.js.disabled`, `next.config.js`,
`app/layout.tsx`, `package.json:40`; `services/payment-reminder.service.ts`,
`lib/notifications.ts`; `app/(protected)/{ai-exam-questions,ai-timetable,ai/report-comments,exams,marks,teacher/report-comments}/page.tsx`,
`hooks/useAI.ts`, `app/api/v1/ai/{exam-questions,timetable,report-comments,exam-paper,chatbot,agents}/route.ts`,
`lib/ai/tenant-snapshot.ts`; `services/{dashboard,analytics}.service.ts`,
`app/api/v1/subscriptions/route.ts`,
`app/(protected)/settings/billing/page.tsx`; `services/AuditService.ts`,
`repositories/audit.repository.ts`,
`app/(protected)/admin/audit/page.tsx`; `scripts/`, `e2e/smoke-critical-journeys.spec.ts`.*
