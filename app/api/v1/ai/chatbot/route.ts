export const dynamic = 'force-dynamic';
// Gemini generation (25s x 2 attempts) + tenant snapshot can exceed the
// default function duration; match the other AI routes.
export const maxDuration = 60;
import { withAuth, withTenant, withErrorHandler, withOriginCheck, withRateLimit } from "@/route-helpers";
import { aiRateLimit } from "@/lib/ratelimit";
import { createSuccessResponse, createErrorResponse } from "@/lib/api/response";
import { agentRegistry } from "@/lib/ai/agents/AgentRegistry";
import { enforceAiQuota, createAiErrorResponse, recordAiTelemetry } from "@/lib/ai/ai-quota-guard";
import { getTenantContextSnapshot, getStaffRosterSummary, getEnrollmentSummary, getFeeFigures, formatEnrollmentLine, formatFeeLine, formatFeeShort, findClassBreakdown } from "@/lib/ai/tenant-snapshot";
import type { EnrollmentSummary, FeeFigures } from "@/lib/ai/tenant-snapshot";
import { AcademicYearService } from "@/services/academic-year.service";
import { deriveAcademicYearName } from "@/lib/utils/academic-year";
import { resolveSchoolDisplay } from "@/lib/tenant/tenant-display";
import { logger } from "@/lib/logger/logger";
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

        return createSuccessResponse({ answer: cleanAnswer });
      } catch (err: any) {
        // Never silent: provider/key failures must be diagnosable in logs
        // instead of surfacing only as "temporarily unavailable".
        logger.error("AI chatbot provider failed, serving grounded fallback", {
          metadata: { error: err?.message || String(err), tenantId },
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
        let fallbackAnswer = "";
        const qLower = String(question).toLowerCase();

        if (qLower.includes("student") || qLower.includes("enroll") || qLower.includes("count") || qLower.includes("class 1") || qLower.includes("class")) {
          if (qLower.includes("class 1") || qLower.includes("grade 1")) {
            const c1 = findClassBreakdown(enrollment, "1");
            fallbackAnswer =
              enrollment.total === null
                ? `The live student list could not be loaded, so I cannot report current Class 1 enrollment.`
                : c1
                  ? `Class 1 currently has ${c1.total} enrolled students (${c1.sections
                      .map((s) => `${s.count} in Section ${s.section}`)
                      .join(", ")}). Total school enrollment is ${enrollment.total} students.`
                  : `Class 1 has no students on file. Total school enrollment is ${enrollment.total} students.`;
          } else {
            fallbackAnswer =
              enrollment.total === null
                ? `The live student list could not be loaded, so I cannot report current enrollment.`
                : `${schoolName} — ${formatEnrollmentLine(enrollment)} Academic year ${academicYearName} is active.`;
          }
        } else if (qLower.includes("fee") || qLower.includes("collect") || qLower.includes("pending") || qLower.includes("revenue")) {
          fallbackAnswer = formatFeeLine(feeFigures);
        } else if (qLower.includes("teacher") || qLower.includes("staff")) {
          fallbackAnswer = staffAnswer;
        } else if (qLower.includes("year") || qLower.includes("academic") || qLower.includes("term")) {
          fallbackAnswer = `The active academic year across all modules is ${academicYearName}.`;
        } else {
          const enrollmentShort =
            enrollment.total === null
              ? `an enrollment count that could not be loaded`
              : `${enrollment.total} students`;
          fallbackAnswer = `Welcome to ${schoolName} management assistant. Academic year ${academicYearName} is active with ${enrollmentShort} and ${staffShort}. ${formatFeeShort(feeFigures)} How can I assist you further?`;
        }

        await recordAiTelemetry({
          tenantId,
          userId: user.uid,
          featureKey: "chatbot",
          latencyMs: Date.now() - startTime,
          success: true,
        });

        return createSuccessResponse({ answer: fallbackAnswer });
      }
    })
  )
);

// T9: CSRF origin check, then per-IP AI burst limit (10/min).
export const POST = withOriginCheck(withRateLimit(aiRateLimit)(postHandler));
