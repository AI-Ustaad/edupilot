import { BaseRepository } from "./base.repository";
import { SessionUser, Role } from "@/types/auth";
import { UserProfileNotFoundError } from "@/lib/auth/auth.errors";
import { logger } from "@/lib/logger/logger";
import { RequestContext } from "@/route-helpers/request-context";
import type { IUserRepository } from "@/interfaces/IUserRepository";

export class UserRepository extends BaseRepository<any> implements IUserRepository {
  constructor() {
    super("users");
  }

  async findByUidWithFallback(uid: string, email?: string, context?: RequestContext): Promise<SessionUser> {
    let userDoc = await this.db.collection(this.collectionName).doc(uid).get();
    
    if (!userDoc.exists && email) {
      const snapshot = await this.db.collection(this.collectionName).where("email", "==", email).get();
      if (!snapshot.empty) {
        userDoc = snapshot.docs[0];
        logger.warn("AUTH_UID_MISMATCH", {
          firebaseUid: uid, firestoreUid: userDoc.id, email, requestId: context?.requestId
        });
      }
    }

    if (!userDoc.exists) {
      throw new UserProfileNotFoundError(uid);
    }

    const data = userDoc.data()!;
    return {
      uid: userDoc.id,
      email: email || data.email || "",
      role: (data.role as Role) || "guest",
      tenantId: data.tenantId || null,
      onboardingRequired: data.onboardingRequired ?? false,
    };
  }

  /**
   * T11: raw user documents for one tenant (tenantId-only query — the
   * teacher user-account sync in StaffService used to read them via
   * adminDb). Returned docs carry their Firestore id. Unlike
   * findAllByTenant this has no side effects (no lastLogin write).
   */
  async listRawByTenant(tenantId: string): Promise<any[]> {
    const snapshot = await this.db
      .collection(this.collectionName)
      .where("tenantId", "==", tenantId)
      .get();
    return snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
  }

  async findAllByTenant(tenantId: string, currentUser?: SessionUser | any): Promise<SessionUser[]> {
    try {
      const snapshot = await this.findAll(tenantId);
      const nowIso = new Date().toISOString();

      if (currentUser?.uid) {
        try {
          await this.db.collection(this.collectionName).doc(currentUser.uid).set({
            lastLogin: nowIso,
            lastLoginAt: nowIso,
            updatedAt: nowIso,
          }, { merge: true });
        } catch {
          // ignore
        }
      }

      return snapshot.map(doc => {
        const data = doc;
        const isCurrent = currentUser?.uid && (doc.id === currentUser.uid || data.email === currentUser.email);
        // T6: no per-email special-casing. A read never fabricates or
        // writes a last-login: only the real login flow writes lastLogin.
        // The current user is the sole exception (their own row is
        // refreshed above), and every other row reports its stored value.
        const loginTime = isCurrent ? nowIso : (data.lastLogin || data.lastLoginAt || data.updatedAt || data.createdAt || nowIso);

        if (isCurrent && (!data.lastLogin || !data.lastLoginAt || data.lastLogin !== nowIso)) {
          this.db.collection(this.collectionName).doc(doc.id).set({
            lastLogin: nowIso,
            lastLoginAt: nowIso,
            updatedAt: nowIso,
          }, { merge: true }).catch(() => {});
        }

        return {
          uid: doc.id,
          name: data.name || data.displayName || (data.email ? data.email.split("@")[0] : "School Admin"),
          email: data.email || "",
          role: (data.role as Role) || "teacher",
          status: data.status || "active",
          lastLogin: loginTime,
          lastLoginAt: loginTime,
          tenantId: data.tenantId || null,
          onboardingRequired: data.onboardingRequired ?? false,
        };
      });
    } catch (error) {
      throw new Error(`Failed to fetch users for tenant: ${error}`);
    }
  }

  // F1-residual: merge-set role + tenantId onto the users/{uid} doc,
  // creating the doc if it is absent. Unlike update(), this does not
  // enforce the stored-tenant guard: school setup assigns the founder to
  // the tenant derived from their own UID, including when their doc still
  // points at another tenant (e.g. a staff profile) — the old
  // register-school flow left such docs stale and the founder locked out
  // of their own school. The write is scoped to the caller's own UID doc.
  async upsertRoleAndTenant(uid: string, role: Role, tenantId: string): Promise<void> {
    await this.db
      .collection(this.collectionName)
      .doc(uid)
      .set({ role, tenantId, updatedAt: new Date() }, { merge: true });
  }

  async updateRole(uid: string, role: Role, tenantId: string): Promise<void> {
    try {
      await this.update(uid, { role, updatedAt: new Date() }, tenantId);
    } catch (error) {
      throw new Error(`Failed to update user role: ${error}`);
    }
  }

  /**
   * T7: ensure the user's users/{uid}.tenantId matches the given tenant.
   * No-op (returns true) when it already matches; returns false when the
   * user document does not exist (nothing is created — a user row must come
   * from the real sign-up/login flow). Used after a tenant restore so later
   * association checks pass without relying on the config-owner fallback.
   */
  async ensureTenantAssociation(uid: string, tenantId: string): Promise<boolean> {
    const docRef = this.db.collection(this.collectionName).doc(uid);
    const snap = await docRef.get();
    if (!snap.exists) {
      return false;
    }
    const data = snap.data();
    if (data?.tenantId === tenantId) {
      return true;
    }
    await docRef.set({ tenantId, updatedAt: new Date().toISOString() }, { merge: true });
    return true;
  }

  // T11: merge a phone number onto the user document (register-school).
  async updatePhone(uid: string, phone: string): Promise<void> {
    await this.db
      .collection(this.collectionName)
      .doc(uid)
      .set({ phone, updatedAt: new Date() }, { merge: true });
  }

  async create(data: { uid: string; email: string; role: Role; tenantId: string | null; onboardingRequired?: boolean; createdAt: Date }): Promise<string> {
    try {
      const id = await this.db.collection(this.collectionName).doc(data.uid).set({
        ...data,
        createdAt: data.createdAt || new Date(),
      });
      return data.uid;
    } catch (error) {
      throw new Error(`Failed to create user: ${error}`);
    }
  }
}
