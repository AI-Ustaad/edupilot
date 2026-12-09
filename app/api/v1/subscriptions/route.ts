export const dynamic = 'force-dynamic';

import { PLANS } from "@/lib/stripe";
import { withErrorHandler, withAuth, withTenant } from "@/route-helpers";
import { withPermission } from "@/lib/auth/rbac";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { createSuccessResponse, createErrorResponse } from "@/lib/api/response";
import { SubscriptionService } from "@/services/subscription.service";
import { resolveAiQuotaLimit } from "@/lib/ai/ai-quota-guard";
import { StudentRepository } from "@/repositories/student.repository";
import { StaffRepository } from "@/repositories/staff.repository";
import { AiUsageRepository } from "@/repositories/ai-usage.repository";
import type { TenantContext } from "@/types/api";

const FREE_PLAN_ID = "free";

const studentRepo = new StudentRepository();
const staffRepo = new StaffRepository();
const aiUsageRepo = new AiUsageRepository();

export const GET = withErrorHandler(
  withAuth(
    withTenant(
      withPermission(PERMISSIONS.subscriptions.view)(async (_req: Request, { tenantId }: TenantContext) => {
        const service = new SubscriptionService();
        const subscription = await service.getSubscription(tenantId);
        // Subscription interface, so it is read via this narrow shape.
        const subDoc = subscription as unknown as {
          planId?: string;
          limits?: { aiMonthlyQuota?: number; maxAiQuota?: number };
        };
        const plan = PLANS[(subDoc.planId || "free") as keyof typeof PLANS] || PLANS.free;

        let studentCount = 0;
        let staffCount = 0;
        let aiCalls = 0;

        try {
          const startOfMonth = new Date();
          startOfMonth.setUTCDate(1);
          startOfMonth.setUTCHours(0, 0, 0, 0);

          // T11: usage counts come from the repositories, not adminDb.
          // Each call falls back independently (as the old per-query
          // .catch(() => empty) did), so one failing count zeroes only itself.
          const safe = async <T>(promise: Promise<T>, fallback: T): Promise<T> => {
            try {
              return await promise;
            } catch {
              return fallback;
            }
          };
          const [studentCountResult, staffCountResult, rawAiDocs] = await Promise.all([
            safe(studentRepo.countNonDeleted(tenantId), 0),
            safe(staffRepo.countNonTerminated(tenantId), 0),
            safe(aiUsageRepo.findByTenant(tenantId), []),
          ]);
          studentCount = studentCountResult;
          staffCount = staffCountResult;

          // Reconcile current calendar month successful AI calls
          const currentMonthDocs = rawAiDocs.filter((data) => {
            if (data.success === false) return false;
            let dateVal: Date | null = null;
            if (data.createdAt?.toDate) dateVal = data.createdAt.toDate();
            else if (data.createdAt) dateVal = new Date(data.createdAt);
            else if ((data.timestamp as { toDate?: () => Date } | undefined)?.toDate) {
              dateVal = (data.timestamp as { toDate: () => Date }).toDate();
            } else if (typeof data.timestamp === "string" || data.timestamp instanceof Date) {
              dateVal = new Date(data.timestamp);
            }
            if (!dateVal || isNaN(dateVal.getTime())) return true;
            return dateVal >= startOfMonth;
          });
          aiCalls = currentMonthDocs.length;
        } catch {
          studentCount = 0;
          staffCount = 0;
          aiCalls = 0;
        }

        // T6: quota comes strictly from the plan or the subscription's
        // explicit custom limit — never from a tenant/email string match.
        // `limits` is a stored document field not present on the
        const planId = subDoc.planId || "free";
        const resolvedLimits = {
          ...subDoc.limits,
          aiMonthlyQuota: resolveAiQuotaLimit(planId, subDoc.limits?.aiMonthlyQuota ?? subDoc.limits?.maxAiQuota),
          maxAiQuota: resolveAiQuotaLimit(planId, subDoc.limits?.maxAiQuota ?? subDoc.limits?.aiMonthlyQuota),
        };

        return createSuccessResponse({
          ...subscription,
          limits: resolvedLimits,
          plan,
          usage: {
            students: studentCount,
            staff: staffCount,
            aiCalls,
          },
        });
      })
    )
  )
);

export const POST = withErrorHandler(
  withAuth(
    withTenant(
      withPermission(PERMISSIONS.subscriptions.update)(async (req: Request, { tenantId, user }: TenantContext) => {
        const { planId } = await req.json();

        if (!PLANS[planId as keyof typeof PLANS]) {
          return createErrorResponse(400, "Invalid plan");
        }

        if (planId !== FREE_PLAN_ID) {
          return createErrorResponse(403, "Paid plans must be activated through the billing checkout flow");
        }

        const service = new SubscriptionService();
        await service.activateSubscription(tenantId, planId, user.uid);
        return createSuccessResponse(null, { message: "Subscription updated" });
      })
    )
  )
);
