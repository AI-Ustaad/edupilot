export const dynamic = 'force-dynamic';
// Gemini generation (25s x 2 attempts) + tenant snapshot can exceed the
// default function duration; match the other AI routes.
export const maxDuration = 60;
import { withAuth, withTenant, withErrorHandler, withOriginCheck, withRateLimit } from "@/route-helpers";
import { aiRateLimit } from "@/lib/ratelimit";
import { createSuccessResponse, createErrorResponse } from "@/lib/api/response";
import { agentRegistry } from "@/lib/ai/agents/AgentRegistry";
import { GEMINI_LITE_MODEL } from "@/lib/ai/providers/GeminiProvider";
import { enforceAiQuota, createAiErrorResponse, recordAiTelemetry } from "@/lib/ai/ai-quota-guard";
import { getTenantContextSnapshot, getStaffRosterSummary, getEnrollmentSummary, getFeeFigures, formatEnrollmentLine, formatFeeLine, formatFeeShort, findClassBreakdown } from "@/lib/ai/tenant-snapshot";
import type { EnrollmentSummary, FeeFigures } from "@/lib/ai/tenant-snapshot";
import { AcademicYearService } from "@/services/academic-year.service";
import { deriveAcademicYearName } from "@/lib/utils/academic-year";
import { resolveSchoolDisplay } from "@/lib/tenant/tenant-display";
import { logger } from "@/lib/logger/logger";
import { detectQuestionLanguage } from "@/lib/ai/language";
import type { TenantContext } from "@/types/api";

const postHandler = withErrorHandler(
  withAuth(
    withTenant(async (req: Request, { tenantId, user }: TenantContext) => {
      // AI Quota & Burst Rate Limit Guard
      const quotaCheck = await enforceAiQuota(user, "chatbot");
      if (!quotaCheck.allowed) {
        return createAiErrorResponse(quotaCheck);
      }

      const body = await req.json().catch(() => ({}));
      const question = body.question || body.query;
      if (!question) return createErrorResponse(400, "Question is required");

      const startTime = Date.now();
      try {
        const tenantSnapshot = await getTenantContextSnapshot(tenantId);
        const answer = await agentRegistry.execute("teacher", {
          tenantId,
          userId: user.uid,
          userRole: user.role,
          query: question,
          tenantSnapshot,
        }, {
          // Interactive chat on the lite tier, one 45 s attempt: the
          // 3.8-flash default at 25 s x 2 timed out live (29 Dec) and
          // the fallback below masked it as a generic briefing.
          model: GEMINI_LITE_MODEL,
          timeoutMs: 45000,
          maxRetries: 1,
        });

        await recordAiTelemetry({
          tenantId,
          userId: user.uid,
          featureKey: "chatbot",
          latencyMs: Date.now() - startTime,
          success: true,
        });

        const cleanAnswer = String(answer || "")
          .replace(/^-{3,}\s*$/gm, "")
          .replace(/^#{1,6}\s+/gm, "")
          .trim();

        return createSuccessResponse({ answer: cleanAnswer, fallback: false });
      } catch (err: any) {
        // Never silent: provider/key failures must be diagnosable in logs
        // instead of surfacing only as "temporarily unavailable".
        logger.error("AI chatbot provider failed, serving grounded fallback", {
          metadata: { error: err?.message || String(err), status: err?.status ?? err?.details?.status, tenantId },
        });
        // High-quality grounded fallback using live tenant snapshot so assistant is never down.
        // N31: staff answers come from the LIVE roster — never the old hardcoded
        // "10 staff, STF-001 through STF-010" (STF-002 is deleted).
        const staffRoster = await getStaffRosterSummary(tenantId).catch(() => null);
        const staffAnswer = staffRoster
          ? (staffRoster.count > 0
            ? `There are ${staffRoster.count} active staff members ${staffRoster.idPhrase}. Roster: ${staffRoster.rosterLine}.`
            : `There are no active staff members on file.`)
          : `The live staff roster could not be loaded, so I cannot list current staff members.`;
        const staffShort = staffRoster
          ? (staffRoster.count > 0
            ? `${staffRoster.count} staff members ${staffRoster.idPhrase}`
            : `no staff members on file`)
          : `a staff roster that could not be loaded`;
        // N31 follow-up: enrolment and fee answers come from the LIVE student
        // list and fee records — never the old hardcoded "50 students
        // (Class 1: 45...), Rs. 5,000 collected, Rs. 245,000 pending".
        const enrollment = await getEnrollmentSummary(tenantId).catch(
          () => ({ total: null, classes: [] }) as EnrollmentSummary
        );
        const feeFigures = await getFeeFigures(tenantId).catch(
          () =>
            ({
              totalRecords: null,
              totalCollected: 0,
              totalPending: 0,
              grossTotal: 0,
              pendingCount: 0,
              monthLabel: null,
            }) as FeeFigures
        );
        // T2: the year in fallback answers comes from the tenant's current
        // academic year (record, else derived) — never a literal. A failed
        // lookup falls back to the pure derivation from today.
        const academicYearName = await new AcademicYearService()
          .getCurrentAcademicYear(tenantId)
          .then((y) => y.name)
          .catch(() => deriveAcademicYearName(new Date()));
        // T6: the school name in fallback answers comes from the tenant's
        // own stored data (neutral "Your School" when unconfigured) —
        // never a hardcoded school, and never an invented enrolment/year.
        const schoolName = await resolveSchoolDisplay(tenantId).then((d) => d.name).catch(() => "Your School");
        // Fallback must be LABELLED as fallback (never passed off as an
        // AI answer) and must reply in the question's language/script.
        const q = String(question);
        const qLower = q.toLowerCase();
        const lang = detectQuestionLanguage(q);
        const isUrduScript = lang === "urdu-script";
        const isRomanUrdu = lang === "roman-urdu";
        const label = isUrduScript
          ? "(نوٹ: AI provider اس وقت جواب نہیں دے سکا — یہ live school data پر مبنی fallback جواب ہے۔) "
          : isRomanUrdu
            ? "(Note: AI provider is waqt jawab nahi de saka — ye live school data par mabni fallback jawab hai.) "
            : "(Note: the AI provider could not answer right now — this is a fallback answer from live school data.) ";
        const staffAnswerRoman = staffRoster
          ? (staffRoster.count > 0
            ? `Is waqt ${staffRoster.count} active staff members hain ${staffRoster.idPhrase}. Roster: ${staffRoster.rosterLine}.`
            : `Koi active staff member record par nahi hai.`)
          : `Live staff roster load nahi ho saka, is liye staff ki list nahi bata sakta.`;
        const wantsClass1 = qLower.includes("class 1") || qLower.includes("grade 1") || q.includes("کلاس 1") || q.includes("پہلی کلاس");
        const wantsFee = /fee|collect|pending|revenue/.test(qLower) || q.includes("فیس");
        const wantsStaff = /teacher|staff|ustad/.test(qLower) || q.includes("استاد") || q.includes("عملہ") || q.includes("اساتذہ");
        const wantsStudents = /student|enroll|count|class|talib|bachay/.test(qLower) || q.includes("طالب") || q.includes("طلبہ") || q.includes("بچے");
        const wantsYear = /year|academic|term|saal/.test(qLower) || q.includes("سال");
        let fallbackAnswer = "";
        if (wantsClass1) {
          const c1 = findClassBreakdown(enrollment, "1");
          fallbackAnswer =
            enrollment.total === null
              ? (isUrduScript || isRomanUrdu ? "Live student list load nahi ho saki, is liye Class 1 ki tadaad nahi bata sakta." : "The live student list could not be loaded, so I cannot report current Class 1 enrollment.")
              : c1
                ? (isUrduScript
                    ? `کلاس 1 میں اس وقت ${c1.total} طلبہ ہیں (${c1.sections.map((s) => `Section ${s.section}: ${s.count}`).join(", ")})۔ کل طلبہ: ${enrollment.total}۔`
                    : isRomanUrdu
                      ? `Class 1 mein is waqt ${c1.total} talib ilm hain (${c1.sections.map((s) => `Section ${s.section}: ${s.count}`).join(", ")}). Kul talib ilm: ${enrollment.total}.`
                      : `Class 1 currently has ${c1.total} enrolled students (${c1.sections.map((s) => `${s.count} in Section ${s.section}`).join(", ")}). Total school enrollment is ${enrollment.total} students.`)
                : (isUrduScript ? `کلاس 1 میں کوئی طالب علم نہیں۔ کل طلبہ: ${enrollment.total}۔` : isRomanUrdu ? `Class 1 mein koi talib ilm nahi hai. Kul talib ilm: ${enrollment.total}.` : `Class 1 has no students on file. Total school enrollment is ${enrollment.total} students.`);
        } else if (wantsFee) {
          fallbackAnswer = isUrduScript
            ? `فیس کی صورتحال (live data): ${formatFeeLine(feeFigures)}`
            : isRomanUrdu
              ? `Fees ki surat-e-haal (live data): kul ${feeFigures.totalRecords ?? 0} fee records, Rs ${Number(feeFigures.totalCollected || 0).toLocaleString()} jama, Rs ${Number(feeFigures.totalPending || 0).toLocaleString()} pending (${feeFigures.pendingCount} accounts).`
              : formatFeeLine(feeFigures);
        } else if (wantsStaff) {
          fallbackAnswer = isUrduScript && staffRoster && staffRoster.count > 0
            ? `اس وقت ${staffRoster.count} active staff members ہیں ${staffRoster.idPhrase}۔ Roster: ${staffRoster.rosterLine}۔`
            : isRomanUrdu ? staffAnswerRoman : staffAnswer;
        } else if (wantsStudents) {
          fallbackAnswer =
            enrollment.total === null
              ? (isUrduScript || isRomanUrdu ? "Live student list load nahi ho saki, is liye tadaad nahi bata sakta." : "The live student list could not be loaded, so I cannot report current enrollment.")
              : isUrduScript
                ? `${schoolName} — کل ${enrollment.total} طلبہ داخل ہیں۔ تعلیمی سال ${academicYearName} جاری ہے۔`
                : isRomanUrdu
                  ? `${schoolName} — kul ${enrollment.total} talib ilm dakhil hain. Taleemi saal ${academicYearName} jari hai.`
                  : `${schoolName} — ${formatEnrollmentLine(enrollment)} Academic year ${academicYearName} is active.`;
        } else if (wantsYear) {
          fallbackAnswer = isUrduScript
            ? `جاری تعلیمی سال ${academicYearName} ہے۔`
            : isRomanUrdu
              ? `Jari taleemi saal ${academicYearName} hai.`
              : `The active academic year across all modules is ${academicYearName}.`;
        } else {
          const enrollmentShort =
            enrollment.total === null
              ? (isUrduScript ? "طلبہ کی تعداد load nahi ho saki" : "an enrollment count that could not be loaded")
              : isUrduScript ? `${enrollment.total} طلبہ` : isRomanUrdu ? `${enrollment.total} talib ilm` : `${enrollment.total} students`;
          fallbackAnswer = isUrduScript
            ? `${schoolName} — تعلیمی سال ${academicYearName} جاری ہے، ${enrollmentShort} اور ${staffShort}۔ ${formatFeeShort(feeFigures)} اپنا سوال دوبارہ پوچھیں، AI provider بحال ہوتے ہی مکمل جواب ملے گا۔`
            : isRomanUrdu
              ? `${schoolName} — taleemi saal ${academicYearName} jari hai, ${enrollmentShort} hain. Fees: Rs ${Number(feeFigures.totalCollected || 0).toLocaleString()} jama, Rs ${Number(feeFigures.totalPending || 0).toLocaleString()} pending. Apna sawal dobara poochain, AI provider bahal hotay hi mukammal jawab milay ga.`
              : `Welcome to ${schoolName} management assistant. Academic year ${academicYearName} is active with ${enrollmentShort} and ${staffShort}. ${formatFeeShort(feeFigures)} Please ask again in a moment for a full AI answer.`;
        }
        fallbackAnswer = label + fallbackAnswer;

        await recordAiTelemetry({
          tenantId,
          userId: user.uid,
          featureKey: "chatbot",
          latencyMs: Date.now() - startTime,
          success: false,
          error: err?.message || String(err),
        });

        return createSuccessResponse({ answer: fallbackAnswer, fallback: true });
      }
    })
  )
);

// T9: CSRF origin check, then per-IP AI burst limit (10/min).
export const POST = withOriginCheck(withRateLimit(aiRateLimit)(postHandler));
