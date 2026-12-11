// interfaces/IAuthService.ts
import type { RequestContext } from "@/route-helpers/request-context";
import type { LoginResponseDto, Role, SessionUser } from "@/types/auth";

export interface IAuthService {
  processLogin(idToken: string, context: RequestContext): Promise<LoginResponseDto>;
  createUser(email: string, password: string, claims: Record<string, any>): Promise<{ uid: string }>;
  // F1: write the users/{uid} profile for an admin-created account, and
  // look one up (null when absent) for orphan-adoption checks.
  createUserProfile(uid: string, email: string, role: Role, tenantId: string | null): Promise<void>;
  findUserProfile(uid: string, email?: string): Promise<SessionUser | null>;
  // F1-residual: promote the login-time ("guest") profile to school admin
  // when school setup completes; no-op when already admin for the tenant.
  ensureSchoolAdminProfile(uid: string, email: string, tenantId: string): Promise<void>;
  deleteUser(uid: string): Promise<void>;
  updateUserPassword(uid: string, password: string): Promise<void>;
  revokeRefreshTokens(uid: string): Promise<void>;
  getUserByEmail(email: string): Promise<any>;
  createCustomToken(uid: string, claims: Record<string, any>): Promise<string>;
  verifySessionCookie(sessionCookie: string): Promise<any>;
  setCustomUserClaims(uid: string, claims: Record<string, any>): Promise<void>;
}
