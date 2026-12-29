// Admin chat's own connection (29 Dec 2026 round 3): POST /admin-chat
// resolves the portal parent by studentId and persists with the exact
// fields the parent history reads (parentId/teacherId/chatId); GET
// /admin-chat reads the same thread by parentId. Round-trip field-name
// proof — the old client listener read empty (undeployed index).
import { GET, POST } from "@/app/api/v1/admin-chat/route";
import { ChatRepository } from "@/repositories/chat.repository";
import { UserRepository } from "@/repositories/user.repository";
import { ParentsRepository } from "@/repositories/parents.repository";
import { getSessionUser } from "@/lib/auth/auth-server";
import { buildAdminChatMessage, adminChatId } from "@/lib/chat/adminThread";

jest.mock("@/lib/auth/auth-server");
jest.mock("@/repositories/chat.repository");
jest.mock("@/repositories/user.repository");
jest.mock("@/repositories/parents.repository");

const tenantId = "tenant123";
const adminUid = "admin_001";
const parentUid = "parent_portal_001";
const studentId = "student_ahmed";

function mockWorld() {
  (getSessionUser as jest.Mock).mockResolvedValue({ uid: adminUid, tenantId, role: "admin" });
  (ParentsRepository.prototype.findAll as jest.Mock).mockResolvedValue([
    { id: "parent_doc", studentIds: [studentId], portalUid: parentUid, userId: parentUid },
  ]);
  (UserRepository.prototype.findAllByTenant as jest.Mock).mockResolvedValue([
    { uid: adminUid, role: "admin", tenantId },
    { uid: parentUid, role: "parent", tenantId },
  ]);
}

describe("Admin chat connection", () => {
  beforeEach(() => jest.clearAllMocks());

  it("buildAdminChatMessage stamps parent-readable fields", () => {
    const f = buildAdminChatMessage({ adminUid, adminRole: "admin", parentUid, tenantId, text: " Assalamualaikum " });
    expect(f.parentId).toBe(parentUid);
    expect(f.teacherId).toBe(adminUid);
    expect(f.receiverId).toBe(parentUid);
    expect(f.senderId).toBe(adminUid);
    expect(f.chatId).toBe(adminChatId(adminUid, parentUid));
    expect(f.text).toBe("Assalamualaikum");
  });

  it("POST persists via repository with parentId/teacherId/chatId, GET reads same thread", async () => {
    mockWorld();
    const store: any[] = [];
    (ChatRepository.prototype.createMessage as jest.Mock).mockImplementation(async (data: any) => {
      store.push({ id: "msg1", ...data });
      return "msg1";
    });
    (ChatRepository.prototype.findByTenant as jest.Mock).mockImplementation(
      async (_t: string, filter: any) => store.filter((m) => m.parentId === filter.parentId)
    );

    const postRes = await POST(
      new Request("http://localhost/api/v1/admin-chat", {
        method: "POST",
        body: JSON.stringify({ studentId, text: "Hello parent" }),
      }) as any,
      { tenantId, user: { uid: adminUid, tenantId, role: "admin" } } as any
    );
    expect(postRes.status).toBe(201);
    expect(store[0]).toMatchObject({
      parentId: parentUid, teacherId: adminUid, receiverId: parentUid,
      senderId: adminUid, tenantId, text: "Hello parent",
      chatId: adminChatId(adminUid, parentUid),
    });

    const getRes = await GET(
      new Request(`http://localhost/api/v1/admin-chat?studentId=${studentId}`) as any,
      { tenantId, user: { uid: adminUid, tenantId, role: "admin" } } as any
    );
    const json = await getRes.json();
    expect(json.data.parentUid).toBe(parentUid);
    expect(json.data.messages).toHaveLength(1);
    expect(json.data.messages[0].text).toBe("Hello parent");
    // Parent history query is parentId=<portal uid> — same field/value.
    expect(ChatRepository.prototype.findByTenant).toHaveBeenCalledWith(tenantId, { parentId: parentUid }, undefined);
  });

  it("POST 422 when student has no portal parent", async () => {
    mockWorld();
    (ParentsRepository.prototype.findAll as jest.Mock).mockResolvedValue([]);
    const res = await POST(
      new Request("http://localhost/api/v1/admin-chat", {
        method: "POST",
        body: JSON.stringify({ studentId, text: "Hello" }),
      }) as any,
      { tenantId, user: { uid: adminUid, tenantId, role: "admin" } } as any
    );
    expect(res.status).toBe(422);
    expect(ChatRepository.prototype.createMessage).not.toHaveBeenCalled();
  });
});
