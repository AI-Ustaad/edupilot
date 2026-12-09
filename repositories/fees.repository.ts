// repositories/fees.repository.ts
import { BaseRepository } from "./base.repository";
import type { FeeDocument } from "@/documents/FeeDocument";
import type { IFeesRepository, FeeBatchOperation } from "@/interfaces/IFeesRepository";
import type { PaginatedResult } from "@/types/api";
import { RepositoryException } from "@/errors/AppError";

export class FeesRepository extends BaseRepository<FeeDocument> implements IFeesRepository {
  constructor() {
    super("fees");
  }

  /**
   * T11: raw fee documents for one tenant (tenantId-only query, no
   * schoolId merge — exactly what FeesService.reconcileTenantFees used
   * to read via adminDb). Returned docs carry their Firestore id.
   */
  async listRawByTenant(tenantId: string): Promise<(FeeDocument & { id: string })[]> {
    const snapshot = await this.db
      .collection(this.collectionName)
      .where("tenantId", "==", tenantId)
      .get();
    return snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as FeeDocument & { id: string }));
  }

  /**
   * T11: all fee documents for one student of one tenant — the
   * duplicate-prune read FeesService.createFee used to do via adminDb.
   */
  async findByTenantAndStudent(
    tenantId: string,
    studentId: string
  ): Promise<(FeeDocument & { id: string })[]> {
    const snapshot = await this.db
      .collection(this.collectionName)
      .where("tenantId", "==", tenantId)
      .where("studentId", "==", studentId)
      .get();
    return snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as FeeDocument & { id: string }));
  }

  /**
   * T11: apply a collected set of fee writes as one Firestore batch.
   * The caller (FeesService.reconcileTenantFees) computes every op from
   * a single snapshot first, then commits once — the same shape as the
   * old inline batch, minus the adminDb access. Ops apply in order, so
   * an update followed by a delete of the same doc still deletes it.
   * A commit failure propagates; reconcile treats it as non-fatal.
   */
  async applyBatch(tenantId: string, ops: FeeBatchOperation[]): Promise<void> {
    if (ops.length === 0) return;
    const batch = this.db.batch();
    for (const op of ops) {
      const ref = this.db.collection(this.collectionName).doc(op.id);
      if (op.op === "set") {
        batch.set(ref, { ...op.data, tenantId });
      } else if (op.op === "update") {
        batch.update(ref, op.data);
      } else {
        batch.delete(ref);
      }
    }
    await batch.commit();
  }

  async findByStudent(
    tenantId: string,
    studentId: string,
    limit = 100
  ): Promise<(FeeDocument & { id: string })[]> {
    let query: FirebaseFirestore.Query = this.db
      .collection(this.collectionName)
      .where("tenantId", "==", tenantId)
      .where("studentId", "==", studentId);

    if (typeof limit === "number" && limit > 0) {
      query = query.limit(limit);
    }

    const snapshot = await query.get();
    const docs = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as FeeDocument & { id: string }));
    docs.sort((a, b) => {
      const timeA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
      const timeB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
      return timeB - timeA;
    });
    return docs;
  }

  async findWithFilters(
    tenantId: string,
    filters?: { studentId?: string; paid?: boolean; dueBefore?: string }
  ): Promise<(FeeDocument & { id: string })[]> {
    let query = this.db
      .collection(this.collectionName)
      .where("tenantId", "==", tenantId);

    if (filters?.studentId) {
      query = query.where("studentId", "==", filters.studentId);
    }
    if (filters?.dueBefore) {
      query = query.where("dueDate", "<", filters.dueBefore);
    }

    const snapshot = await query.get();
    const fees = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as FeeDocument & { id: string }));

    // `status` is the canonical persisted payment state. The previous query
    // used a nonexistent `paid` field, which made every overdue reminder miss
    // the records created by FeesService.
    if (filters?.paid === undefined) return fees;
    return fees.filter((fee) => {
      const isPaid = fee.status?.trim().toLowerCase() === "paid";
      return filters.paid ? isPaid : !isPaid;
    });
  }

  async getTotalRevenue(tenantId: string): Promise<number> {
    const snapshot = await this.db
      .collection(this.collectionName)
      .where("tenantId", "==", tenantId)
      .get();
    return snapshot.docs.reduce((sum, doc) => sum + (doc.data().amountPaid || 0), 0);
  }

  async getRecentPayments(tenantId: string, limit = 5): Promise<(FeeDocument & { id: string })[]> {
    const snapshot = await this.db
      .collection(this.collectionName)
      .where("tenantId", "==", tenantId)
      .orderBy("createdAt", "desc")
      .limit(limit)
      .get();
    return snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as FeeDocument & { id: string }));
  }

  async count(tenantId: string): Promise<number> {
    const snapshot = await this.db
      .collection(this.collectionName)
      .where("tenantId", "==", tenantId)
      .get();
    return snapshot.size;
  }

  async exists(id: string, tenantId: string): Promise<boolean> {
    const doc = await this.db.collection(this.collectionName).doc(id).get();
    return doc.exists && doc.data()?.tenantId === tenantId;
  }

  async save(document: FeeDocument, tenantId: string): Promise<FeeDocument> {
    try {
      if (document.id) {
        const docRef = this.db.collection(this.collectionName).doc(document.id);
        const docSnap = await docRef.get();
        if (docSnap.exists) {
          if (docSnap.data()?.tenantId && docSnap.data()?.tenantId !== tenantId) {
            throw new Error("Unauthorized");
          }
          await this.update(document.id, document, tenantId);
        } else {
          await docRef.set({
            ...document,
            tenantId,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          });
        }
        const updated = await this.findById(document.id, tenantId);
        return updated || ({ ...document, id: document.id, tenantId } as any);
      } else {
        const newId = await this.create(document, tenantId);
        const created = await this.findById(newId, tenantId);
        if (!created) throw new Error("Fee not found after create.");
        return created;
      }
    } catch (error) {
      throw new RepositoryException("Failed to save fee", { tenantId, docId: document.id });
    }
  }
}
