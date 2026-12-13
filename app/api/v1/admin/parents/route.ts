export const dynamic = 'force-dynamic';
import { withAuth, withTenant, withErrorHandler } from "@/route-helpers";
import { createSuccessResponse, createErrorResponse } from "@/lib/api/response";
import { withPermission } from "@/lib/auth/rbac";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { ParentsService } from "@/services/parents.service";
import { StudentRepository } from "@/repositories/student.repository";
import { RegisterParentSchema } from "@/validators/parent";
import type { TenantContext } from "@/types/api";
import { buildParentDirectory } from "@/lib/parents/directory";

export const GET = withErrorHandler(
  withAuth(
    withTenant(
      withPermission(PERMISSIONS.parents.manage)(async (req: Request, { tenantId }: TenantContext) => {
        const service = new ParentsService();
        const studentRepo = new StudentRepository();

        // 1. Fetch registered parent accounts & student directory
        const [registeredParentsRes, allStudents] = await Promise.all([
          service.paginate(tenantId, 1, 100).catch(() => ({ data: [], total: 0 })),
          studentRepo.findAll(tenantId).catch(() => []),
        ]);

        const result = buildParentDirectory(registeredParentsRes.data || [], allStudents as any[]);

        return createSuccessResponse(result);
      })
    )
  )
);

export const POST = withErrorHandler(
  withAuth(
    withTenant(
      withPermission(PERMISSIONS.parents.create)(
        async (req: Request, { tenantId, user }: TenantContext) => {
          const body = await req.json();

          const parsed = RegisterParentSchema.safeParse(body);
          if (!parsed.success) {
            return createErrorResponse(400, "Validation failed", parsed.error.errors);
          }

          const { email, password, fullName, phone, studentIds } = parsed.data;

          // F1: account creation is atomic in ParentsService.createParentAccount
          // (Auth user + parent doc + users profile, with rollback and
          // orphan-adoption). The old inline flow created the Auth user
          // first and wrote the documents outside any error handling, so a
          // failure after the Auth call orphaned the login and every retry
          // then failed with auth/email-already-exists — and it never wrote
          // the users profile, so the parent could never log in afterwards.
          // AppErrors thrown by the service (409 duplicate, 400 provider
          // disabled, 500) propagate to withErrorHandler, which returns
          // their status + message verbatim; the client toast surfaces it.
          const service = new ParentsService();
          const uid = await service.createParentAccount(
            { email, password, fullName, phone, studentIds },
            tenantId,
            user.uid
          );

          return createSuccessResponse({ uid }, { message: "Parent created successfully" });
        }
      )
    )
  )
);

