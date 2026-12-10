import { BaseRepository } from "./base.repository";
import { adminDb, dbTimestamp } from "@/lib/firebase-admin";
import type { IAcademicYearRepository } from "@/interfaces/IAcademicYearRepository";
import { NotFoundException } from "@/errors/AppError";

export interface AcademicYear {
  name: string;
  startDate: string | any;
  endDate: string | any;
  isCurrent: boolean;
  tenantId: string;
  createdBy?: string;
}

export class AcademicYearRepository extends BaseRepository<AcademicYear> implements IAcademicYearRepository {
  constructor() {
    super("academicYears");
  }

  async findAllByTenant(tenantId: string): Promise<(AcademicYear & { id: string })[]> {
    try {
      const snapshot = await this.db
        .collection(this.collectionName)
        .where("tenantId", "==", tenantId)
        .orderBy("startDate", "desc")
        .get();
      return snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as AcademicYear & { id: string }));
    } catch {
      try {
        const snapshot = await this.db
          .collection(this.collectionName)
          .where("tenantId", "==", tenantId)
          .get();
        return snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as AcademicYear & { id: string }));
      } catch {
        return [];
      }
    }
  }

  /** The tenant's current academic year (isCurrent === true), or null. */
  async findCurrent(tenantId: string): Promise<(AcademicYear & { id: string }) | null> {
    const snapshot = await this.db
      .collection(this.collectionName)
      .where("tenantId", "==", tenantId)
      .where("isCurrent", "==", true)
      .limit(1)
      .get();
    if (snapshot.empty) return null;
    const doc = snapshot.docs[0];
    return { id: doc.id, ...doc.data() } as AcademicYear & { id: string };
  }

  async createIfAbsentByName(
    name: string,
    data: { startDate: string; endDate: string; isCurrent: boolean; tenantId: string; createdBy?: string },
    tenantId: string
  ): Promise<string> {
    const existing = await this.findAllByTenant(tenantId);
    const found = existing.find((ay) => ay.name === name);
    if (found) {
      return found.id;
    }

    return this.create(
      { name, ...data },
      tenantId
    );
  }

  async setCurrent(id: string, tenantId: string): Promise<void> {
    if (id) {
      const docRef = this.db.collection(this.collectionName).doc(id);
      const docSnap = await docRef.get();
      if (!docSnap.exists || docSnap.data()?.tenantId !== tenantId) {
        throw new NotFoundException("Academic year not found or access denied for this tenant");
      }
    }

    // Unset all current flags for this tenant
    const all = await this.db
      .collection(this.collectionName)
      .where("tenantId", "==", tenantId)
      .get();
    const batch = this.db.batch();
    all.docs.forEach(doc => batch.update(doc.ref, { isCurrent: false }));
    await batch.commit();

    // Set the target as current
    if (id) {
      await this.db.collection(this.collectionName).doc(id).update({ isCurrent: true });
    }
  }
}

export const academicYearRepository = new AcademicYearRepository();
