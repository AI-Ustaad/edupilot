// lib/validation/contact.ts
// B21 — single source of truth for Pakistani phone numbers and placeholder
// emails. Previously every form inlined its own strict /^03\d{9}$/ check on
// the RAW stored value, which caused two defects:
//
// 1. Stored legacy 10-digit numbers (e.g. guardian 0303341057, staff
//    0308245206) failed the check, so editing an UNRELATED field on an
//    existing student/staff record was blocked with
//    "Guardian phone must be in 11-digit format".
// 2. No normalisation existed, so even correctly typed numbers in the
//    formats the forms themselves suggest ("+92 300 1234567",
//    "3001234567") were rejected — only an already-canonical 03XXXXXXXXX
//    passed.
//
// A 10-digit legacy number CANNOT be safely "corrected" to 11 digits: one
// digit is missing and its position/value are unknown, so inventing a digit
// would fabricate a wrong number. Legacy values are therefore grandfathered
// on edit (unchanged values pass through untouched) and only CHANGED values
// must normalise to a valid 11-digit number. New records must always be
// valid 11-digit numbers.

export const PAKISTANI_PHONE_MESSAGE =
  "Phone must be in 11-digit Pakistani format: 03XXXXXXXXX";

export const PLACEHOLDER_EMAIL_MESSAGE =
  "Please use a realistic school email domain (e.g. @yourschool.edu.pk)";

/**
 * Normalise a Pakistani mobile number to canonical 11-digit form
 * (03XXXXXXXXX). Accepts the forms users actually type:
 *   "03001234567", "0300 1234567", "+92 300 1234567", "923001234567",
 *   "0092 300 1234567", "3001234567".
 * Returns null when the value cannot be normalised to a valid number —
 * including legacy 10-digit numbers starting with 03 (a digit is missing;
 * see the module header — they must be corrected by hand, never guessed).
 */
export function normalizePakistaniPhone(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  const digits = String(value).replace(/\D/g, "");
  if (!digits) return null;

  let local = digits;
  if (local.startsWith("0092") && local.length === 14) {
    local = `0${local.slice(4)}`;
  } else if (local.startsWith("92") && local.length === 12) {
    local = `0${local.slice(2)}`;
  } else if (local.startsWith("3") && local.length === 10) {
    local = `0${local}`;
  }

  return /^03\d{9}$/.test(local) ? local : null;
}

export function isValidPakistaniPhone(value: unknown): boolean {
  return normalizePakistaniPhone(value) !== null;
}

/**
 * True for the stored legacy shape: exactly 10 digits starting with 03
 * (e.g. 0308245206). Such a number is missing one digit and cannot be
 * auto-corrected — it is grandfathered on edit, never rewritten.
 */
export function isLegacyPakistaniPhone(value: unknown): boolean {
  if (value === null || value === undefined) return false;
  const digits = String(value).replace(/\D/g, "");
  return /^03\d{8}$/.test(digits);
}

export type PhoneResolution = { value: string } | { error: string };

function isPhoneError(
  r: PhoneResolution,
): r is { error: string } {
  return "error" in r;
}

/**
 * Resolve a phone typed into a CREATE form (new student / new staff / bulk
 * import). Empty is allowed (phone is optional); any non-empty value must
 * normalise to a valid 11-digit number. The returned value is the canonical
 * form to store.
 */
export function resolvePhoneForCreate(value: unknown): PhoneResolution {
  const raw = value === null || value === undefined ? "" : String(value).trim();
  if (!raw) return { value: "" };
  const normalized = normalizePakistaniPhone(raw);
  if (!normalized) return { error: PAKISTANI_PHONE_MESSAGE };
  return { value: normalized };
}

/**
 * Resolve a phone typed into an EDIT form.
 * An UNCHANGED stored value passes through untouched — a legacy 10-digit
 * number must never block saving an unrelated field (B21 / Student edit).
 * A CHANGED value must normalise to a valid 11-digit number, and the
 * canonical form is what gets stored.
 */
export function resolvePhoneForEdit(
  value: unknown,
  original: unknown,
): PhoneResolution {
  const raw = value === null || value === undefined ? "" : String(value);
  const orig = original === null || original === undefined ? "" : String(original);
  if (raw === orig) return { value: raw };
  return resolvePhoneForCreate(raw);
}

/**
 * Resolve a phone typed into the parent CREATE form (fresh "Add Parent
 * Portal Account" — not pre-filled via "Invite to Portal").
 *
 * The admin normally types the guardian's phone exactly as it appears in
 * the Parents Directory — and every real guardian phone on file is a
 * legacy 10-digit number (e.g. 0303341057). Creating the portal account
 * does not create a new phone number, so when the typed value matches
 * the stored guardian phone of one of the linked students (digits
 * compared, so spaces/dashes do not matter) it passes through
 * unchanged — the B21 edit rule — even when it is legacy. A number that
 * matches no linked student is a genuinely new value and must normalise
 * to a valid 11-digit number, exactly as resolvePhoneForCreate requires.
 * Nothing is invented: a legacy number is never rewritten, and an
 * unmatched legacy number is still rejected. Empty is allowed (phone is
 * optional on parent creation; login is email-based).
 */
export function resolvePhoneForParentCreate(
  value: unknown,
  linkedGuardianPhones: unknown[],
): PhoneResolution {
  const raw = value === null || value === undefined ? "" : String(value).trim();
  if (!raw) return { value: "" };
  const typedDigits = raw.replace(/\D/g, "");
  if (typedDigits) {
    for (const stored of linkedGuardianPhones) {
      const storedRaw =
        stored === null || stored === undefined ? "" : String(stored).trim();
      if (!storedRaw) continue;
      if (storedRaw.replace(/\D/g, "") === typedDigits) {
        return { value: storedRaw };
      }
    }
  }
  return resolvePhoneForCreate(raw);
}

export { isPhoneError };

/**
 * Inline (blur / change) validation for one contact field on a CREATE form
 * (Add Student / Add Staff) — B21 live fix.
 *
 * The validator was previously only called at submit time, and the
 * browser's native `required` check on Full Name / Class blocks the
 * form's onSubmit before the phone check can ever run — so typing an
 * invalid phone showed no message, no invalid marker and no
 * normalisation (live FAIL 5 Dec 2026 on /students/add).
 *
 * Called on blur (and on change once the field already shows an error).
 * Returns the canonical value to store — phones are normalised on blur
 * ("3001234567" → "03001234567", "+92 300 1234567" → "03001234567") —
 * plus the inline error message, or null when the field is valid.
 * Empty is valid (phone/email are optional on create).
 */
export function validateContactField(
  field: "phone" | "email",
  value: unknown,
): { value: string; error: string | null } {
  const raw = value === null || value === undefined ? "" : String(value);
  if (field === "email") {
    const trimmed = raw.trim();
    if (!trimmed) return { value: raw, error: null };
    if (isPlaceholderEmail(trimmed)) {
      return { value: raw, error: PLACEHOLDER_EMAIL_MESSAGE };
    }
    return { value: raw, error: null };
  }
  const result = resolvePhoneForCreate(raw);
  if ("error" in result) return { value: raw, error: result.error };
  return { value: result.value, error: null };
}

// Reserved / placeholder email domains that must never be stored as a real
// contact address (B21: live staff records still carry
// teacher02.test@example.com … teacher10.test@example.com).
const PLACEHOLDER_EMAIL_DOMAINS = new Set([
  "example.com",
  "example.org",
  "example.net",
  "example.edu",
  "test.com",
]);

const PLACEHOLDER_EMAIL_TLDS = [".test", ".invalid", ".localhost", ".example"];

/** True for placeholder/test addresses such as *@example.com or *@x.test. */
export function isPlaceholderEmail(email: unknown): boolean {
  if (email === null || email === undefined) return false;
  const clean = String(email).trim().toLowerCase();
  if (!clean || !clean.includes("@")) return false;
  const domain = clean.split("@").pop() || "";
  if (PLACEHOLDER_EMAIL_DOMAINS.has(domain)) return true;
  return PLACEHOLDER_EMAIL_TLDS.some(
    (tld) => domain === tld.slice(1) || domain.endsWith(tld),
  );
}

// Guardian email is REQUIRED on CREATE (feature #2 follow-up, 8 Dec 2026):
// parent alerts (absence, fee due, results) can only reach a parent when
// an email is on file, so every NEW student must carry a valid guardian
// email. EDIT grandfathers existing records (10 Dec 2026 re-audit #9):
// an edit that supplies no email keeps the stored value, even when empty
// — see validateGuardianEmailForUpdate below. Shared by the Add/Edit
// student forms, the bulk-import route and StudentService — one message
// everywhere, so client and server can never disagree about what is wrong.
export const GUARDIAN_EMAIL_REQUIRED_MESSAGE =
  "Guardian email is required so absence, fee and result alerts can reach the parent.";

export const GUARDIAN_EMAIL_INVALID_MESSAGE =
  "Please enter a valid guardian email address (e.g. parent@example.com).";

/**
 * Validate a guardian email for UPDATE of an existing student record.
 *
 * Grandfather rule (10 Dec 2026 re-audit #9): the 48 real guardian records
 * predate the email requirement and most have no email on file (e.g. Ahmed
 * Shah — guardian Ayan Shah, phone 0303341057, no email). Forcing an email
 * on EDIT blocked every save of those records unless the admin invented
 * one, so an edit that supplies no email keeps the stored value — even
 * when the stored value is empty. The requirement still applies to NEW
 * students (create) and to any email actually supplied here: a non-empty
 * supplied value must be a valid, non-placeholder address.
 *
 * `supplied` is ONLY what this edit itself provides (flat guardianEmail /
 * email / contacts.email). `stored` is the email already on the record.
 * Returns the email to persist plus an inline error message, or null
 * when the value is acceptable.
 */
export function validateGuardianEmailForUpdate(
  supplied: unknown,
  stored: unknown
): { value: string; error: string | null } {
  const suppliedTrimmed =
    supplied === null || supplied === undefined ? "" : String(supplied).trim();
  if (suppliedTrimmed) {
    return validateGuardianEmail(suppliedTrimmed);
  }
  const storedTrimmed =
    stored === null || stored === undefined ? "" : String(stored).trim();
  return { value: storedTrimmed, error: null };
}

/** Format-only check (no placeholder test — that is separate). */
export function isValidEmailAddress(value: unknown): boolean {
  if (value === null || value === undefined) return false;
  const clean = String(value).trim();
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(clean);
}

/**
 * Validate a guardian email for SAVE (create or update). Returns the
 * trimmed value to store plus an inline error message, or null when the
 * value is valid. Empty is an error here — unlike validateContactField,
 * where email is optional.
 */
export function validateGuardianEmail(value: unknown): {
  value: string;
  error: string | null;
} {
  const raw = value === null || value === undefined ? "" : String(value);
  const trimmed = raw.trim();
  if (!trimmed) {
    return { value: trimmed, error: GUARDIAN_EMAIL_REQUIRED_MESSAGE };
  }
  if (isPlaceholderEmail(trimmed)) {
    return { value: trimmed, error: PLACEHOLDER_EMAIL_MESSAGE };
  }
  if (!isValidEmailAddress(trimmed)) {
    return { value: trimmed, error: GUARDIAN_EMAIL_INVALID_MESSAGE };
  }
  return { value: trimmed, error: null };
}
