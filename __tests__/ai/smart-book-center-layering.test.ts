// T11: Smart Book Center reads the catalogue through BookRepository, never
// via adminDb. The repository is mocked here; the firebase-admin mock below
// only serves the AI quota guard (subscriptions / ai_usage), as in B18.
import { NextRequest } from "next/server";
import { POST as smartBookCenterRoute } from "@/app/api/v1/ai/smart-book-center/route";
import { getSessionUser } from "@/lib/auth/auth-server";
import { agentRegistry } from "@/lib/ai/agents/AgentRegistry";
import { resetAiRateLimit } from "@/lib/ai/ai-quota-guard";

jest.mock("@/lib/auth/auth-server", () => ({
  getSessionUser: jest.fn(),
}));

jest.mock("@/lib/ai/agents/AgentRegistry", () => ({
  agentRegistry: {
    listAgents: jest.fn().mockReturnValue(["teacher"]),
    execute: jest.fn(),
  },
  AgentNotFoundError: class AgentNotFoundError extends Error {},
}));

jest.mock("@/repositories/book.repository", () => ({
  BookRepository: jest.fn().mockImplementation(() => ({
    findByFilter: jest.fn(),
  })),
}));

// The route instantiates BookRepository once at module load; capture that
// instance here (before any clearAllMocks wipes the constructor's records).
import { BookRepository } from "@/repositories/book.repository";
const bookRepoInstance = (
  BookRepository as unknown as jest.Mock
).mock.results[0].value as { findByFilter: jest.Mock };
function bookRepoMock() {
  return bookRepoInstance;
}

const mockSubscriptions: Record<string, any> = {};
const mockAiUsageDocs: any[] = [];

const mockDoc = (id: string, collectionName: string) => ({
  get: jest.fn().mockImplementation(async () => {
    if (collectionName === "subscriptions") {
      const data = mockSubscriptions[id];
      return { exists: !!data, data: () => data || null };
    }
    return { exists: false, data: () => null };
  }),
  set: jest.fn().mockResolvedValue(undefined),
  update: jest.fn().mockResolvedValue(undefined),
});

const mockCollection = (name: string) => ({
  doc: jest.fn().mockImplementation((id: string) => mockDoc(id, name)),
  where: jest.fn().mockReturnThis(),
  orderBy: jest.fn().mockReturnThis(),
  get: jest.fn().mockImplementation(async () => ({
    size: mockAiUsageDocs.length,
    docs: mockAiUsageDocs.map((docData, i) => ({ id: `usage_${i}`, data: () => docData })),
  })),
  add: jest.fn().mockImplementation(async (data: any) => {
    mockAiUsageDocs.push(data);
    return { id: `usage_${mockAiUsageDocs.length}` };
  }),
});

jest.mock("@/lib/firebase-admin", () => ({
  adminDb: {
    collection: (name: string) => mockCollection(name),
  },
  adminAuth: {
    verifySessionCookie: jest.fn(),
    verifyIdToken: jest.fn(),
  },
  dbTimestamp: new Date(),
}));

const LIBRARIAN = {
  uid: "librarian_1",
  email: "librarian@school.edu",
  role: "admin",
  tenantId: "tenant_library",
};

async function callSmartBookCenter(query: string) {
  const req = new NextRequest("http://localhost/api/v1/ai/smart-book-center", {
    method: "POST",
    body: JSON.stringify({ query }),
  });
  const res = await smartBookCenterRoute(req);
  const data = await res.json();
  return { res, data };
}

describe("T11: Smart Book Center reads books via BookRepository", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    resetAiRateLimit();
    for (const key of Object.keys(mockSubscriptions)) {
      delete mockSubscriptions[key];
    }
    mockAiUsageDocs.length = 0;
    (getSessionUser as jest.Mock).mockResolvedValue(LIBRARIAN);
    mockSubscriptions[LIBRARIAN.tenantId] = { planId: "starter", status: "active" };
    (agentRegistry.execute as jest.Mock).mockResolvedValue(
      "Here are some general science reading suggestions for grade 5."
    );
  });

  it("grounds the answer on repository books and excludes soft-deleted ones", async () => {
    bookRepoMock().findByFilter.mockResolvedValue([
      { id: "b1", title: "TEST — Repo Book", author: "Test Author", subject: "Science", classGrade: "5" },
      { id: "b2", title: "TEST — Deleted Book", deleted: true },
    ]);

    const { res, data } = await callSmartBookCenter("recommend science books for class 5");

    expect(res.status).toBe(200);
    expect(bookRepoMock().findByFilter).toHaveBeenCalledWith("tenant_library", {});
    expect(data.data.result).toContain("TEST — Repo Book");
    expect(data.data.result).not.toContain("TEST — Deleted Book");
  });

  it("states no books are cataloged when the repository returns none", async () => {
    bookRepoMock().findByFilter.mockResolvedValue([]);
    (agentRegistry.execute as jest.Mock).mockRejectedValue(new Error("Gemini 503 No capacity"));

    const { res, data } = await callSmartBookCenter("recommend science books for class 5");

    expect(res.status).toBe(200);
    expect(data.data.result).toContain("no physical or digital books cataloged");
  });
});
