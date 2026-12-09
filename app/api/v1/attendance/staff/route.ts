export const dynamic = 'force-dynamic';
import { withAuth, withTenant, withErrorHandler } from "@/route-helpers";
import { createSuccessResponse, createApiResponse, createErrorResponse } from "@/lib/api/response";
import type { TenantContext } from "@/types/api";
import { StaffAttendanceRepository } from "@/repositories/staff-attendance.repository";
import type { StaffAttendanceInput } from "@/interfaces/IStaffAttendanceRepository";
import { logger } from "@/lib/logger/logger";

// T11: Firestore access lives in StaffAttendanceRepository; this route only
// shapes the HTTP payload. Behaviour is unchanged from the adminDb version:
// GET returns the tenant's records for the date; POST upserts one document
// per staff member (`${staffId}_${date}`, merge) and reports the input count.
const staffAttendanceRepo = new StaffAttendanceRepository();

export const GET = withErrorHandler(
  withAuth(
    withTenant(async (req: Request, { tenantId }: TenantContext) => {
      const url = new URL(req.url);
      const date = url.searchParams.get("date") || new Date().toISOString().split("T")[0];

      try {
        const records = await staffAttendanceRepo.findByTenantAndDate(tenantId, date);
        return createSuccessResponse(records);
      } catch (error: any) {
        logger.error("[StaffAttendanceAPI] Failed to fetch records:", error);
        return createErrorResponse(500, "Failed to fetch staff attendance");
      }
    })
  )
);

export const POST = withErrorHandler(
  withAuth(
    withTenant(async (req: Request, { tenantId, user }: TenantContext) => {
      try {
        const body = await req.json();
        const records: any[] = Array.isArray(body) ? body : (body.records || []);
        const date = body.date || (records[0]?.date) || new Date().toISOString().split("T")[0];

        if (!Array.isArray(records) || records.length === 0) {
          return createErrorResponse(400, "No staff attendance records provided");
        }

        const inputs: StaffAttendanceInput[] = [];
        for (const item of records) {
          const staffId = item.staffId || item.id;
          if (!staffId) continue;
          inputs.push({
            staffId,
            staffName: item.staffName || item.name || item.fullName || "Staff",
            date,
            status: (item.status || "present").toLowerCase(),
            remarks: item.remarks || "",
            createdAt: item.createdAt,
          });
        }

        await staffAttendanceRepo.saveBatch(tenantId, inputs, user?.uid || "admin");

        logger.info("[StaffAttendanceAPI] Successfully saved attendance batch", {
          metadata: { tenantId, date, count: records.length },
        });

        return createApiResponse(201, { count: records.length, date }, "Staff attendance saved successfully");
      } catch (error: any) {
        logger.error("[StaffAttendanceAPI] Failed to save staff attendance:", error);
        return createErrorResponse(500, error.message || "Failed to save staff attendance");
      }
    })
  )
);
