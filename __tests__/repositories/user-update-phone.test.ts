// T11: UserRepository.updatePhone owns the register-school phone write.
import { UserRepository } from "@/repositories/user.repository";

jest.mock("@/lib/firebase-admin", () => ({
  adminDb: {
    collection: jest.fn(),
    batch: jest.fn(),
  },
  dbTimestamp: { toDate: () => new Date() },
}));

describe("UserRepository.updatePhone [T11]", () => {
  it("merges the phone onto the user document", async () => {
    const adminDb = require("@/lib/firebase-admin").adminDb;
    const mockSet = jest.fn().mockResolvedValue(undefined);
    const mockDoc = jest.fn(() => ({ set: mockSet }));
    (adminDb.collection as jest.Mock).mockReturnValue({ doc: mockDoc });

    await new UserRepository().updatePhone("user-1", "+92-300-1234567");

    expect(adminDb.collection).toHaveBeenCalledWith("users");
    expect(mockDoc).toHaveBeenCalledWith("user-1");
    expect(mockSet).toHaveBeenCalledWith(
      expect.objectContaining({ phone: "+92-300-1234567" }),
      { merge: true }
    );
    // updatedAt is set to a Date at write time, exactly as the route did.
    expect(mockSet.mock.calls[0][0].updatedAt).toBeInstanceOf(Date);
  });
});
