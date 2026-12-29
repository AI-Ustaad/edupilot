export const dynamic = 'force-dynamic';
import { withAuth, withTenant, withErrorHandler } from "@/route-helpers";
import { withPermission } from "@/lib/auth/rbac";
import { isSuperAdmin } from "@/lib/auth/rbac-guard";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { createSuccessResponse, createErrorResponse, createApiResponse } from "@/lib/api/response";
import { ChatService } from "@/services/chat.service";
import { UserRepository } from "@/repositories/user.repository";
import { ParentsRepository } from "@/repositories/parents.repository";
import { findPortalParentUid } from "@/lib/chat/portalParent";
import type { TenantContext } from "@/types/api";

// When a parent writes to the school without naming a recipient, resolve the
// tenant admin server-side. Never trust a client-supplied admin uid.
// Audit 29 Dec 2026 (round 2): resolve a student's portal parent by the
// parent document's studentIds link — never by guardian/portal name and
// never via student.parentId (student records do not carry it).
export async function resolvePortalParentForStudent(tenantId: string, studentId: string): Promise<string | null> {
  const parents = await new ParentsRepository().findAll(tenantId);
  return findPortalParentUid(parents as any[], studentId);
}

export async function resolveParentChatAdmin(tenantId: string): Promise<string | null> {
  const userRepo = new UserRepository();
  const users = await userRepo.findAllByTenant(tenantId);
  const admin = users.find((u: any) =>
    ["admin", "schoolAdmin"].includes(u.role) || isSuperAdmin(u.role)
  );
  return admin?.uid || null;
}

export const GET = withErrorHandler(
  withAuth(
    withTenant(
      withPermission(PERMISSIONS.chat.view)(async (req: Request, context: any) => {
        const { tenantId, user } = context;
        const { searchParams } = new URL(req.url);
        const chatId = searchParams.get("chatId");
        const receiverId = searchParams.get("receiverId");
        const teacherId = searchParams.get("teacherId");
        const parentId = searchParams.get("parentId");
        const studentId = searchParams.get("studentId");
        const resolveStudentId = searchParams.get("resolveStudentId");

        if (resolveStudentId) {
          const parentUid = await resolvePortalParentForStudent(tenantId, resolveStudentId);
          return createSuccessResponse({ parentUid });
        }

        let resolvedChatId = chatId;
        if (!resolvedChatId && studentId && user?.uid) {
          const parentUid = await resolvePortalParentForStudent(tenantId, studentId);
          if (!parentUid) return createSuccessResponse([]);
          resolvedChatId = [user.uid, parentUid].sort().join("_");
        }
        if (!resolvedChatId && receiverId && user?.uid) {
          resolvedChatId = [user.uid, receiverId].sort().join("_");
        }

        const service = new ChatService();
        const filter = resolvedChatId
          ? { chatId: resolvedChatId }
          : { teacherId: teacherId || undefined, parentId: parentId || undefined };

        const messages = await service.findByTenant(tenantId, filter);
        
        return createSuccessResponse(messages);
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
        
        if (!text) {
          return createErrorResponse(400, "Message text is required");
        }

        let receiverId = body.receiverId;
        if (!receiverId && body.studentId && user.role !== "parent") {
          receiverId = (await resolvePortalParentForStudent(tenantId, body.studentId)) || undefined;
          if (!receiverId) {
            return createErrorResponse(422, "This parent does not have a portal account yet, so chat cannot reach them.");
          }
        }
        if (!receiverId && body.teacherId && body.parentId) {
          receiverId = user.uid === body.teacherId ? body.parentId : body.teacherId;
        }

        // Parent senders writing to the school: resolve the tenant admin
        // server-side so the message reaches school administration.
        if (!receiverId && user.role === "parent") {
          receiverId = (await resolveParentChatAdmin(tenantId)) || undefined;
        }

        if (!receiverId) {
          return createErrorResponse(400, "Recipient ID is required");
        }

        // Audit 29 Dec 2026 (#137): a message to a non-existent /
        // non-portal receiver persisted silently and could never be
        // delivered. After round-2 resolution above (studentId ->
        // portal parent, parent -> tenant admin), verify the final
        // receiver is a real user in this tenant before persisting.
        const receiver = (await new UserRepository().findAllByTenant(tenantId))
          .find((u: any) => u.uid === receiverId || u.id === receiverId);
        if (!receiver) {
          return createErrorResponse(400, "This parent has no portal account yet, so chat cannot reach them.");
        }

        const senderId = user.uid;
        const chatId = body.chatId || [senderId, receiverId].sort().join("_");
        
        const service = new ChatService();
        const id = await service.createMessage({
          chatId,
          senderId,
          receiverId,
          senderRole: user.role,
          senderUid: user.uid,
          tenantId,
          text,
          teacherId: body.teacherId || (user.role === "teacher" ? user.uid : receiverId),
          parentId: body.parentId || (user.role === "parent" ? user.uid : receiverId),
        });
        
        return createApiResponse(201, { id, chatId, text, senderId, receiverId, createdAt: new Date().toISOString() });
      })
    )
  )
);
