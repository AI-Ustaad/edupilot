import { BaseRepository } from "./base.repository";
import { IChatRepository } from "@/interfaces/IChatRepository";
import { sortChatMessages } from "@/lib/chat/portalParent";

export interface ChatMessage {
  id?: string;
  chatId?: string;
  senderId?: string;
  receiverId?: string;
  teacherId?: string;
  parentId?: string;
  text: string;
  message?: string;
  senderRole?: string;
  senderUid?: string;
  tenantId: string;
  createdAt?: any;
}

export interface ChatFilter {
  chatId?: string;
  teacherId?: string;
  parentId?: string;
}

export class ChatRepository extends BaseRepository<ChatMessage> implements IChatRepository {
  constructor() {
    super("chat_messages");
  }

  async findByTenant(
    tenantId: string,
    teacherIdOrFilter?: string | ChatFilter,
    parentId?: string,
    limitCount = 100
  ): Promise<ChatMessage[]> {
    const filter: ChatFilter =
      typeof teacherIdOrFilter === "object" && teacherIdOrFilter !== null
        ? teacherIdOrFilter
        : { teacherId: teacherIdOrFilter || undefined, parentId: parentId || undefined };

    // Audit 29 Dec 2026 (round 2): tenantId + parentId/chatId + orderBy
    // createdAt needs a Firestore composite index that is not deployed —
    // history errored/spun and sent messages never appeared. Query ONE
    // equality field (single-field index), filter the rest and sort in
    // memory.
    const [field, value] = filter.chatId
      ? ["chatId", filter.chatId]
      : filter.parentId
        ? ["parentId", filter.parentId]
        : filter.teacherId
          ? ["teacherId", filter.teacherId]
          : ["tenantId", tenantId];

    const snapshot = await this.db.collection(this.collectionName).where(field, "==", value).get();
    const messages = snapshot.docs
      .map((doc: any) => ({ id: doc.id, ...doc.data() } as ChatMessage))
      .filter((m: ChatMessage) => m.tenantId === tenantId)
      .filter((m: ChatMessage) => !filter.chatId || m.chatId === filter.chatId)
      .filter((m: ChatMessage) => filter.chatId || !filter.parentId || m.parentId === filter.parentId)
      .filter((m: ChatMessage) => filter.chatId || !filter.teacherId || m.teacherId === filter.teacherId);

    return sortChatMessages(messages).slice(-limitCount);
  }

  async createMessage(data: Partial<ChatMessage> & { tenantId: string; text?: string; message?: string }): Promise<string> {
    const text = (data.text || data.message || "").trim();
    const senderId = data.senderId || data.senderUid || "";
    const receiverId = data.receiverId || data.parentId || data.teacherId || "";
    const chatId = data.chatId || (senderId && receiverId ? [senderId, receiverId].sort().join("_") : "");

    const docData: Record<string, any> = {
      chatId,
      senderId,
      senderUid: senderId,
      receiverId,
      senderRole: data.senderRole || "",
      tenantId: data.tenantId,
      text,
      createdAt: new Date(),
    };

    if (data.teacherId) docData.teacherId = data.teacherId;
    if (data.parentId) docData.parentId = data.parentId;

    const docRef = await this.db.collection(this.collectionName).add(docData);
    return docRef.id;
  }
}
