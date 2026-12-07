// Adjustment Periods — Firestore access (Dec 2026).
// Two collections:
// - `adjustment_assignments`: one doc per covered (or uncovered) period slot.
// - `adjustment_debts`: one doc per teacher per tenant (the debt ledger).
// Queries use equality filters only (zigzag merge — no composite index
// needed); ordering is done in memory.

import { adminDb, dbTimestamp } from "@/lib/firebase-admin";
import { serializeDoc } from "./base.repository";
import type { AdjustmentAssignment, AdjustmentDebt } from "@/types/adjustment";
import type { IAdjustmentRepository } from "@/interfaces/IAdjustmentRepository";
import type { Firestore } from "firebase-admin/firestore";

export class AdjustmentRepository implements IAdjustmentRepository {
  private db: Firestore;
  private assignmentsCollection = "adjustment_assignments";
  private debtsCollection = "adjustment_debts";

  constructor() {
    this.db = adminDb;
  }

  async createAssignment(
    data: Omit<AdjustmentAssignment, "id" | "createdAt">,
    tenantId: string
  ): Promise<string> {
    const docRef = await this.db.collection(this.assignmentsCollection).add({
      ...data,
      createdAt: dbTimestamp,
      updatedAt: dbTimestamp,
      tenantId,
      schoolId: tenantId,
    });
    return docRef.id;
  }

  async updateAssignment(id: string, data: Partial<AdjustmentAssignment>, tenantId: string): Promise<void> {
    const docRef = this.db.collection(this.assignmentsCollection).doc(id);
    const snap = await docRef.get();
    if (!snap.exists) return;
    const existing = snap.data();
    if (existing?.tenantId && existing.tenantId !== tenantId && existing.schoolId !== tenantId) {
      throw new Error("Document not found or unauthorized");
    }
    await docRef.update({ ...data, updatedAt: dbTimestamp });
  }

  async findAssignmentsByTenant(tenantId: string): Promise<(AdjustmentAssignment & { id: string })[]> {
    const snapshot = await this.db
      .collection(this.assignmentsCollection)
      .where("tenantId", "==", tenantId)
      .get();
    return snapshot.docs.map((doc) => serializeDoc<AdjustmentAssignment>(doc));
  }

  private debtDocId(teacherId: string, tenantId: string): string {
    return `${tenantId}_${teacherId}`;
  }

  async findDebtByTeacher(teacherId: string, tenantId: string): Promise<(AdjustmentDebt & { id: string }) | null> {
    const docRef = this.db.collection(this.debtsCollection).doc(this.debtDocId(teacherId, tenantId));
    const snap = await docRef.get();
    if (!snap.exists) return null;
    return serializeDoc<AdjustmentDebt>(snap);
  }

  async findAllDebts(tenantId: string): Promise<(AdjustmentDebt & { id: string })[]> {
    const snapshot = await this.db
      .collection(this.debtsCollection)
      .where("tenantId", "==", tenantId)
      .get();
    return snapshot.docs.map((doc) => serializeDoc<AdjustmentDebt>(doc));
  }

  async upsertDebt(debt: Omit<AdjustmentDebt, "id">, tenantId: string): Promise<void> {
    const docRef = this.db.collection(this.debtsCollection).doc(this.debtDocId(debt.teacherId, tenantId));
    await docRef.set(
      {
        ...debt,
        tenantId,
        schoolId: tenantId,
        lastUpdated: dbTimestamp,
      },
      { merge: true }
    );
  }
}
