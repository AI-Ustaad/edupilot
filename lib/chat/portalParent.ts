// Audit 29 Dec 2026 (round 2): admin chat to a student's parent failed
// with "This parent does not have a portal account yet" even though a
// portal account existed. The teacher/admin chat page keyed the thread
// off `student.parentId`, which student records do not carry (guardian
// name/phone live on the student; the portal link lives on the PARENT
// document's studentIds). Name matching cannot fix it either — the
// guardian name on the student ("Ayan Shah") need not equal the portal
// account's display name. Resolve by the link itself: the parent
// document whose studentIds contains the student. The chat receiver is
// that parent's Auth UID: `userId` on legacy docs, doc id on new docs
// (doc ID == Auth UID, see ParentsRepository).
export function findPortalParentUid(parents: any[], studentId: string): string | null {
  if (!studentId) return null;
  for (const p of Array.isArray(parents) ? parents : []) {
    if (!p || p.deleted) continue;
    const studentIds = p.relationships?.studentIds || p.studentIds || [];
    if (Array.isArray(studentIds) && studentIds.includes(studentId)) {
      return p.userId || p.identity?.userId || p.id || p.parentId || null;
    }
  }
  return null;
}

// Chat history ordering without a Firestore composite index: the old
// query (tenantId + parentId + orderBy createdAt) needs a composite
// index that is not deployed, so history failed/spun and a parent's
// sent message never appeared. Fetch by one equality field, then
// filter + sort here.
export function chatMessageTime(createdAt: any): number {
  if (!createdAt) return 0;
  if (createdAt instanceof Date) return createdAt.getTime();
  if (typeof createdAt === "string") return Date.parse(createdAt) || 0;
  if (typeof createdAt?.toDate === "function") return createdAt.toDate().getTime();
  if (typeof createdAt?._seconds === "number") return createdAt._seconds * 1000;
  if (typeof createdAt?.seconds === "number") return createdAt.seconds * 1000;
  return 0;
}

export function sortChatMessages<T extends { createdAt?: any }>(messages: T[]): T[] {
  return [...messages].sort((a, b) => chatMessageTime(a.createdAt) - chatMessageTime(b.createdAt));
}
