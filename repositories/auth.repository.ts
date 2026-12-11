// repositories/auth.repository.ts
import { adminAuth } from "@/lib/firebase-admin";
import type { IAuthRepository } from "@/interfaces/IAuthRepository";

export class AuthRepository implements IAuthRepository {
  async verifyIdToken(idToken: string) {
    return adminAuth.verifyIdToken(idToken);
  }

  async verifySessionCookie(sessionCookie: string) {
    return adminAuth.verifySessionCookie(sessionCookie);
  }

  async createSessionCookie(idToken: string, expiresIn: any) {
    return adminAuth.createSessionCookie(idToken, { expiresIn });
  }

  async getUser(uid: string) {
    return adminAuth.getUser(uid);
  }

  async getUserByEmail(email: string) {
    return adminAuth.getUserByEmail(email);
  }

  async setCustomUserClaims(uid: string, claims: Record<string, any>) {
    return adminAuth.setCustomUserClaims(uid, claims);
  }

  async createCustomToken(uid: string, claims: Record<string, any>) {
    return adminAuth.createCustomToken(uid, claims);
  }

  async createUser(email: string, password: string) {
    return adminAuth.createUser({ email, password });
  }

  async deleteUser(uid: string) {
    return adminAuth.deleteUser(uid);
  }

  // Item 9: admin parent password reset — update the Firebase Auth
  // credential in place. The password is passed straight to Firebase
  // Admin and never stored or logged by this layer.
  async updateUserPassword(uid: string, password: string) {
    return adminAuth.updateUser(uid, { password });
  }

  async revokeRefreshTokens(uid: string) {
    return adminAuth.revokeRefreshTokens(uid);
  }
}
