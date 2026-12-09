# Custom report builder + scheduled reports + early-warning analytics (Top 10 #10)

## What it is

- **Custom report builder** — admins save report definitions (type + filters +
  columns) and run them on demand as JSON or CSV download.
- **Scheduled reports** — a definition with an enabled schedule is emailed as a
  CSV attachment by the daily cron.
- **Early-warning analytics** — at-risk students flagged from attendance, fees
  and marks. **No AI quota is used anywhere**: every flag is plain arithmetic.

## Data model

- `tenants/{tenantId}/reportDefinitions` (subcollection) — saved definitions.
  The tenant document is the scope boundary.
- Top-level `report_runs` — one row per execution (manual or scheduled). The
  run log is the audit trail and the dedupe store for the daily cron.
- All queries are single-field equality queries with in-memory filter/sort —
  no composite indexes (same discipline as `alert_deliveries`).

## Report types and columns

| Type | Columns |
| --- | --- |
| `students` | name, class, section, roll no, father name, status |
| `attendance` | student, class, date, status |
| `fees` | student, fee month, total, paid, outstanding, due date, status |
| `marks` | student, class, subject, term, total, obtained, %, grade |
| `early-warning` | student, class, reasons, attendance %, marked days, overdue fees, overdue amount, marks drop |

A definition may request a subset of its type's columns; unknown columns are
rejected at validation time.

## Early-warning rules (non-negotiable boundaries)

- **Attendance**: rate strictly **below** 75% over the last 30 days flags.
  Exactly 75% does **not** flag. Fewer than 5 marked days → not trusted,
  never flags. Leave/Holiday are not marked days.
- **Fee**: a fee is overdue only when its due date is strictly **before**
  today. Due **today** does not flag. Zero outstanding never flags.
- **Marks drop**: current-term average vs previous-term average; a drop
  strictly **above** 15 points flags. A drop exactly equal to 15 does **not**
  flag. A student missing either term's marks is not flagged.
- A student with no data at all is never flagged.

Defaults: `attendanceBelow 75`, `minMarkedDays 5`, `marksDropPct 15`,
`windowDays 30` (overridable per request via query params on
`GET /api/v1/reports/early-warning`).

## Scheduled delivery

- Cron: `GET /api/v1/jobs/scheduled-reports`, daily `0 6 * * *` (vercel.json),
  `CRON_SECRET`-guarded like the other jobs. 06:00 UTC = 11:00 PKT, so the UTC
  calendar day is the PKT calendar day.
- Due: daily = every run; weekly = `dayOfWeek` matches; monthly = `dayOfMonth`
  matches. Disabled / `frequency: "none"` / recipient-less definitions never run.
- Dedupe: a `completed` run for `${definitionId}:${yyyy-mm-dd}` blocks a
  second send the same day.
- One email per recipient via `sendEmail` with a CSV attachment
  (`lib/email.ts` gained an optional `attachments` param; existing 3-arg
  callers are unchanged). A failed send is recorded as `partial`/`failed`,
  never swallowed. An early-warning run with zero flags still sends (empty CSV
  + "no students flagged") so the school knows the check ran.

## API

| Route | Gate |
| --- | --- |
| `GET /api/v1/reports/definitions` | `reports.view` |
| `POST /api/v1/reports/definitions` | `reports.create` |
| `GET / PATCH / DELETE /api/v1/reports/definitions/[id]` | `reports.view` / `update` / `delete` |
| `POST /api/v1/reports/definitions/[id]/run` (`?format=csv` downloads CSV) | `reports.generate` |
| `GET /api/v1/reports/runs` | `reports.view` |
| `GET /api/v1/reports/early-warning` | `reports.view` |
| `GET /api/v1/jobs/scheduled-reports` | `CRON_SECRET` bearer |

Definition create/update/delete/run write audit entries
(`reports.definition.*`). The admin role holds all `reports.*` permissions
(`lib/auth/roles.ts`) — without them the gates 403 everyone (same bug class
as B11/syllabus and the alerts page).

## UI

`/admin/reports` (sidebar: Reports, `reports.view`): create definitions,
run/download CSV, delete, early-warning table, run history.

## Environment

No new environment variables. Scheduled email uses the existing `RESEND_API_KEY`;
without it the cron records `failed` runs and logs the missing key instead of
crashing. The cron needs the existing `CRON_SECRET`.
