export const dynamic = 'force-dynamic';
import { z } from "zod";
import { withErrorHandler, withAuth, withTenant, withRateLimit } from "@/route-helpers";
import { withPermission } from "@/lib/auth/rbac";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { authRateLimit } from "@/lib/ratelimit";
import { AuthService } from "@/services/auth.service";
import { AuditService } from "@/services/AuditService";
import { logger } from "@/lib/logger/logger";
import { createSuccessResponse, createErrorResponse } from "@/lib/api/response";

const authService = new AuthService();
const auditService = new AuditService();

// T4: the route is admin-only. Any `role` or `tenantId` in the request body is
// ignored — the created user is always a "student" in the caller's tenant.
const RegisterUserSchema = z.object({
  email: z.string().email("Invalid email address"),
  password: z.string().min(8, "Password must be at least 8 characters"),
  name: z.string().min(2, "Name must be at least 2 characters").max(100, "Name must be at most 100 characters"),
});

export const POST = withErrorHandler(
  withRateLimit(authRateLimit)(
    withAuth(
      withTenant(
        withPermission(PERMISSIONS.users.create)(async (req: Request, context: any) => {
          const tenantId: string = context.tenantId;
          const parsed = RegisterUserSchema.safeParse(await req.json());

          if (!parsed.success) {
            return createErrorResponse(
              400,
              "Invalid request data",
              parsed.error.issues.map((issue) => ({ field: issue.path.join("."), message: issue.message }))
            );
          }

          const { email, password } = parsed.data;
          const role = "student";

          try {
            const { uid, user } = await authService.registerUser(email, password, role, tenantId);

            await auditService.log({
              action: "user.registered",
              userId: context.user.uid,
              tenantId,
              entityId: uid,
              entityType: "user",
              metadata: { email, role },
            });

            return createSuccessResponse({ uid, user }, { message: "User registered successfully" });
          } catch (error: unknown) {
            // Never echo internal (e.g. Firebase) error details to the client.
            logger.error("REGISTER_USER_FAILED", { metadata: { tenantId, error } });
            if ((error as { code?: string })?.code === "auth/email-already-in-use") {
              return createErrorResponse(409, "A user with this email already exists");
            }
            return createErrorResponse(400, "Failed to register user");
          }
        })
      )
    )
  )
);
