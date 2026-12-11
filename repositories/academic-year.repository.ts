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

/** Comparable timestamp for a stored start/end date (string, Date, or Firestore Timestamp). */
function dateValue(value: unknown): number {
  if (value instanceof Date) return value.getTime();
  if (typeof value === "string" || typeof value === "number") {
    const parsed = Date.parse(String(value));
    return Number.isNaN(parsed) ? 0 : parsed;
  }
  if (value && typeof value === "object") {
    const ts = value as { toDate?: unknown; _seconds?: unknown; seconds?: unknown };
    if (typeof ts.toDate === "function") return (ts.toDate as () => Date)().getTime();
    if (typeof ts._seconds === "number") return ts._seconds * 1000;
    if (typeof ts.seconds === "number") return ts.seconds * 1000;
  }
  return 0;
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

  /**
   * The tenant's current academic year (isCurrent === true), or null.
   * If legacy/dual data has more than one isCurrent record, the one with
   * the latest startDate wins — deterministically, regardless of the
   * order Firestore returns them in (an unordered limit(1) previously
   * surfaced the older year on Promote while both showed Current).
   * Read-only: this never rewrites the stored flags.
   */
  async findCurrent(tenantId: string): Promise<(AcademicYear & { id: string }) | null> {
    const snapshot = await this.db
      .collection(this.collectionName)
      .where("tenantId", "==", tenantId)
      .where("isCurrent", "==", true)
      .get();
    if (snapshot.empty) return null;
    const currents = snapshot.docs.map(
      (doc) => ({ id: doc.id, ...doc.data() } as AcademicYear & { id: string })
    );
    currents.sort(
      (a, b) =>
        dateValue(b.startDate) - dateValue(a.startDate) ||
        dateValue(b.endDate) - dateValue(a.endDate) ||
        a.id.localeCompare(b.id)
    );
    return currents[0];
  }

  /**
   * Creating a year with isCurrent=true unsets isCurrent on every other
   * year for the tenant in the SAME batch commit as the create, so the
   * tenant can never be left with two current years (or, on failure,
   * with a half-applied switch). Non-current creates keep the plain
   * BaseRepository path.
   */
  async create(data: AcademicYear, tenantId: string): Promise<string> {
    if (!data.isCurrent) {
      return super.create(data, tenantId);
    }
    const collection = this.db.collection(this.collectionName);
    const existing = await collection.where("tenantId", "==", tenantId).get();
    const newRef = collection.doc();
    const batch = this.db.batch();
    batch.set(newRef, {
      ...data,
      createdAt: dbTimestamp,
      updatedAt: dbTimestamp,
      tenantId,
      schoolId: (data as any)?.schoolId || tenantId,
    });
    existing.docs.forEach((doc) => batch.update(doc.ref, { isCurrent: false }));
    await batch.commit();
    return newRef.id;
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

    // One atomic batch: unset isCurrent on every other year for this
    // tenant and set it on the target, committed together. (Previously
    // the unset committed first and the set was a separate write, so a
    // failure or concurrent switch in between could leave zero — or
    // two — current years.) An empty id unsets all, setting none.
    const all = await this.db
      .collection(this.collectionName)
      .where("tenantId", "==", tenantId)
      .get();
    const batch = this.db.batch();
    let targetSeen = false;
    all.docs.forEach((doc) => {
      if (id && doc.id === id) {
        targetSeen = true;
        batch.update(doc.ref, { isCurrent: true });
      } else {
        batch.update(doc.ref, { isCurrent: false });
      }
    });
    if (id && !targetSeen) {
      batch.update(this.db.collection(this.collectionName).doc(id), { isCurrent: true });
    }
    await batch.commit();
  }
}

export const academicYearRepository = new AcademicYearRepository();
