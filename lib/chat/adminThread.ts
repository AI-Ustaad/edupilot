// Admin chat's own connection (29 Dec 2026, user order: "admin chat mein
// apna connection banao"). The teacher/admin page no longer rides the
// client Firestore listener (chatId+tenantId+orderBy needs a composite
// index that is not deployed, so history silently read empty and sent
// messages never displayed) nor the shared /chat resolution chain.
//
// Design: a dedicated /api/v1/admin-chat route resolves the student's
// portal parent server-side and reads/writes the SAME chat_messages
// collection with the SAME field names the parent side already reads
// (parentId = portal parent uid, teacherId = school sender uid,
// chatId = sorted pair). One thread, two doors: admin door here,
// parent door at /api/v1/chat?parentId=.

export function adminChatId(adminUid: string, parentUid: string): string {
  return [adminUid, parentUid].sort().join("_");
}

export interface AdminChatMessageFields {
  chatId: string;
  senderId: string;
  senderUid: string;
  receiverId: string;
  senderRole: string;
  teacherId: string;
  parentId: string;
  tenantId: string;
  text: string;
}

/** Exact document fields for an admin -> parent message. parentId is the
 *  field the parent history query filters on, so it MUST be the portal
 *  parent's Auth uid (never guardian name / student id). */
export function buildAdminChatMessage(args: {
  adminUid: string;
  adminRole: string;
  parentUid: string;
  tenantId: string;
  text: string;
}): AdminChatMessageFields {
  return {
    chatId: adminChatId(args.adminUid, args.parentUid),
    senderId: args.adminUid,
    senderUid: args.adminUid,
    receiverId: args.parentUid,
    senderRole: args.adminRole,
    teacherId: args.adminUid,
    parentId: args.parentUid,
    tenantId: args.tenantId,
    text: args.text.trim(),
  };
}
