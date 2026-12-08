// lib/lms/parent-scope.ts
// Shared parent-scoping guard for LMS routes/services (Top 10 #6).
// A parent may only read/write LMS data for students linked to their portal
// account (parent doc `studentIds`, resolved by Auth UID — PR #99 linking fix).
// Never trust a client-supplied studentId alone.
import { ParentsService } from "@/services/parents.service";
import { ForbiddenException } from "@/errors/AppError";

export async function assertParentLinkedToStudent(
  parentUid: string,
  studentId: string,
  tenantId: string,
  parentsService: ParentsService = new ParentsService()
): Promise<void> {
  const linked = await parentsService.isParentOf(parentUid, studentId, tenantId);
  if (!linked) {
    throw new ForbiddenException("Access denied: student is not linked to this parent account");
  }
}
