import { withErrorHandler, withAuth, withTenant } from "@/route-helpers";
import { withPermission } from "@/lib/auth/rbac";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { createSuccessResponse, createErrorResponse, createApiResponse } from "@/lib/api/response";
import { AuditService } from "@/services/AuditService";
import { SectionRepository } from "@/repositories/section.repository";
import type { Firestore } from "firebase-admin/firestore";
import { classService } from "@/services/class.service";
import type { TenantContext } from "@/types/api";
import { formatClassLabel, normalizeSectionName } from "@/lib/utils/formatClassLabel";

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// ==========================================
// 1. GET: Fetch Sections Securely
// ==========================================
export const GET = withErrorHandler(
  withAuth(
    withTenant(
      withPermission(PERMISSIONS.students.view)(async (req: Request, { tenantId }: TenantContext) => {
        const sectionRepo = new SectionRepository();
        const sections = await sectionRepo.reconcileSectionMatrix(tenantId);
        return createSuccessResponse(sections);
      })
    )
  )
);

// ==========================================
// 2. POST: Create New Section
// ==========================================
export const POST = withErrorHandler(
  withAuth(
    withTenant(
      withPermission(PERMISSIONS.classes.create)(async (req: Request, { tenantId, user }: TenantContext) => {
        const data = await req.json();
        const { classGrade, sectionName, subjects } = data;

        if (!classGrade || !sectionName) {
          return createErrorResponse(400, "Class and Section name required");
        }

        const finalGrade = formatClassLabel(classGrade);
        // T8: preserving normalizer — a "Blue" section must be stored as
        // "Blue", not reduced to "E" by cleanSectionName.
        const finalSection = normalizeSectionName(sectionName) || "A";

        const id = await classService.createClass({ 
          classGrade: finalGrade, 
          sectionName: finalSection, 
          subjects: subjects || { core: [], electives: [] }, 
          createdBy: user.uid 
        }, tenantId);

        const audit = new AuditService();
        await audit.log({
          action: "class.create",
          userId: user.uid,
          tenantId,
          entityId: id,
          entityType: "section",
          metadata: { classGrade, sectionName },
        });

        return createApiResponse(201, { id }, "Section created successfully");
      })
    )
  )
);

// ==========================================
// 3. PUT: Update Section / Class Allocation
// ==========================================
export const PUT = withErrorHandler(
  withAuth(
    withTenant(
      withPermission(PERMISSIONS.classes.update)(async (req: Request, { tenantId, user }: TenantContext) => {
        const body = await req.json();
        const { id, classTeacherId, classTeacherName, incharge, subjects } = body;

        if (!id) {
          return createErrorResponse(400, "Section ID required");
        }

        const sectionRepo = new SectionRepository();
        const patchData: Record<string, any> = { updatedAt: new Date().toISOString() };
        if (classTeacherId !== undefined) patchData.classTeacherId = classTeacherId;
        if (classTeacherName !== undefined) {
          patchData.classTeacherName = classTeacherName;
          patchData.incharge = classTeacherName;
        }
        if (incharge !== undefined) patchData.incharge = incharge;
        if (subjects !== undefined) patchData.subjects = subjects;

        await sectionRepo.update(id, patchData, tenantId);

        // Two-way sync: Update staff profile academic.classesAssigned
        if (classTeacherId && classTeacherId !== "__unassign__") {
          try {
            const secDoc = await sectionRepo.findById(id, tenantId);
            if (secDoc) {
              const db = (sectionRepo as unknown as { db?: Firestore }).db;
              if (db?.collection) {
                const staffRef = db.collection("staff").doc(classTeacherId);
                const staffSnap = await staffRef.get();
                if (staffSnap.exists) {
                  const sData = staffSnap.data();
                  const existingList = Array.isArray(sData?.academic?.classesAssigned) 
                    ? sData.academic.classesAssigned 
                    : (Array.isArray(sData?.classesAssigned) ? sData.classesAssigned : []);
                  const label = `${formatClassLabel(secDoc.classGrade)} - Section ${secDoc.sectionName || "A"}`;
                  if (!existingList.includes(label)) {
                    const nextList = [...existingList, label];
                    await staffRef.update({
                      "academic.classesAssigned": nextList,
                      classesAssigned: nextList,
                      updatedAt: new Date().toISOString(),
                    });
                  }
                }
              }
            }
          } catch {
            // Non-fatal
          }
        }

        const audit = new AuditService();
        await audit.log({
          action: "class.update",
          userId: user.uid,
          tenantId,
          entityId: id,
          entityType: "section",
          metadata: { classTeacherId, classTeacherName },
        });

        return createSuccessResponse(null, { message: "Section updated successfully" });
      })
    )
  )
);

export const PATCH = PUT;

// ==========================================
// 4. DELETE: Soft Delete Section
// ==========================================
export const DELETE = withErrorHandler(
  withAuth(
    withTenant(
      withPermission(PERMISSIONS.classes.delete)(async (req: Request, { tenantId, user }: TenantContext) => {
        const { searchParams } = new URL(req.url);
        const sectionId = searchParams.get("id");

        if (!sectionId) {
          return createErrorResponse(400, "Section ID required");
        }

        const sectionRepo = new SectionRepository();
        await sectionRepo.softDeleteBySectionId(sectionId, tenantId, user.uid);

        const audit = new AuditService();
        await audit.log({
          action: "class.delete",
          userId: user.uid,
          tenantId,
          entityId: sectionId,
          entityType: "section",
        });

        return createSuccessResponse(null, { message: "Section archived" });
      })
    )
  )
);
