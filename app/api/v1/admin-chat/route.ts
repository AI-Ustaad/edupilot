export const dynamic = 'force-dynamic';
import { withAuth, withTenant, withErrorHandler } from "@/route-helpers";
import { withPermission } from "@/lib/auth/rbac";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { createSuccessResponse, createErrorResponse, createApiResponse } from "@/lib/api/response";
import { ChatService } from "@/services/chat.service";
import { UserRepository } from "@/repositories/user.repository";
import { ParentsRepository } from "@/repositories/parents.repository";
import { findPortalParentUid } from "@/lib/chat/portalParent";
import { buildAdminChatMessage } from "@/lib/chat/adminThread";
import type { TenantContext } from "@/types/api";

// Admin chat's own direct connection (29 Dec 2026). One route, one job:
// given a studentId, resolve the portal parent server-side and read or
// append that thread in chat_messages with the exact fields the parent
// side reads (parentId/teacherId/chatId). No client Firestore listener,
// no composite index, no name matching.

async function resolveParentUid(tenantId: string, studentId: string): Promise<string | null> {
  const parents = await new ParentsRepository().findAll(tenantId);
  return findPortalParentUid(parents as any[], studentId);
}

export const GET = withErrorHandler(
  withAuth(
    withTenant(
      withPermission(PERMISSIONS.chat.view)(async (req: Request, context: any) => {
        const { tenantId, user } = context;
        const studentId = new URL(req.url).searchParams.get("studentId");
        if (!studentId) return createErrorResponse(400, "studentId is required");

        const parentUid = await resolveParentUid(tenantId, studentId);
        if (!parentUid) return createSuccessResponse({ parentUid: null, messages: [] });

        // Read by parentId — the same field the parent history filters
        // on — so the admin sees the whole thread even if a parent reply
        // was routed to a different school account. Single-equality
        // query, no composite index needed.
        const messages = await new ChatService().findByTenant(tenantId, {
          parentId: parentUid,
        });
        return createSuccessResponse({ parentUid, messages });
      })
    )
  )
);

export const POST = withErrorHandler(
  withAuth(
    withTenant(
      withPermission(PERMISSIONS.chat.send)(async (req: Request, { tenantId, user }: TenantContext) => {
        const body = await req.json().catch(() => ({}));
        const text = (body.text || body.message || "").trim();
        const studentId = body.studentId;
        if (!text) return createErrorResponse(400, "Message text is required");
        if (!studentId) return createErrorResponse(400, "studentId is required");

        const parentUid = await resolveParentUid(tenantId, studentId);
        if (!parentUid) {
          return createErrorResponse(422, "This parent does not have a portal account yet, so chat cannot reach them.");
        }
        const receiver = (await new UserRepository().findAllByTenant(tenantId))
          .find((u: any) => u.uid === parentUid || u.id === parentUid);
        if (!receiver) {
          return createErrorResponse(422, "This parent does not have a portal account yet, so chat cannot reach them.");
        }

        const fields = buildAdminChatMessage({
          adminUid: user.uid,
          adminRole: user.role,
          parentUid,
          tenantId,
          text,
        });
        const id = await new ChatService().createMessage(fields);
        return createApiResponse(201, {
          id,
          ...fields,
          createdAt: new Date().toISOString(),
        });
      })
    )
  )
);
