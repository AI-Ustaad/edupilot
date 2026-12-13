// lib/gap/core.ts — Gap points 2–10 pure logic (no I/O, fully unit-tested).
// Free/code-side only: no paid service, no credential is required here.
// Owner steps (merchant account, domain verification) stay owner steps.

// ---------- 2. Fee rails: 1BILL consumer number + Raast EMVCo QR ----------
export function luhnCheckDigit(digits: string): string {
  let sum = 0;
  const d = digits.replace(/\D/g, "");
  for (let i = 0; i < d.length; i++) {
    let n = Number(d[d.length - 1 - i]);
    if (i % 2 === 0) { n *= 2; if (n > 9) n -= 9; }
    sum += n;
  }
  return String((10 - (sum % 10)) % 10);
}
/** 1BILL-style consumer number: biller prefix + zero-padded student ref + Luhn check digit. */
export function buildConsumerNumber(prefix: string, studentRef: string): string {
  const p = (prefix || "").replace(/\D/g, "");
  const ref = (studentRef || "").replace(/\D/g, "").padStart(8, "0").slice(-8);
  if (!p) throw new Error("1BILL biller prefix not configured");
  const body = p + ref;
  return body + luhnCheckDigit(body);
}
export function isValidConsumerNumber(num: string): boolean {
  const d = (num || "").replace(/\D/g, "");
  return d.length >= 10 && luhnCheckDigit(d.slice(0, -1)) === d.slice(-1);
}
function emv(id: string, value: string): string {
  return id + String(value.length).padStart(2, "0") + value;
}
export function crc16Ccitt(input: string): string {
  let crc = 0xffff;
  for (let i = 0; i < input.length; i++) {
    crc ^= input.charCodeAt(i) << 8;
    for (let b = 0; b < 8; b++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, "0");
}
/**
 * Raast dynamic QR payload (EMVCo merchant-presented format, SBP Raast
 * scheme id in merchant account info template 26). Amount/reference are
 * embedded so any Raast-enabled bank/wallet app pre-fills the payment.
 * Requires the school's Raast merchant IBAN/alias from its bank — code
 * only generates the payload; it never invents a merchant account.
 */
export function buildRaastQrPayload(opts: {
  merchantId: string; merchantName: string; city?: string;
  amountPkr?: number; reference?: string; dynamic?: boolean;
}): string {
  if (!opts.merchantId?.trim()) throw new Error("Raast merchant ID not configured");
  const mai = emv("00", "pk.com.raast") + emv("01", opts.merchantId.trim());
  let payload =
    emv("00", "01") +
    emv("01", opts.dynamic === false ? "11" : "12") +
    emv("26", mai) +
    emv("52", "8299") + // education MCC
    emv("53", "586"); // PKR
  if (opts.amountPkr && opts.amountPkr > 0) payload += emv("54", opts.amountPkr.toFixed(2));
  payload += emv("58", "PK") + emv("59", (opts.merchantName || "School").slice(0, 25)) +
    emv("60", (opts.city || "Pakistan").slice(0, 15));
  if (opts.reference) payload += emv("62", emv("05", opts.reference.slice(0, 25)));
  payload += "6304";
  return payload + crc16Ccitt(payload);
}
export function verifyEmvPayload(payload: string): boolean {
  if (!payload || payload.length < 8) return false;
  return crc16Ccitt(payload.slice(0, -4)) === payload.slice(-4).toUpperCase();
}
/** Reconciliation: match bank/wallet statement references to open fee references. */
export function reconcilePayments(
  openRefs: { reference: string; amount: number; studentId?: string }[],
  statement: { reference: string; amount: number }[]
) {
  const byRef = new Map(openRefs.map((r) => [r.reference.replace(/\D/g, ""), r]));
  const matched: any[] = [], unmatched: any[] = [], amountMismatch: any[] = [];
  for (const line of statement) {
    const hit = byRef.get((line.reference || "").replace(/\D/g, ""));
    if (!hit) unmatched.push(line);
    else if (Math.abs(hit.amount - line.amount) > 0.01) amountMismatch.push({ ...line, expected: hit.amount, studentId: hit.studentId });
    else matched.push({ ...line, studentId: hit.studentId });
  }
  return { matched, unmatched, amountMismatch };
}

// ---------- WhatsApp free tier: wa.me deep links + Urdu templates ----------
export function normalizePkPhone(phone: string): string | null {
  let d = String(phone ?? "").replace(/\D/g, "");
  if (d.startsWith("0092")) d = d.slice(4);
  if (d.length === 11 && d.startsWith("03")) d = "92" + d.slice(1);
  else if (d.length === 10 && d.startsWith("3")) d = "92" + d; // missing trunk 0, unambiguous mobile
  return /^923\d{9}$/.test(d) ? d : null;
}
/** Honest reason a wa.me link cannot be built, or null when the number is usable. */
export function pkPhoneProblem(phone: string | null | undefined): string | null {
  const raw = String(phone ?? "").trim();
  if (!raw) return "No mobile on record";
  if (normalizePkPhone(raw)) return null;
  const d = raw.replace(/\D/g, "");
  if (d.length < 10 || (d.length === 10 && d.startsWith("0"))) return `Mobile too short (${d.length} digits) — fix in record`;
  if (/^(0?)(2|4|5|6|7|8|9)/.test(d) || d.startsWith("92") && d[2] !== "3") return "Not a mobile number (landline?)";
  return "Mobile format not recognised — fix in record";
}
/** Canonical student display name (records store fullName; legacy name/first+last). */
export function studentDisplayName(s: any): string {
  return (s?.fullName || s?.name || s?.studentName ||
    `${s?.firstName || ""} ${s?.lastName || ""}`.trim() || "").trim();
}
export function waMeLink(phone: string, message: string): string | null {
  const n = normalizePkPhone(phone);
  return n ? `https://wa.me/${n}?text=${encodeURIComponent(message)}` : null;
}
export const WA_TEMPLATES = {
  feeDue: (school: string, student: string, amount: number, month: string) =>
    `السلام علیکم! ${school} کی جانب سے اطلاع: ${student} کی ${month} کی فیس Rs ${amount.toLocaleString()} واجب الادا ہے۔ براہ کرم جلد ادائیگی کریں۔ شکریہ۔`,
  absence: (school: string, student: string, date: string) =>
    `السلام علیکم! ${school} کی جانب سے اطلاع: ${student} آج ${date} کو اسکول سے غیر حاضر ہے۔ براہ کرم وجہ سے آگاہ کریں۔`,
  result: (school: string, student: string) =>
    `السلام علیکم! ${school} کی جانب سے اطلاع: ${student} کا نتیجہ جاری ہو گیا ہے۔ تفصیلات کے لیے اسکول سے رابطہ کریں یا پیرنٹ پورٹل دیکھیں۔`,
  admissionFollowUp: (school: string, student: string) =>
    `السلام علیکم! ${school} میں ${student} کے داخلے کے سلسلے میں رابطہ کر رہے ہیں۔ براہ کرم بتائیں کہ آپ کب اسکول تشریف لائیں گے؟`,
};

// ---------- 5. Defaulter ageing + family billing ----------
export type AgeingBucket = "current" | "d30" | "d60" | "d90" | "d90plus";
export function ageingBucket(dueDateIso: string | undefined, now = new Date()): AgeingBucket {
  if (!dueDateIso) return "current";
  const days = Math.floor((now.getTime() - new Date(dueDateIso).getTime()) / 86400000);
  if (days <= 0) return "current";
  if (days <= 30) return "d30";
  if (days <= 60) return "d60";
  if (days <= 90) return "d90";
  return "d90plus";
}
export interface FeeLike { studentId?: string; studentName?: string; amount?: number; amountDue?: number; amountPaid?: number; dueDate?: string; feeMonth?: string; status?: string; [k: string]: any }
/**
 * Canonical pending derivation — MUST mirror resolveFeeRecordAmounts in
 * lib/aggregations/shared-metrics.ts (dashboard/fees totals): stored
 * amountDue is denormalised and can go stale, so pending is always
 * assessed - collected; paid records owe 0. Trusting amountDue made
 * ageing disagree with the dashboard.
 */
export function feeOutstanding(f: FeeLike): number {
  const status = String(f.status || f.financial?.status || "").toLowerCase().trim();
  if (status === "paid") return 0;
  const rawAssessed = Number(f.amount ?? f.financial?.amount ?? (f as any).paymentDetails?.amount ?? 0);
  const assessed = rawAssessed > 0 ? rawAssessed : 5000;
  const collected = Math.max(0, Number(f.amountPaid ?? f.financial?.amountPaid ?? 0));
  return Math.max(0, assessed - collected);
}
export const AGEING_BUCKETS: AgeingBucket[] = ["current", "d30", "d60", "d90", "d90plus"];
export function ageingTotal(buckets: Record<string, { amount: number }>): number {
  return AGEING_BUCKETS.reduce((sum, k) => sum + (buckets?.[k]?.amount || 0), 0);
}
export function defaulterAgeing(fees: FeeLike[], now = new Date()) {
  const buckets: Record<AgeingBucket, { count: number; amount: number; rows: any[] }> = {
    current: { count: 0, amount: 0, rows: [] }, d30: { count: 0, amount: 0, rows: [] },
    d60: { count: 0, amount: 0, rows: [] }, d90: { count: 0, amount: 0, rows: [] },
    d90plus: { count: 0, amount: 0, rows: [] },
  };
  for (const f of fees) {
    const out = feeOutstanding(f);
    if (out <= 0) continue;
    const b = ageingBucket(f.dueDate || f.financial?.dueDate, now);
    buckets[b].count++; buckets[b].amount += out;
    buckets[b].rows.push({ studentId: f.studentId, studentName: f.studentName, feeMonth: f.feeMonth, outstanding: out, dueDate: f.dueDate || f.financial?.dueDate || null });
  }
  return buckets;
}
/** Siblings grouped by guardian phone (fallback guardian name). */
export function familyBilling(students: any[], fees: FeeLike[]) {
  const byStudent = new Map<string, number>();
  for (const f of fees) if (f.studentId) byStudent.set(f.studentId, (byStudent.get(f.studentId) || 0) + feeOutstanding(f));
  const families = new Map<string, any>();
  for (const s of students) {
    const phone = s.guardianPhone || s.guardian?.phone || s.phone || "";
    const key = normalizePkPhone(phone) || (s.guardianName || s.fatherName || s.id);
    if (!families.has(key)) families.set(key, { guardianName: s.guardianName || s.fatherName || "—", guardianPhone: phone || null, children: [], totalOutstanding: 0 });
    const fam = families.get(key);
    const out = byStudent.get(s.id) || 0;
    fam.children.push({ studentId: s.id, name: studentDisplayName(s), classGrade: s.classGrade || s.class || null, outstanding: out });
    fam.totalOutstanding += out;
  }
  return [...families.values()].sort((a, b) => b.totalOutstanding - a.totalOutstanding);
}

// ---------- 6. BISE board pack ----------
export const GRADING_SCHEMES = {
  old: [ // classic A-1..F
    { min: 80, grade: "A-1" }, { min: 70, grade: "A" }, { min: 60, grade: "B" },
    { min: 50, grade: "C" }, { min: 40, grade: "D" }, { min: 33, grade: "E" }, { min: 0, grade: "F" },
  ],
  new10: [ // IBCC-style 10-point (configurable; verify per board/session)
    { min: 95, grade: "A++" }, { min: 90, grade: "A+" }, { min: 85, grade: "A" },
    { min: 80, grade: "B++" }, { min: 75, grade: "B+" }, { min: 70, grade: "B" },
    { min: 60, grade: "C" }, { min: 50, grade: "D" }, { min: 40, grade: "E" }, { min: 0, grade: "F" },
  ],
} as const;
export type GradingScheme = keyof typeof GRADING_SCHEMES;
export function gradeFor(percent: number, scheme: GradingScheme = "old"): string {
  for (const row of GRADING_SCHEMES[scheme]) if (percent >= row.min) return row.grade;
  return "F";
}
export function toCsv(rows: Record<string, any>[], columns?: string[]): string {
  const cols = columns || [...new Set(rows.flatMap((r) => Object.keys(r)))];
  const esc = (v: any) => { const s = v === null || v === undefined ? "" : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  return [cols.join(","), ...rows.map((r) => cols.map((c) => esc(r[c])).join(","))].join("\n");
}
export function biseRegistrationRows(students: any[]) {
  return students.map((s, i) => ({
    Sr: i + 1,
    StudentName: studentDisplayName(s),
    FatherName: s.fatherName || "",
    DateOfBirth: s.dateOfBirth || s.dob || "",
    Gender: s.gender || "",
    Class: s.classGrade || s.class || "",
    Section: s.section || "",
    RollNo: s.rollNumber ?? s.rollNo ?? "",
    BoardRollNo: s.boardRollNo || "",
    RegistrationNo: s.registrationNo || "",
    CNIC_BForm: s.bForm || s.cnic || "",
    GuardianPhone: s.guardianPhone || s.guardian?.phone || "",
  }));
}
export function awardListRows(marks: any[], scheme: GradingScheme = "old") {
  const byStudent = new Map<string, any>();
  const seen = new Map<string, any>();
  for (const m of marks) {
    // Dedupe duplicate records for same student+subject+term (real mark beats 0 placeholder)
    const dk = `${m.studentId || m.studentName}|${String(m.subject||"").toLowerCase()}|${String(m.term||m.examType||"").toLowerCase()}`;
    const val = Number(m.marksObtained ?? m.theoryObtained ?? m.obtainedMarks ?? m.marks ?? 0);
    const prev = seen.get(dk);
    if (prev && Number(prev.marksObtained ?? prev.theoryObtained ?? prev.obtainedMarks ?? prev.marks ?? 0) >= val) continue;
    seen.set(dk, m);
  }
  for (const m of seen.values()) {
    const key = m.studentId || m.studentName;
    if (!byStudent.has(key)) byStudent.set(key, { StudentName: m.studentName || m.fullName || "", Class: m.classGrade || "", subjects: {} as Record<string, number>, obtained: 0, total: 0 });
    const row = byStudent.get(key);
    const theory = Number(m.marksObtained ?? m.theoryObtained ?? m.obtainedMarks ?? m.marks ?? 0);
    const practical = Number(m.practicalObtained ?? 0);
    const max = Number(m.totalMarks ?? m.maxMarks ?? 100);
    row.subjects[m.subject || "Subject"] = theory + practical;
    row.obtained += theory + practical; row.total += max;
  }
  return [...byStudent.values()]
    .map((r) => ({ ...r, percent: r.total ? Math.round((r.obtained / r.total) * 10000) / 100 : 0 }))
    .sort((a, b) => b.percent - a.percent)
    .map((r, i) => ({ Position: i + 1, StudentName: r.StudentName, Class: r.Class, Obtained: r.obtained, Total: r.total, Percent: r.percent, Grade: gradeFor(r.percent, scheme), ...r.subjects }));
}

// ---------- 9. Compliance tracker ----------
export function complianceStatus(item: { dueDate?: string; status?: string }, now = new Date()): "done" | "overdue" | "due-soon" | "pending" {
  if (item.status === "done") return "done";
  if (!item.dueDate) return "pending";
  const days = Math.floor((new Date(item.dueDate).getTime() - now.getTime()) / 86400000);
  if (days < 0) return "overdue";
  if (days <= 30) return "due-soon";
  return "pending";
}
export const DEFAULT_COMPLIANCE_ITEMS = [
  { title: "PEPRIS e-licence renewal", category: "PEPRIS" },
  { title: "School registration certificate renewal", category: "SED" },
  { title: "Building fitness certificate", category: "SED" },
  { title: "Fire safety certificate", category: "Safety" },
  { title: "BISE affiliation / board registration", category: "BISE" },
  { title: "Staff verification records", category: "SED" },
  { title: "Fee structure approval record", category: "SED" },
  { title: "Student enrolment return (DEA)", category: "DEA" },
];

// ---------- 10. Academy mode ----------
export function rankTestSeries(results: { studentId: string; studentName: string; obtained: number; total: number }[]) {
  const sorted = [...results].map((r) => ({ ...r, percent: r.total ? Math.round((r.obtained / r.total) * 10000) / 100 : 0 }))
    .sort((a, b) => b.percent - a.percent || b.obtained - a.obtained);
  let rank = 0, prev = -1;
  return sorted.map((r, i) => { if (r.percent !== prev) { rank = i + 1; prev = r.percent; } return { ...r, rank }; });
}
export function perLecturePay(lectures: { teacherId: string; teacherName?: string; ratePerLecture: number; count?: number }[]) {
  const byTeacher = new Map<string, any>();
  for (const l of lectures) {
    const cur = byTeacher.get(l.teacherId) || { teacherId: l.teacherId, teacherName: l.teacherName || "", lectures: 0, amount: 0 };
    const n = l.count ?? 1;
    cur.lectures += n; cur.amount += n * Number(l.ratePerLecture || 0);
    byTeacher.set(l.teacherId, cur);
  }
  return [...byTeacher.values()];
}

// ---------- 8. Offline queue (pure logic; storage in client component) ----------
export interface QueuedAction { id: string; kind: "attendance" | "marks"; payload: any; queuedAt: string; }
export function enqueueAction(queue: QueuedAction[], action: QueuedAction): QueuedAction[] {
  const key = (a: QueuedAction) => `${a.kind}:${a.payload?.studentId || ""}:${a.payload?.date || a.payload?.examId || ""}:${a.payload?.subject || ""}`;
  return [...queue.filter((a) => key(a) !== key(action)), action];
}
/** Server wins: conflicting queued items are dropped with a notice list. */
export function resolveSync(queue: QueuedAction[], serverState: Record<string, any>) {
  const toApply: QueuedAction[] = [], conflicts: QueuedAction[] = [];
  for (const a of queue) {
    const serverKey = `${a.kind}:${a.payload?.studentId || ""}:${a.payload?.date || a.payload?.examId || ""}`;
    if (serverState[serverKey] && serverState[serverKey].updatedAt > a.queuedAt) conflicts.push(a);
    else toApply.push(a);
  }
  return { toApply, conflicts };
}

// ---------- 4. Admissions CRM helpers ----------
export const ADMISSION_SOURCES = ["public-portal", "walk-in", "phone", "whatsapp", "facebook", "referral", "other"] as const;
export function overdueFollowUps(apps: any[], now = new Date()) {
  return apps.filter((a) => a.followUpDate && !["enrolled", "rejected"].includes(a.stage) &&
    new Date(a.followUpDate).getTime() < now.getTime())
    .sort((a, b) => String(a.followUpDate).localeCompare(String(b.followUpDate)));
}
