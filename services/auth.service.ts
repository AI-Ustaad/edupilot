import { RequestContext } from "@/route-helpers/request-context";
import { UserRepository } from "@/repositories/user.repository";
import { AuthRepository } from "@/repositories/auth.repository";
import { ParentsRepository } from "@/repositories/parents.repository";
import { ClaimsService } from "./claims.service";
import { InvalidTokenError, UserProfileNotFoundError } from "@/lib/auth/auth.errors";
import { logger } from "@/lib/logger/logger";
import { ROLE_CONFIG } from "@/lib/auth/roles.config";
import { LoginResponseDto } from "@/types/auth";
import type { IAuthService } from "@/interfaces/IAuthService";
import type { SessionUser, Role } from "@/types/auth";

// F1-residual: roles that must NEVER be minted by login/init-time
// auto-provisioning. A privileged role is granted only by an explicit
// admin flow (registerUser, updateUserRole, school setup) — never because
// a verified Auth user merely has no users/{uid} document.
const PRIVILEGED_LOGIN_ROLES: Role[] = ["admin", "schoolAdmin", "superAdmin"];

export class AuthService implements IAuthService {
  constructor(
    private authRepo = new AuthRepository(),
    private userRepo = new UserRepository(),
    private claimsService = new ClaimsService(),
    private parentsRepo = new ParentsRepository()
  ) {}

  async createUser(email: string, password: string, claims: Record<string, any>): Promise<{ uid: string }> {
    const newUser = await this.authRepo.createUser(email, password);
    await this.authRepo.setCustomUserClaims(newUser.uid, claims);
    return { uid: newUser.uid };
  }

  // F1: the users/{uid} profile for an account created by an admin flow
  // (parent creation). The old parent-creation route never wrote it, so a
  // new parent was invisible in /admin/users and — worse — their first
  // login minted them as "admin" via processLogin's getOrCreateUser
  // fallback, after which parent-login 403'd them (role !== "parent").
  // F1-residual: that fallback no longer mints "admin" (see
  // resolveUnprovisionedUser) — a parent record now provisions "parent",
  // anything else provisions least-privilege "guest".
  async createUserProfile(uid: string, email: string, role: Role, tenantId: string | null): Promise<void> {
    await this.userRepo.create({
      uid,
      email,
      role,
      tenantId,
      createdAt: new Date(),
    });
  }

  // F1: profile lookup that returns null instead of throwing when no
  // users/{uid} document exists (e.g. an Auth user orphaned by a failed
  // parent-creation attempt). Used to decide whether an already-existing
  // email may be adopted for a retry.
  async findUserProfile(uid: string, email?: string): Promise<SessionUser | null> {
    try {
      return await this.findUserWithFallback(uid, email);
    } catch {
      return null;
    }
  }

  async deleteUser(uid: string): Promise<void> {
    return this.authRepo.deleteUser(uid);
  }

  // Item 9: set a new password on an existing Auth account (admin parent
  // password reset). Callers own authorization + tenant checks; this only
  // forwards to Firebase Admin. The password is never logged or returned.
  async updateUserPassword(uid: string, password: string): Promise<void> {
    await this.authRepo.updateUserPassword(uid, password);
  }

  async revokeRefreshTokens(uid: string): Promise<void> {
    await this.authRepo.revokeRefreshTokens(uid);
  }

  async getUserByEmail(email: string) {
    return this.authRepo.getUserByEmail(email);
  }

  async createCustomToken(uid: string, claims: Record<string, any>) {
    return this.authRepo.createCustomToken(uid, claims);
  }

  async verifySessionCookie(sessionCookie: string) {
    return this.authRepo.verifySessionCookie(sessionCookie);
  }

  async setCustomUserClaims(uid: string, claims: Record<string, any>) {
    return this.authRepo.setCustomUserClaims(uid, claims);
  }

  async findUserWithFallback(uid: string, email?: string, context?: RequestContext): Promise<SessionUser> {
    return this.userRepo.findByUidWithFallback(uid, email, context);
  }

  async registerUser(email: string, password: string, role: Role, tenantId: string | null): Promise<{ uid: string; user: SessionUser }> {
    const { uid } = await this.createUser(email, password, { role, tenantId });
    await this.userRepo.create({
      uid,
      email,
      role,
      tenantId,
      createdAt: new Date(),
    });
    const user = await this.findUserWithFallback(uid, email);
    return { uid, user };
  }

  async updateUserRole(uid: string, role: Role, tenantId: string): Promise<void> {
    await this.userRepo.updateRole(uid, role, tenantId);
    await this.authRepo.setCustomUserClaims(uid, { role, tenantId });
  }

  async getOrCreateUser(uid: string, email?: string, role: Role = "guest", tenantId: string | null = null): Promise<{ user: SessionUser; created: boolean }> {
    if (PRIVILEGED_LOGIN_ROLES.includes(role)) {
      // F1-residual: refuse to auto-provision a privileged role at login /
      // init time. The old processLogin fallback minted "admin" here for
      // any Auth user with no users doc — an unknown user became an admin,
      // and a real parent was then 403'd by parent-login (role !==
      // "parent"). Privileged roles come only from explicit admin flows.
      throw new Error(
        `Refusing to auto-provision privileged role "${role}" at login; grant it via an admin flow.`
      );
    }
    try {
      const existing = await this.findUserWithFallback(uid, email);
      return { user: existing, created: false };
    } catch (err) {
      // Only a genuinely missing profile may be created. userRepo.create
      // overwrites the whole document, so a transient read failure must
      // NOT fall through to create — fail closed instead.
      if (!(err instanceof UserProfileNotFoundError)) throw err;
      await this.userRepo.create({
        uid,
        email: email || "",
        role,
        tenantId,
        createdAt: new Date(),
      });
      const created = await this.findUserWithFallback(uid, email);
      return { user: created, created: true };
    }
  }

  // F1-residual: promote the login-time profile to school admin when
  // school setup completes. A first-time principal arrives as "guest"
  // (the least-privilege login provisioning); without this promotion
  // their users doc would stay "guest" after register-school sets the
  // admin claims, and every later login would bounce them back to
  // /onboarding — the users doc, not the token claims, is the role
  // authority on later logins (getSessionUser reads it first). No-op
  // when the profile is already admin for this tenant.
  async ensureSchoolAdminProfile(uid: string, email: string, tenantId: string): Promise<void> {
    let existing: SessionUser | null = null;
    try {
      existing = await this.userRepo.findByUidWithFallback(uid, email);
    } catch (err) {
      // Only a genuinely missing profile may be created (see
      // getOrCreateUser): a transient read failure must not fall through
      // to createUserProfile, which overwrites the whole document.
      if (!(err instanceof UserProfileNotFoundError)) throw err;
    }
    if (existing) {
      if (existing.role !== "admin" || existing.tenantId !== tenantId) {
        // Merge-set, not updateRole: updateRole enforces the stored-tenant
        // guard and would 500 register-school for a founder whose doc
        // still points at another tenant. School setup assigns the
        // founder to their own UID-derived tenant; see upsertRoleAndTenant.
        await this.userRepo.upsertRoleAndTenant(uid, "admin", tenantId);
      }
      return;
    }
    await this.createUserProfile(uid, email, "admin", tenantId);
  }

  // F1-residual: resolve an Auth user who has no users/{uid} profile.
  // The old code minted role "admin" for anyone in this state. Now the
  // real role is resolved from the authoritative parent record when one
  // exists (this is what repairs the pre-existing TEST parent, whose
  // parent document exists but whose users profile was never written);
  // otherwise the least-privilege "guest" is provisioned — guest holds
  // zero permissions (no entry in ROLE_PERMISSIONS) and can only reach
  // /onboarding, the self-service school-setup flow that promotes the
  // profile to admin via ensureSchoolAdminProfile. No role is invented.
  async resolveUnprovisionedUser(uid: string, email: string | undefined, context?: RequestContext): Promise<SessionUser> {
    const parent = await this.parentsRepo.findByAuthUidOrEmail(uid, email);
    if (parent) {
      await this.createUserProfile(uid, email || parent.email || "", "parent", parent.tenantId ?? null);
      logger.info("LOGIN_PARENT_PROFILE_PROVISIONED", {
        uid,
        tenantId: parent.tenantId ?? null,
        requestId: context?.requestId,
      });
      return this.findUserWithFallback(uid, email);
    }
    const result = await this.getOrCreateUser(uid, email, "guest", null);
    logger.warn("LOGIN_UNPROVISIONED_GUEST", {
      uid,
      email: email || "",
      requestId: context?.requestId,
    });
    return result.user;
  }

  async processLogin(idToken: string, context: RequestContext): Promise<LoginResponseDto> {
    let decodedToken;
    try {
      decodedToken = await this.authRepo.verifyIdToken(idToken);
    } catch (error) {
      throw new InvalidTokenError();
    }

    let sessionUser: SessionUser;
    try {
      sessionUser = await this.userRepo.findByUidWithFallback(decodedToken.uid, decodedToken.email, context);
    } catch (err) {
      // F1-residual: only a genuinely missing profile goes to
      // resolveUnprovisionedUser. A transient Firestore failure must not
      // be mistaken for "unknown user" — fail closed (no session) rather
      // than provisioning anything on a failed read.
      if (!(err instanceof UserProfileNotFoundError)) throw err;
      sessionUser = await this.resolveUnprovisionedUser(decodedToken.uid, decodedToken.email, context);
    }

    await this.claimsService.sync(sessionUser, context);

    const redirectTo = (!sessionUser.tenantId || sessionUser.onboardingRequired || sessionUser.role === "guest")
      ? "/onboarding"
      : (ROLE_CONFIG[sessionUser.role]?.redirect || "/dashboard");

    return {
      success: true,
      message: "Authentication successful",
      user: sessionUser,
      redirectTo,
    };
  }
}
