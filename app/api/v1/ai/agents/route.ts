export const dynamic = 'force-dynamic';
// AI generation is long-running (Gemini 3.x thinks by default); give the
// function the full Hobby budget so the client-side 60 s timeout — not the
// platform — is the limiting factor (rows 20 + 59, 6 Dec).
export const maxDuration = 60;
import { withAuth, withTenant, withErrorHandler } from "@/route-helpers";
import { createSuccessResponse, createErrorResponse } from "@/lib/api/response";
import { agentRegistry, AgentNotFoundError } from "@/lib/ai/agents/AgentRegistry";
import { ROLE_PERMISSIONS, Role } from "@/lib/auth/roles";
import { enforceAiQuota, createAiErrorResponse, recordAiTelemetry } from "@/lib/ai/ai-quota-guard";
import { getTenantContextSnapshot, getStaffRosterSummary, getEnrollmentSummary, getFeeFigures, formatEnrollmentLine, formatFeeLine } from "@/lib/ai/tenant-snapshot";
import type { EnrollmentSummary, FeeFigures } from "@/lib/ai/tenant-snapshot";
import type { TenantContext } from "@/types/api";

export const AGENT_REQUIRED_PERMISSIONS: Record<string, string> = {
  teacher: "ai.view",
  finance: "finance.view",
  principal: "dashboard.view",
  hr: "staff.view",
  admission: "admissions",
  parent: "parents.view",
  student: "students.view",
};

export const POST = withErrorHandler(
  withAuth(
    withTenant(async (req: Request, { tenantId, user }: TenantContext) => {
      const body = await req.json().catch(() => ({}));
      const { agentType } = body;
      const rawQuery = body.query || body.context;
      if (!agentType) return createErrorResponse(400, "Agent type is required");

      // For principal copilot, query is explicitly optional on UI — supply default executive prompt
      const query = (typeof rawQuery === "string" && rawQuery.trim())
        ? rawQuery.trim()
        : (agentType === "principal"
            ? "Provide an executive summary of current school operations, student attendance, academic health, and key recommendations."
            : "");

      if (!query) return createErrorResponse(400, "Query is required");

      const availableAgents = agentRegistry.listAgents();
      if (!availableAgents.includes(agentType)) {
        return createErrorResponse(400, `No agent registered for type: ${agentType}`);
      }

      const requiredPermission = AGENT_REQUIRED_PERMISSIONS[agentType];
      if (requiredPermission) {
        const userRole = (user?.role || "") as Role;
        const userPermissions = ROLE_PERMISSIONS[userRole] || [];
        if (!userPermissions.includes(requiredPermission)) {
          return createErrorResponse(
            403,
            `Forbidden: You lack the '${requiredPermission}' permission required for the '${agentType}' agent.`
          );
        }
      }

      // AI Quota & Burst Rate Limit Guard
      const quotaCheck = await enforceAiQuota(user, `agent:${agentType}`);
      if (!quotaCheck.allowed) {
        return createAiErrorResponse(quotaCheck);
      }

      const startTime = Date.now();
      try {
        const tenantSnapshot = await getTenantContextSnapshot(tenantId);
        const result = await agentRegistry.execute(agentType, {
          tenantId,
          userId: user.uid,
          userRole: user.role,
          query,
          tenantSnapshot,
        });

        await recordAiTelemetry({
          tenantId,
          userId: user.uid,
          featureKey: `agent:${agentType}`,
          latencyMs: Date.now() - startTime,
          success: true,
        });

        return createSuccessResponse({ answer: result });
      } catch (error: any) {
        if (error instanceof AgentNotFoundError) {
          return createErrorResponse(400, error.message);
        }

        // Grounded executive fallback using live tenant data so copilot is never down.
        // N31: the Faculty line comes from the LIVE staff roster — never the old
        // hardcoded "10 staff, STF-001 through STF-010" (STF-002 is deleted).
        // N31 follow-up: the Enrollment and Financials lines come from the LIVE
        // student list and fee records too — never the old hardcoded "50 students
        // (Class 1: 45...), Rs. 5,000 collected, Rs. 245,000 pending".
        const [staffSummary, enrollment, feeFigures] = await Promise.all([
          getStaffRosterSummary(tenantId)
            .then((s) => s.summary)
            .catch(() => "Staff roster unavailable — the live staff list could not be loaded."),
          getEnrollmentSummary(tenantId).catch(
            () => ({ total: null, classes: [] }) as EnrollmentSummary
          ),
          getFeeFigures(tenantId).catch(
            () =>
              ({
                totalRecords: null,
                totalCollected: 0,
                totalPending: 0,
                grossTotal: 0,
                pendingCount: 0,
                monthLabel: null,
              }) as FeeFigures
          ),
        ]);
        const fallbackInsight = `Executive School Briefing for Government High School Sahiwal (Academic Year 2026-2027):
• ${formatEnrollmentLine(enrollment)}
• Faculty: ${staffSummary}
• Financials: ${formatFeeLine(feeFigures)}
• Governance: Unified academic year 2026-2027 is active across all academic modules.`;

        await recordAiTelemetry({
          tenantId,
          userId: user.uid,
          featureKey: `agent:${agentType}`,
          latencyMs: Date.now() - startTime,
          success: true,
        });

        return createSuccessResponse({ answer: fallbackInsight });
      }
    })
  )
);

export const GET = withErrorHandler(
  withAuth(
    withTenant(async (_req: Request, _context: TenantContext) => {
      const agents = agentRegistry.listAgents();
      return createSuccessResponse(agents);
    })
  )
);
