// lib/gap/service.ts — tenant-scoped persistence for gap points 2–10.
import { BaseRepository } from "@/repositories/base.repository";
import { FeesRepository } from "@/repositories/fees.repository";
import { StudentRepository } from "@/repositories/student.repository";
import { MarksRepository } from "@/repositories/marks.repository";
import {
  buildConsumerNumber, buildRaastQrPayload, defaulterAgeing, familyBilling,
  biseRegistrationRows, awardListRows, toCsv, complianceStatus, rankTestSeries,
  perLecturePay, reconcilePayments, type GradingScheme,
} from "./core";
import { resolveEmailFrom } from "@/lib/email";
import { getGatewayAvailability } from "@/lib/payments/gateway-config";

export const GAP_COLLECTIONS: Record<string, { collection: string; permission: string }> = {
  "promise-to-pay": { collection: "gap_promise_to_pay", permission: "fees" },
  compliance: { collection: "gap_compliance", permission: "settings" },
  "academy-batches": { collection: "gap_academy_batches", permission: "classes" },
  "academy-tests": { collection: "gap_academy_tests", permission: "exams" },
  "academy-lectures": { collection: "gap_academy_lectures", permission: "payroll" },
};

export interface GapSettings {
  id?: string;
  oneBillPrefix?: string;      // from 1BILL aggregator (owner step)
  raastMerchantId?: string;    // from school's bank (owner step)
  raastMerchantName?: string;
  jazzcashMerchantId?: string; // display only; secrets stay in env
  easypaisaMerchantId?: string;
  tenantMode?: "school" | "academy";
  gradingScheme?: GradingScheme;
  schoolWhatsApp?: string;
  [k: string]: any;
}
const settingsRepo = new BaseRepository<GapSettings>("gap_settings");

export async function getGapSettings(tenantId: string): Promise<GapSettings> {
  const all = await settingsRepo.findAll(tenantId);
  return all[0] || { tenantMode: "school", gradingScheme: "old" };
}
export async function saveGapSettings(tenantId: string, patch: GapSettings): Promise<GapSettings> {
  const clean: GapSettings = {};
  for (const k of ["oneBillPrefix", "raastMerchantId", "raastMerchantName", "jazzcashMerchantId", "easypaisaMerchantId", "tenantMode", "gradingScheme", "schoolWhatsApp"] as const) {
    if (patch[k] !== undefined) (clean as any)[k] = typeof patch[k] === "string" ? (patch[k] as string).trim() : patch[k];
  }
  if (clean.tenantMode && !["school", "academy"].includes(clean.tenantMode)) throw new Error("Invalid tenantMode");
  const existing = await settingsRepo.findAll(tenantId);
  if (existing[0]) { await settingsRepo.update(existing[0].id, clean, tenantId); return { ...existing[0], ...clean }; }
  const id = await settingsRepo.create(clean, tenantId);
  return { id, ...clean };
}

export function emailStatus() {
  const from = resolveEmailFrom();
  const domain = (from.match(/@([^\s>]+)/) || [])[1] || "";
  return {
    from, domain,
    apiKeyConfigured: !!process.env.RESEND_API_KEY,
    fromEnvConfigured: !!process.env.RESEND_FROM_EMAIL?.trim(),
    // Honest: code cannot verify Resend domain status without owner account;
    // test-send result + delivery log are the proof.
    checklist: [
      "Own a domain (e.g. yourschool.edu.pk) — a *.vercel.app address can never be verified",
      "In Resend: Domains → Add domain → add the DKIM/SPF DNS records shown",
      "Wait until Resend shows the domain as Verified",
      "In Vercel env: set RESEND_FROM_EMAIL=EduPilot <noreply@yourdomain> and RESEND_API_KEY from the same Resend account",
      "Redeploy, then use Send Test below and check the delivery log shows 'sent'",
    ],
  };
}

export async function gapInsights(tenantId: string) {
  const [fees, students, marks, settings] = await Promise.all([
    new FeesRepository().findAll(tenantId),
    new StudentRepository().findAll(tenantId),
    new MarksRepository().findAll(tenantId).catch(() => []),
    getGapSettings(tenantId),
  ]);
  const scheme = settings.gradingScheme || "old";
  const families = familyBilling(students as any[], fees as any[]);
  const challanFor = (student: any, fee: any) => {
    const outstanding = Math.max(0, Number(fee?.amountDue ?? (Number(fee?.amount || 0) - Number(fee?.amountPaid || 0))));
    let consumerNumber: string | null = null, raastPayload: string | null = null;
    try { if (settings.oneBillPrefix) consumerNumber = buildConsumerNumber(settings.oneBillPrefix, String(student.rollNumber ?? student.id)); } catch { /* honest null */ }
    try {
      if (settings.raastMerchantId) raastPayload = buildRaastQrPayload({
        merchantId: settings.raastMerchantId, merchantName: settings.raastMerchantName || "School",
        amountPkr: outstanding, reference: consumerNumber || fee?.receiptNumber || student.id,
      });
    } catch { /* honest null */ }
    return { consumerNumber, raastPayload, outstanding };
  };
  const compliance = await new BaseRepository<any>("gap_compliance").findAll(tenantId).catch(() => []);
  const batches = await new BaseRepository<any>("gap_academy_batches").findAll(tenantId).catch(() => []);
  const tests = await new BaseRepository<any>("gap_academy_tests").findAll(tenantId).catch(() => []);
  const lectures = await new BaseRepository<any>("gap_academy_lectures").findAll(tenantId).catch(() => []);
  return {
    settings,
    email: emailStatus(),
    gateways: getGatewayAvailability(),
    ageing: defaulterAgeing(fees as any[]),
    families: families.slice(0, 100),
    students: (students as any[]).map((s) => {
      const fee = (fees as any[]).filter((f) => f.studentId === s.id)
        .sort((a, b) => String(b.feeMonth || "").localeCompare(String(a.feeMonth || "")))[0];
      return {
        id: s.id, name: s.name || `${s.firstName || ""} ${s.lastName || ""}`.trim(),
        classGrade: s.classGrade || s.class || null, rollNumber: s.rollNumber ?? null,
        guardianName: s.guardianName || s.fatherName || null,
        guardianPhone: s.guardianPhone || s.guardian?.phone || s.phone || null,
        latestFee: fee ? { feeMonth: fee.feeMonth, amount: fee.amount, amountPaid: fee.amountPaid, dueDate: fee.dueDate || null, receiptNumber: fee.receiptNumber || null } : null,
        challan: fee ? challanFor(s, fee) : null,
      };
    }),
    bise: {
      registrationCsv: toCsv(biseRegistrationRows(students as any[])),
      awardCsv: toCsv(awardListRows(marks as any[], scheme)),
      awardRows: awardListRows(marks as any[], scheme).slice(0, 100),
      scheme,
    },
    compliance: compliance.map((c: any) => ({ ...c, computedStatus: complianceStatus(c) })),
    academy: {
      batches, tests: tests.map((t: any) => ({ ...t, rankings: rankTestSeries(t.results || []) })),
      lecturePay: perLecturePay(lectures as any[]),
    },
  };
}

export async function reconcileStatement(tenantId: string, statement: { reference: string; amount: number }[]) {
  const [fees, students, settings] = await Promise.all([
    new FeesRepository().findAll(tenantId), new StudentRepository().findAll(tenantId), getGapSettings(tenantId),
  ]);
  const openRefs: any[] = [];
  for (const s of students as any[]) {
    const outstanding = (fees as any[]).filter((f) => f.studentId === s.id)
      .reduce((sum, f) => sum + Math.max(0, Number(f.amountDue ?? (Number(f.amount || 0) - Number(f.amountPaid || 0)))), 0);
    if (outstanding <= 0) continue;
    if (settings.oneBillPrefix) {
      try { openRefs.push({ reference: buildConsumerNumber(settings.oneBillPrefix, String(s.rollNumber ?? s.id)), amount: outstanding, studentId: s.id }); } catch { /* skip */ }
    }
    for (const f of (fees as any[]).filter((x) => x.studentId === s.id && x.receiptNumber)) {
      openRefs.push({ reference: String(f.receiptNumber), amount: outstanding, studentId: s.id });
    }
  }
  return reconcilePayments(openRefs, statement);
}
