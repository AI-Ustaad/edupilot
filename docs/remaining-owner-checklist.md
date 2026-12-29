# EduPilot — Remaining Owner Checklist

Code/config work is done in the repo. The items below need the owner's
own accounts, credentials, or decisions — no code change can substitute
for them. Verified against production env **names only** on 29 Dec 2026
(values were never read): `RESEND_API_KEY`, `STRIPE_SECRET_KEY` and
`STRIPE_WEBHOOK_SECRET` are set (Production + Preview);
`RESEND_FROM_EMAIL`, all `JAZZCASH_*` / `EASYPAISA_*`, and the
`STRIPE_*_PRICE_ID` vars are **not** set.

## 1. Firestore rules + indexes deploy (owner, ~5 min)

Vercel does not deploy Firestore rules. The repo ships
`firestore.rules` (364 lines) and `firestore.indexes.json`
(60 indexes) with `firebase.json` pointing at both. No Firebase CLI
login exists on the agent VM, and the service-account values in Vercel
must not be extracted, so this is an owner command on a machine where
you are logged in to Firebase as the project owner:

```bash
npm install -g firebase-tools   # once
firebase login
# Confirm the project ID matches Vercel FIREBASE_PROJECT_ID first.
# .firebaserc currently says: edupilot-d262f
firebase use edupilot-d262f
firebase deploy --only firestore:rules,firestore:indexes
```

Then verify: Firebase Console → Firestore → Rules shows today's
timestamp; Indexes tab shows the composite indexes building/enabled.
If `firebase use` shows a different project than Vercel's
`FIREBASE_PROJECT_ID`, stop and fix `.firebaserc` — never deploy rules
to the wrong project.

## 2. Email domain / RESEND_FROM_EMAIL (owner)

`RESEND_API_KEY` is set but `RESEND_FROM_EMAIL` is not, so mail is sent
from the default `EduPilot <noreply@edupilot.com>`, whose domain is not
verified in your Resend account — delivery fails. A `*.vercel.app`
address can never be verified; you need your own domain.

1. Buy/own a domain (e.g. `yourschool.edu.pk`).
2. Resend → Domains → Add domain → add the DKIM/SPF DNS records shown
   at your registrar → wait for **Verified**.
3. Vercel → Project → Settings → Environment Variables (Production):
   `RESEND_FROM_EMAIL=EduPilot <noreply@yourdomain>` and confirm
   `RESEND_API_KEY` belongs to the same Resend account.
4. Redeploy, then Admin → Alerts → Send Test; the delivery log must
   show `sent`. The in-app checklist is Admin → Gap Tools → Email.

## 3. JazzCash / Easypaisa merchant accounts (owner)

No merchant credentials exist yet, so live payments are impossible —
the gateways honestly report "Missing credentials". The full in-app
checklist (apply → register callback URLs → set env vars → sandbox
test → production) is on Admin → Online Payments. Env var names:
`JAZZCASH_MERCHANT_ID`, `JAZZCASH_PASSWORD`, `JAZZCASH_INTEGRITY_SALT`,
`JAZZCASH_ENV`, `EASYPAISA_STORE_ID`, `EASYPAISA_HASH_KEY`,
`EASYPAISA_ENV`, optional `EASYPAISA_ACCOUNT_NUMBER`. Callback URLs:
`/api/v1/payments/callback/jazzcash` and
`/api/v1/payments/callback/easypaisa` on your production domain.
Never paste secret values into chat or the admin UI.

## 4. Guardian emails / mobiles (school office data)

Validation already blocks bad new data (11-digit `03XXXXXXXXX` mobiles,
valid non-placeholder guardian email required on new students; legacy
records are grandfathered on edit). What remains is correcting the
existing records. Admin → Gap Tools → WhatsApp now shows a **Guardian
contact quality** report: reachable counts, every student whose
guardian is missing/invalid email or mobile, and a CSV export
(`guardian-contact-fixes.csv`). Correct each record in Students → Edit
from the admission register. A legacy 10-digit mobile is missing one
digit — never guess it.

## 5. Logo / favicon / cover (done by default; replace anytime)

Neutral EduPilot defaults now ship in `public/branding/`
(`logo.svg`, `favicon.svg`, `cover.svg`) and are served whenever a
school has not uploaded its own. To use the real school crest/photo:
Admin → White Label → upload logo, favicon and cover → Save. Uploaded
values always win over the defaults.

## 6. Attendance (school must mark; never faked)

Dashboard/trend logic is verified in code: unmarked students count in
the denominator (14 of 49 marked present = 29%, not 100%), and a day
with no marking shows 0 / Not Marked — attendance is never auto-filled.
The remaining step is operational: class teachers mark attendance
daily on the Attendance page.

## 7. Stripe (secret present; prices missing)

`STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET` are set in Vercel
(Production + Preview) and the webhook fails closed without the
secret. Still missing if SaaS billing is wanted:
`STRIPE_STARTER_PRICE_ID`, `STRIPE_PROFESSIONAL_PRICE_ID`,
`STRIPE_ENTERPRISE_PRICE_ID` (create the products/prices in Stripe,
paste the `price_...` IDs into Vercel, redeploy). Until then plan
checkout uses placeholder price IDs and must not be sold from.

## 8. CI workflows (fixed in repo; push needs workflow permission)

`.github/workflows/ci.yml` and `firestore-backup.yml` each contained
two concatenated documents (duplicate keys), so GitHub rejected them.
Both are now single valid documents with least-privilege
`permissions: contents: read` (CodeQL keeps its own
`security-events: write`). Note: pushing files under
`.github/workflows/` requires the GitHub App/installation to hold the
**Workflows** permission; if a push is rejected for that reason, an
org/repo admin must grant it (GitHub → Settings → GitHub Apps → Muse
→ Permissions) or commit those two files manually from the GitHub web
editor.

## 9. Root archival deletions + fabricated docs (approval needed)

The repo root still carries ~149 generated audit/report files
(91 root `*.md` besides `README.md`, 46 `build_*` scripts, plus
`.txt`/`.csv` dumps). Deleting them needs a real `git rm` commit —
the snapshot push tool cannot delete files, and 149 individual
delete approvals are not practical. Owner/developer command after
explicit approval of the exact list:

```bash
git rm --cached <files...>   # or plain git rm to delete from disk too
git commit -m "chore: archive generated root audit docs"
git push
```

Fabricated/seeded Firestore documents (config-history and any
fabricated marks) likewise need explicit owner approval naming the
collections before any physical deletion; nothing has been deleted.
