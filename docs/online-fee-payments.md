# Online Fee Payments — EduPilot Feature #3

Parents pay fees online via **JazzCash** and **Easypaisa** from the Parent
Portal (Fees page → Pay). Fees can be split into 2–12 monthly instalments
by an admin, and due/overdue instalment reminders go out by email through
the #2 parent-alert system. SMS/WhatsApp reminders are **stubbed, not
built** (deferred until after sales, per the #2 order).

> **LIVE PAYMENTS ARE NOT POSSIBLE YET — and this feature never claims
> otherwise.** No live payment has been tested. Live testing is BLOCKED
> until the owner provides a JazzCash merchant account and an Easypaisa
> (Easypay) merchant account, and sets the env vars below in Vercel.
> Until then the gateways report "Missing credentials" and the Pay button
> is unavailable.

## Env vars the owner must set in Vercel

Set in Vercel → Project → Settings → Environment Variables (Production),
then redeploy. Values are never stored in the repo, in Firestore, or
shown on any admin page — the admin page shows only "Configured" /
"Missing: VAR_NAME".

| Env var | Gateway | Required | What it is |
|---|---|---|---|
| `JAZZCASH_MERCHANT_ID` | JazzCash | Yes | Merchant ID from the JazzCash merchant portal |
| `JAZZCASH_PASSWORD` | JazzCash | Yes | API password (NOT the portal login password) |
| `JAZZCASH_INTEGRITY_SALT` | JazzCash | Yes | Secret used to sign requests/responses |
| `JAZZCASH_ENV` | JazzCash | No | `sandbox` (default) or `production` |
| `EASYPAISA_STORE_ID` | Easypaisa | Yes | Store ID issued by Easypay on merchant approval |
| `EASYPAISA_HASH_KEY` | Easypaisa | Yes | Hash Key issued with the Store ID (16/24/32 chars) |
| `EASYPAISA_ENV` | Easypaisa | No | `sandbox` (default) or `production` |
| `EASYPAISA_ACCOUNT_NUMBER` | Easypaisa | No | Only if the merchant config requires direct settlement |

Also required already (existing): `NEXT_PUBLIC_BASE_URL` (callback URLs
are built from it), `CRON_SECRET` (daily reminder job), `RESEND_API_KEY`
(reminder + receipt emails).

## How it works

1. **Initiate** — `POST /api/v1/parents/fees/pay` `{feeId, gateway,
   instalmentId?}`. The service verifies the parent owns the student,
   the fee is unpaid, and the amount is exactly the outstanding balance
   (or the instalment amount). It creates a `payment_transactions` row
   (`initiated`) and returns the signed gateway form fields + checkout URL.
   The parent page auto-submits them to the gateway.
2. **Pay** — parent completes payment on the gateway's own page.
   EduPilot never sees a wallet PIN or card number.
3. **Callback** — the gateway POSTs the result to
   `/api/v1/payments/callback/jazzcash` or `.../easypaisa`. The callback
   is verified (JazzCash `pp_SecureHash` HMAC-SHA256; Easypaisa
   orderRefNum + amount + success marker) **before** anything is trusted.
   An unverified callback leaves the fee record untouched and the
   transaction stays pending for admin review.
4. **Settle** — a verified success updates the fee record exactly like
   Collect Fee: a payment that clears the balance goes through
   `FeesService.createFee` (mints the `RCP-` receipt, ledger entry,
   `FEE_COLLECTED` event); a partial instalment payment updates
   `amountPaid`/`amountDue` on the fee record, writes its own ledger
   entry, and marks the instalment paid (receipt on the transaction +
   instalment). A receipt email is sent via the #2 alert system
   (deduped per transaction). Duplicate callbacks are ignored
   (idempotent on `status === "success"`).

## Instalments

- Admin creates a plan: Admin → Online Payments → Instalment plans, or
  `POST /api/v1/admin/payments/plans` `{feeId, instalmentCount 2–12,
  firstDueDate "YYYY-MM-DD"}`. Whole PKR only; the remainder goes on the
  last instalment so instalments always sum exactly to the balance.
- A fee with an active plan cannot get a second plan; a plan with paid
  instalments cannot be cancelled.
- Parents pay per instalment from the Fees page (instalment rows under
  the fee). Paying the last instalment settles the fee as paid.

## Reminders

The existing daily job (`/api/v1/jobs/fee-reminder`, Vercel cron
`0 3 * * *`) now also runs instalment reminders: "due soon" (due within
3 days, one per instalment per due date) and "overdue" (one per
instalment, ever — the parent is not re-mailed daily). Email only, via
`ParentAlertService` (same recipient resolution + dedupe + delivery
log as fee-due alerts). Disabled per tenant with the Reminders toggle on
the admin page. SMS/WhatsApp hooks exist (`lib/payments/notify-channels.ts`)
but return "not connected" — they send nothing.

## TO-CONFIRM (verify against the merchant portals before going live)

These are the parameter/endpoint details public docs did not settle
unanimously. The code marks each one `TO-CONFIRM` at the exact spot.

1. **JazzCash hosted-checkout endpoint path.** The module uses
   `sandbox.jazzcash.com.pk/CustomerPortal/transactionmanagement/merchantform`
   (sandbox) and `payments.jazzcash.com.pk/...` (production) — the path
   most commonly documented in public integrations. Confirm against the
   merchant portal's "Guide to Integration"; if it differs, change only
   the URL constants in `lib/payments/jazzcash.ts`.
2. **JazzCash success code.** `pp_ResponseCode "000"` is treated as
   success (per public docs). Confirm it is the only success code for
   the school's account type.
3. **Easypaisa AES cipher mode.** The module encrypts `merchantHashedReq`
   with AES-128-ECB (key length selects 128/192/256), per RaftarPay.
   The Easypay WordPress plugin passes a cipher + IV to
   `openssl_encrypt` without showing which cipher string it uses, which
   suggests CBC is possible. Confirm in the portal guide; if CBC, change
   `encryptEasypaisaHash` in `lib/payments/easypaisa.ts`.
4. **Easypaisa callback success field.** The module accepts a success
   marker of `status`/`responseCode`/`paymentStatus`/`transactionStatus`
   equal to `0000`/`000`/`success`/`successful`/`paid`, and requires the
   amount to match the initiated transaction. Confirm the exact field +
   code in the portal guide and tighten `verifyEasypaisaCallback` if it
   differs. Until confirmed, a callback with no such marker leaves the
   transaction pending (never marked paid).

## Merchant account steps (owner)

1. JazzCash: register as a merchant at the JazzCash sandbox portal
   (`sandbox.jazzcash.com.pk`), get sandbox Merchant ID / Password /
   Integrity Salt; test; then apply for live credentials.
2. Easypaisa: apply for an Easypay merchant account via
   `easypaisa.com.pk/business` (or a Telenor Microfinance Bank
   relationship manager) — NTN, CNIC, business bank account, signed
   agreement; approval takes ~7–15 working days. Sandbox:
   `easypaystg.easypaisa.com.pk`.
3. Set the env vars above in Vercel, redeploy, enable the gateway on
   Admin → Online Payments, then run the live-verification checklist
   below with a small real payment.

## Collections (Firestore)

- `payment_transactions` — one row per payment attempt.
- `instalment_plans` — plan doc with embedded instalments.
- `payment_config` — doc id = tenantId, admin toggles only (booleans).
- `alert_deliveries` — reused for reminder + receipt email dedupe/log
  (new alert type `payment-receipt`).

## Live-verification checklist (run after merchant accounts exist)

1. Set sandbox env vars in Vercel preview, redeploy; admin page shows
   both gateways "Configured (sandbox)".
2. As the TEST parent, open an unpaid fee, Pay via JazzCash sandbox,
   complete the sandbox payment; callback lands, transaction `success`,
   fee record paid with `RCP-` receipt, receipt email received.
3. Repeat for Easypaisa sandbox.
4. Instalment plan: admin creates a 3-instalment plan for an unpaid fee;
   pay instalment 1 online — fee shows `partial`, `amountPaid` increased,
   instalment 1 `paid` with receipt; pay instalments 2–3 — fee becomes
   `paid`.
5. Reminders: set an instalment due in 2 days → next daily job sends
   one "due soon" email; set one overdue → one "overdue" email; re-run
   the job → no duplicate (dedupe).
6. Negative: tamper a callback field (or replay a callback) → fee
   record unchanged, transaction not marked success.
7. Switch env vars to production credentials, repeat 2–4 with a small
   real amount, then refund/adjust as needed.
