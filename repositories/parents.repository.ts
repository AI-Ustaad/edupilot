// repositories/parents.repository.ts
import { BaseRepository, serializeDoc } from "./base.repository";
import type { ParentDocument } from "@/documents/ParentDocument";
import type { IParentRepository } from "@/interfaces/IParentRepository";
import type { PaginatedResult } from "@/types/api";
import { RepositoryException } from "@/errors/AppError";
import type { IParentsRepository } from "@/interfaces/IParentsRepository";

export class ParentsRepository extends BaseRepository<ParentDocument> implements IParentsRepository {
  constructor() {
    super("parents");
  }

  // F1-residual: tenant-agnostic parent lookup for login-time
  // provisioning of a missing users/{uid} profile. A parent record is the
  // authoritative source for that profile: new parents have doc ID == Auth
  // UID (setWithId in ParentsService.createParent), legacy docs carry the
  // UID in `userId` or match by `email`. Returns null when no parent
  // record exists — the caller must NOT invent a role from a null result.
  async findByAuthUidOrEmail(uid: string, email?: string): Promise<(ParentDocument & { id: string }) | null> {
    const byId = await this.db.collection(this.collectionName).doc(uid).get();
    if (byId.exists) return serializeDoc<ParentDocument>(byId);

    const byUserId = await this.db
      .collection(this.collectionName)
      .where("userId", "==", uid)
      .get();
    if (!byUserId.empty) return serializeDoc<ParentDocument>(byUserId.docs[0]);

    if (email) {
      const byEmail = await this.db
        .collection(this.collectionName)
        .where("email", "==", email)
        .get();
      if (!byEmail.empty) return serializeDoc<ParentDocument>(byEmail.docs[0]);
    }

    return null;
  }

  async save(document: ParentDocument, tenantId: string): Promise<ParentDocument> {
    try {
      if (document.id) {
        await this.update(document.id, document, tenantId);
        const updated = await this.findById(document.id, tenantId);
        if (!updated) throw new Error("Parent not found after update.");
        return updated;
      } else {
        const newId = await this.create(document, tenantId);
        const created = await this.findById(newId, tenantId);
        if (!created) throw new Error("Parent not found after create.");
        return created;
      }
    } catch (error) {
      throw new RepositoryException("Failed to save parent", { tenantId, docId: document.id });
    }
  }
}

export const parentsRepository = new ParentsRepository();
