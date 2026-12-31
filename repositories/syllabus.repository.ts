// repositories/syllabus.repository.ts
import { BaseRepository, serializeDoc } from "./base.repository";
import { adminDb, dbTimestamp } from "@/lib/firebase-admin";
import type { ISyllabusRepository } from "@/interfaces/ISyllabusRepository";
import { formatClassLabel, looseNameKey } from "@/lib/utils/formatClassLabel";

export interface Syllabus {
  tenantId: string;
  classGrade: string;
  subject: string;
  title?: string;
  description?: string;
  // B11: the Add Material form sends these and the list renders them, but
  // the interface did not declare them.
  type?: string;
  fileUrl?: string;
  linkUrl?: string;
  content?: any;
  deleted?: boolean;
  createdBy?: string;
}

export class SyllabusRepository extends BaseRepository<Syllabus> implements ISyllabusRepository {
  constructor() {
    super("syllabus");
  }

  async findWithFilters(
    tenantId: string,
    filters?: { classGrade?: string; subject?: string }
  ): Promise<(Syllabus & { id: string })[]> {
    // Live failure (5 Dec audit): filtering by class returned 0 rows even
    // though the class's materials exist, while All Classes listed them.
    // The old code added `.where("classGrade", "==", ...)` (and
    // `.where("subject", "==", ...)`) to the Firestore query, which needs
    // composite indexes (tenantId, classGrade, createdAt) and
    // (tenantId, subject, createdAt) — firestore.indexes.json declares
    // only (tenantId, createdAt) for syllabus, so Firestore threw
    // FAILED_PRECONDITION, the route answered 500, and the page rendered
    // an empty list after its retries. Query by tenant only (covered by
    // the declared index) and filter in memory — the same pattern
    // fees.repository.ts uses for its `paid` filter. The syllabus
    // collection is tiny (a handful of materials per tenant), so this
    // costs nothing and needs no console/index deploy step.
    // Audit 30 Dec 2026: material created successfully but never
    // listed (admin + Course Syllabus empty). The tenantId+createdAt
    // orderBy needs a composite index; where that index is not
    // deployed Firestore throws FAILED_PRECONDITION and the list
    // renders empty. Query by tenant only and sort in memory —
    // no index dependency, and docs without createdAt still list.
    const snapshot = await this.db
      .collection(this.collectionName)
      .where("tenantId", "==", tenantId)
      .get();

    const all = snapshot.docs
      .map((doc) => serializeDoc<Syllabus>(doc))
      .sort((a: any, b: any) => {
        const ta = a.createdAt?.toDate ? a.createdAt.toDate().getTime() : Date.parse(a.createdAt || "") || 0;
        const tb = b.createdAt?.toDate ? b.createdAt.toDate().getTime() : Date.parse(b.createdAt || "") || 0;
        return tb - ta;
      });

    // Normalise class labels on both sides: the dropdown sends the
    // formatted label ("Class 1") while stored values may be "1",
    // "class 1" or "Grade 1" — all mean the same class.
    const wantedClass = filters?.classGrade
      ? looseNameKey(formatClassLabel(filters.classGrade).replace(/^class\s*/i, ""))
      : "";
    const wantedSubject = filters?.subject ? looseNameKey(filters.subject) : "";

    return all.filter((m) => {
      // Soft-deleted records must never surface: softDelete only flips the
      // flag, so without this the delete button looks dead (the material
      // stays visible even after a successful DELETE + refetch).
      if ((m as any).deleted === true) return false;
      if (
        wantedClass &&
        looseNameKey(formatClassLabel(m.classGrade).replace(/^class\s*/i, "")) !== wantedClass
      )
        return false;
      if (wantedSubject && looseNameKey(m.subject || "") !== wantedSubject)
        return false;
      return true;
    });
  }

  async softDelete(id: string, tenantId: string): Promise<void> {
    const docRef = this.db.collection(this.collectionName).doc(id);
    const docSnap = await docRef.get();
    if (!docSnap.exists || docSnap.data()?.tenantId !== tenantId) {
      throw new Error("Syllabus not found or unauthorized");
    }
    await docRef.update({
      deleted: true,
      deletedAt: dbTimestamp,
      updatedAt: dbTimestamp,
    });
  }

  async updateSyllabus(
    id: string,
    tenantId: string,
    data: Partial<Syllabus>
  ): Promise<void> {
    const docRef = this.db.collection(this.collectionName).doc(id);
    const docSnap = await docRef.get();
    if (!docSnap.exists || docSnap.data()?.tenantId !== tenantId) {
      throw new Error("Syllabus not found or unauthorized");
    }
    await docRef.update({
      ...data,
      updatedAt: dbTimestamp,
    });
  }
}
