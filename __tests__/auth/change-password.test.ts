// Batch 3 item 3 — lib/auth/change-password.
// Change-own-password must reauthenticate with the CURRENT password
// before updatePassword, refuse accounts without the password
// provider, and map Firebase errors to honest messages. Passwords
// only ever go to Firebase Auth.
const mockReauthenticate = jest.fn();
const mockUpdatePassword = jest.fn();
const mockCredential = jest.fn((email: string, password: string) => ({
  email,
  password,
}));
const mockAuth: { currentUser: any } = { currentUser: null };

jest.mock("firebase/auth", () => ({
  EmailAuthProvider: { credential: mockCredential },
  reauthenticateWithCredential: mockReauthenticate,
  updatePassword: mockUpdatePassword,
}));
jest.mock("@/lib/firebase", () => ({ auth: mockAuth }));

import { changeOwnPassword } from "@/lib/auth/change-password";

const passwordUser = {
  email: "parent@test.local",
  providerData: [{ providerId: "password" }],
};

describe("changeOwnPassword (batch 3 item 3)", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockAuth.currentUser = { ...passwordUser };
    mockReauthenticate.mockResolvedValue(undefined);
    mockUpdatePassword.mockResolvedValue(undefined);
  });

  it("reauthenticates with the current password, then updates", async () => {
    await changeOwnPassword("old-pass-1", "new-pass-2");

    expect(mockCredential).toHaveBeenCalledWith("parent@test.local", "old-pass-1");
    expect(mockReauthenticate).toHaveBeenCalledWith(
      mockAuth.currentUser,
      expect.objectContaining({ email: "parent@test.local" })
    );
    expect(mockUpdatePassword).toHaveBeenCalledWith(mockAuth.currentUser, "new-pass-2");
    expect(mockReauthenticate.mock.invocationCallOrder[0]).toBeLessThan(
      mockUpdatePassword.mock.invocationCallOrder[0]
    );
  });

  it("rejects a wrong current password and never updates", async () => {
    mockReauthenticate.mockRejectedValue({ code: "auth/wrong-password" });

    await expect(changeOwnPassword("wrong-pass", "new-pass-2")).rejects.toThrow(
      "Current password is incorrect."
    );
    expect(mockUpdatePassword).not.toHaveBeenCalled();
  });

  it("refuses an account without the password provider", async () => {
    mockAuth.currentUser = {
      email: "parent@test.local",
      providerData: [{ providerId: "google.com" }],
    };

    await expect(changeOwnPassword("old-pass-1", "new-pass-2")).rejects.toThrow(
      /does not sign in with a password/
    );
    expect(mockReauthenticate).not.toHaveBeenCalled();
    expect(mockUpdatePassword).not.toHaveBeenCalled();
  });

  it("refuses when nobody is signed in", async () => {
    mockAuth.currentUser = null;

    await expect(changeOwnPassword("old-pass-1", "new-pass-2")).rejects.toThrow(
      /not signed in/
    );
    expect(mockReauthenticate).not.toHaveBeenCalled();
  });

  it("rejects a too-short new password before touching Firebase", async () => {
    await expect(changeOwnPassword("old-pass-1", "short")).rejects.toThrow(
      /at least 6 characters/
    );
    expect(mockReauthenticate).not.toHaveBeenCalled();
    expect(mockUpdatePassword).not.toHaveBeenCalled();
  });

  it("maps a weak-password update failure honestly", async () => {
    mockUpdatePassword.mockRejectedValue({ code: "auth/weak-password" });

    await expect(changeOwnPassword("old-pass-1", "new-pass-2")).rejects.toThrow(
      /too weak/
    );
  });
});
