// Parent Portal (feature #1, Dec 2026) — chat receiver resolution.
// A parent writing to the school without naming a recipient must have the
// message routed to the tenant admin (resolved server-side, never from a
// client-supplied uid). With no admin in the tenant the send must fail 400.

import { POST } from "@/app/api/v1/chat/route";
import { ChatRepository } from "@/repositories/chat.repository";
import { UserRepository } from "@/repositories/user.repository";
import { getSessionUser } from "@/lib/auth/auth-server";

jest.mock("@/lib/auth/auth-server");
jest.mock("@/repositories/chat.repository");
jest.mock("@/repositories/user.repository");

describe("Chat API — parent sender admin resolution", () => {
  const tenantId = "tenant123";
  const parentUid = "parent_001";
  const adminUid = "admin_001";

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("POST from a parent without receiverId resolves to the tenant admin", async () => {
    (getSessionUser as jest.Mock).mockResolvedValue({
      uid: parentUid,
      tenantId,
      role: "parent",
    });
    (UserRepository.prototype.findAllByTenant as jest.Mock).mockResolvedValue([
      { uid: adminUid, role: "admin", tenantId },
    ]);
    (ChatRepository.prototype.createMessage as jest.Mock).mockResolvedValue("msg_new_123");

    const req = new Request("http://localhost/api/v1/chat", {
      method: "POST",
      body: JSON.stringify({ text: "Hello school" }),
    });
    const res = await POST(req as any, { tenantId, user: { uid: parentUid, tenantId, role: "parent" } });

    expect(res.status).toBe(201);
    const json = await res.json();
    expect(json.data.id).toBe("msg_new_123");
    expect(ChatRepository.prototype.createMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        receiverId: adminUid,
        teacherId: adminUid,
        parentId: parentUid,
        senderId: parentUid,
        text: "Hello school",
      })
    );
  });

  it("POST from a parent without receiverId returns 400 when the tenant has no admin", async () => {
    (getSessionUser as jest.Mock).mockResolvedValue({
      uid: parentUid,
      tenantId,
      role: "parent",
    });
    (UserRepository.prototype.findAllByTenant as jest.Mock).mockResolvedValue([]);

    const req = new Request("http://localhost/api/v1/chat", {
      method: "POST",
      body: JSON.stringify({ text: "Hello school" }),
    });
    const res = await POST(req as any, { tenantId, user: { uid: parentUid, tenantId, role: "parent" } });

    expect(res.status).toBe(400);
    expect(ChatRepository.prototype.createMessage).not.toHaveBeenCalled();
  });
});
