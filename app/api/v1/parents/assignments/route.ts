export const dynamic = 'force-dynamic';
import { withAuth, withTenant, withErrorHandler } from "@/route-helpers";
import { createSuccessResponse, createErrorResponse, createApiResponse } from "@/lib/api/response";
import { ParentsService } from "@/services/parents.service";
import { AssignmentService } from "@/services/assignment.service";
import { assertParentLinkedToStudent } from "@/lib/lms/parent-scope";
import type { TenantContext } from "@/types/api";
import { withPermission } from '@/lib/auth/rbac';
import { PERMISSIONS } from '@/lib/auth/permissions';

// Parent-scoped assignments: ONLY the linked children's class+section.
// The school-wide GET /api/v1/assignments returns all assignments, so the
// parent role must never be granted assignments.view — this route filters
// server-side and every write validates the linked-child relationship.
export const GET = withErrorHandler(
  withAuth(
    withTenant(
      withPermission(PERMISSIONS.parents.view)(async (req: Request, { tenantId, user }: TenantContext) => {
        const url = new URL(req.url);
        const studentId = url.searchParams.get('studentId') ?? undefined;

        const parentService = new ParentsService();
        let childIds = await parentService.getChildIds(user.uid, tenantId);
        if (studentId) {
          await assertParentLinkedToStudent(user.uid, studentId, tenantId, parentService);
          childIds = [studentId];
        }
        if (childIds.length === 0) return createSuccessResponse([]);

        const assignmentService = new AssignmentService();
        const out: any[] = [];
        for (const id of childIds) {
          const list = await assignmentService.listAssignmentsForStudent(id, tenantId);
          for (const a of list) out.push({ ...a, studentId: id });
        }
        return createSuccessResponse(out);
      })
    )
  )
);

// POST /api/v1/parents/assignments — submit on behalf of a linked child.
// Accepts JSON { assignmentId, studentId, textContent } and/or multipart
// form-data with an optional `file` (plus textContent).
export const POST = withErrorHandler(
  withAuth(
    withTenant(
      withPermission(PERMISSIONS.parents.view)(async (req: Request, { tenantId, user }: TenantContext) => {
        const service = new AssignmentService();
        const contentType = req.headers.get("content-type") || "";

        let assignmentId = "";
        let studentId = "";
        let studentName = "";
        let textContent = "";
        let fileUrl = "";
        let fileName = "";

        if (contentType.includes("multipart/form-data")) {
          const formData = await req.formData();
          assignmentId = String(formData.get("assignmentId") || "");
          studentId = String(formData.get("studentId") || "");
          studentName = String(formData.get("studentName") || "");
          textContent = String(formData.get("textContent") || "");
          const file = formData.get("file") as File | null;
          if (file && (file as any).size > 0) {
            fileUrl = await service.uploadSubmissionFile(file, tenantId, assignmentId, studentId);
            fileName = file.name;
          }
        } else {
          const body = await req.json();
          assignmentId = body.assignmentId || "";
          studentId = body.studentId || "";
          studentName = body.studentName || "";
          textContent = body.textContent || "";
          fileUrl = body.fileUrl || "";
          fileName = body.fileName || "";
        }

        if (!assignmentId || !studentId) {
          return createErrorResponse(400, "assignmentId and studentId are required");
        }
        await assertParentLinkedToStudent(user.uid, studentId, tenantId);

        const result = await service.submitAssignmentContent(
          { assignmentId, studentId, studentName, textContent, fileUrl, fileName },
          tenantId,
          user.uid
        );
        return createApiResponse(201, result, "Assignment submitted successfully");
      })
    )
  )
);
