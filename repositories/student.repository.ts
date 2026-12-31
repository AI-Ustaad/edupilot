// repositories/student.repository.ts
import { BaseRepository } from "./base.repository";
import { StudentFilter, StudentAnalytics, TimelineEntry } from "@/types/student";
import { IStudentRepository } from "@/interfaces/IStudentRepository";
import { StudentDocument } from "@/documents/StudentDocument";
import { PaginatedResult } from "@/types/api";
import { RepositoryException } from "@/errors/AppError";
import { dbTimestamp } from "@/lib/firebase-admin";
import { formatClassLabel, sectionsMatch } from "@/lib/utils/formatClassLabel";

export class StudentRepository extends BaseRepository<StudentDocument> implements IStudentRepository
{
  constructor() {
    super("students");
  }

  // 🚀 NEW: Enterprise save method (UPSERT)
  async save(document: StudentDocument, tenantId: string): Promise<StudentDocument> {
    try {
      if (document.id) {
        await this.update(document.id, document, tenantId);
        const updated = await this.findById(document.id, tenantId);
        if (!updated) throw new Error("Student not found after update.");
        return updated;
      } else {
        const newId = await this.create(document, tenantId);
        const created = await this.findById(newId, tenantId);
        if (!created) throw new Error("Student not found after create.");
        return created;
      }
    } catch (error) {
      throw new RepositoryException("Failed to save student", { tenantId, docId: document.id });
    }
  }

  /**
   * T11: raw student documents for one tenant (tenantId-only query, no
   * schoolId merge — exactly what FeesService.reconcileTenantFees used
   * to read via adminDb). Returned docs carry their Firestore id.
   */
  async listRawByTenant(tenantId: string): Promise<(StudentDocument & { id: string })[]> {
    const snapshot = await this.db
      .collection(this.collectionName)
      .where("tenantId", "==", tenantId)
      .get();
    return snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as StudentDocument & { id: string }));
  }

  async findByRollNumber(
    rollNumber: string,
    tenantId: string,
    classGrade?: string,
    section?: string
  ): Promise<StudentDocument | null> {
    try {
      const rollStr = String(rollNumber);
      const rollNum = Number(rollNumber);

      const fetchDocsForRoll = async (val: string | number, targetClass?: string) => {
        let q: FirebaseFirestore.Query = this.db
          .collection(this.collectionName)
          .where("tenantId", "==", tenantId)
          .where("rollNumber", "==", val);

        if (targetClass) {
          q = q.where("classGrade", "==", targetClass);
        }
        if (section) {
          q = q.where("section", "==", section);
        }
        return await q.limit(1).get();
      };

      let snapshot = await fetchDocsForRoll(rollStr, classGrade);
      if (snapshot.empty && !isNaN(rollNum)) {
        snapshot = await fetchDocsForRoll(rollNum, classGrade);
      }

      // Check alternate class format if classGrade was provided (e.g. "Class 1" vs "1")
      if (snapshot.empty && classGrade) {
        const altClass = classGrade.startsWith("Class ")
          ? classGrade.replace(/^Class\s*/i, "").trim()
          : `Class ${classGrade}`.trim();
        snapshot = await fetchDocsForRoll(rollStr, altClass);
        if (snapshot.empty && !isNaN(rollNum)) {
          snapshot = await fetchDocsForRoll(rollNum, altClass);
        }
      }

      if (snapshot.empty) return null;
      const doc = snapshot.docs[0];
      return { id: doc.id, ...doc.data() } as StudentDocument;
    } catch (error) {
      throw new RepositoryException("Failed to find student by roll number", {
        rollNumber,
        tenantId,
        classGrade,
        section,
      });
    }
  }

  // T11: count of non-deleted students for the tenant, using the same
  // tenantId-only query the subscriptions route previously ran inline.
  async countNonDeleted(tenantId: string): Promise<number> {
    const snapshot = await this.db
      .collection(this.collectionName)
      .where("tenantId", "==", tenantId)
      .get();
    return snapshot.docs.filter((doc) => !doc.data()?.deleted).length;
  }

  // B23: every roll number in use for the tenant, so the service can
  // assign the smallest missing one (gap-filling) to a new admission
  // instead of leaving the roll blank or re-using max+1 forever.
  async findAllRollNumbers(tenantId: string): Promise<(string | number)[]> {
    try {
      const snapshot = await this.db
        .collection(this.collectionName)
        .where("tenantId", "==", tenantId)
        .select("rollNumber")
        .get();
      return snapshot.docs
        .map((doc) => doc.data()?.rollNumber)
        .filter((v) => v !== undefined && v !== null && v !== "");
    } catch (error) {
      throw new RepositoryException("Failed to list student roll numbers", {
        tenantId,
      });
    }
  }

  async findByClass(
    className: string,
    tenantId: string
  ): Promise<StudentDocument[]> {
    try {
      const snapshot = await this.db
        .collection(this.collectionName)
        .where("tenantId", "==", tenantId)
        .where("classGrade", "==", className)
        .orderBy("rollNumber", "asc")
        .get();

      return snapshot.docs.map(
        (doc) => ({ id: doc.id, ...doc.data() }) as StudentDocument
      );
    } catch (error) {
      throw new RepositoryException("Failed to find students by class", {
        className,
        tenantId,
      });
    }
  }

  async findBySection(
    className: string,
    section: string,
    tenantId: string
  ): Promise<StudentDocument[]> {
    try {
      const snapshot = await this.db
        .collection(this.collectionName)
        .where("tenantId", "==", tenantId)
        .where("classGrade", "==", className)
        .where("section", "==", section)
        .orderBy("rollNumber", "asc")
        .get();

      return snapshot.docs.map(
        (doc) => ({ id: doc.id, ...doc.data() }) as StudentDocument
      );
    } catch (error) {
      throw new RepositoryException("Failed to find students by section", {
        className,
        section,
        tenantId,
      });
    }
  }

  async search(
    tenantId: string,
    query: string
  ): Promise<StudentDocument[]> {
    try {
      const all = await this.findAll(tenantId);
      const lowerQuery = query.toLowerCase();
      return all.filter(
        (s) =>
          s.fullName?.toLowerCase().includes(lowerQuery) ||
          s.fatherName?.toLowerCase().includes(lowerQuery) ||
          String(s.rollNumber).includes(query) ||
          s.cnic?.includes(query) ||
          s.phone?.includes(query) ||
          s.email?.toLowerCase().includes(lowerQuery)
      );
    } catch (error) {
      throw new RepositoryException("Failed to search students", {
        query,
        tenantId,
      });
    }
  }

  async countByClass(
    tenantId: string
  ): Promise<Record<string, number>> {
    try {
      const all = await this.findAll(tenantId);
      const countMap: Record<string, number> = {};
      for (const s of all) {
        const cls = s.classGrade || "Unknown";
        countMap[cls] = (countMap[cls] || 0) + 1;
      }
      return countMap;
    } catch (error) {
      throw new RepositoryException("Failed to count students by class", {
        tenantId,
      });
    }
  }

  async findActiveStudents(
    tenantId: string
  ): Promise<StudentDocument[]> {
    try {
      const snapshot = await this.db
        .collection(this.collectionName)
        .where("tenantId", "==", tenantId)
        .where("deleted", "==", false)
        .where("admissionStatus", "==", "approved")
        .orderBy("rollNumber", "asc")
        .get();

      return snapshot.docs.map(
        (doc) => ({ id: doc.id, ...doc.data() } as StudentDocument)
      );
    } catch (error) {
      // Fallback: if composite index not yet deployed, fetch and filter in-memory
      const all = await this.findAll(tenantId);
      return all
        .filter((s) => !s.deleted && s.admissionStatus === "approved")
        .sort((a, b) => Number(a.rollNumber || 0) - Number(b.rollNumber || 0));
    }
  }

  async batchFindByIds(
    tenantId: string,
    ids: string[]
  ): Promise<StudentDocument[]> {
    if (ids.length === 0) return [];
    try {
      const results: StudentDocument[] = [];
      // Firestore `in` query supports max 30 items
      for (let i = 0; i < ids.length; i += 30) {
        const batch = ids.slice(i, i + 30);
        const snapshot = await this.db
          .collection(this.collectionName)
          .where("tenantId", "==", tenantId)
          .where("__name__", "in", batch)
          .get();
        snapshot.docs.forEach((doc) => {
          results.push({ id: doc.id, ...doc.data() } as StudentDocument);
        });
      }
      return results;
    } catch (error) {
      throw new RepositoryException("Failed to batch find students", {
        tenantId,
        count: ids.length,
      });
    }
  }

  // Transport (feature #8): students assigned to one route. Single-field
  // query on transportRouteId; tenant check in memory (same discipline as
  // AlertDeliveryRepository — no composite index required).
  async findByTransportRoute(routeId: string, tenantId: string): Promise<StudentDocument[]> {
    const snapshot = await this.db
      .collection(this.collectionName)
      .where("transportRouteId", "==", routeId)
      .get();
    return snapshot.docs
      .map((doc) => ({ id: doc.id, ...doc.data() } as StudentDocument))
      .filter((s) => !s.tenantId || s.tenantId === tenantId);
  }

  async countByClassAndSection(
    tenantId: string
  ): Promise<Record<string, Record<string, number>>> {
    try {
      const all = await this.findAll(tenantId);
      const map: Record<string, Record<string, number>> = {};
      for (const s of all) {
        if (s.deleted) continue;
        const cls = s.classGrade || "Unknown";
        const sec = s.section || "Unknown";
        if (!map[cls]) map[cls] = {};
        map[cls][sec] = (map[cls][sec] || 0) + 1;
      }
      return map;
    } catch (error) {
      throw new RepositoryException("Failed to count students by class and section", {
        tenantId,
      });
    }
  }

  // ─── Enterprise Methods ────────────────────────────────────────────────────

  async findByAdmissionNo(
    admissionNo: string,
    tenantId: string
  ): Promise<StudentDocument | null> {
    try {
      const snapshot = await this.db
        .collection(this.collectionName)
        .where("tenantId", "==", tenantId)
        .where("admissionNumber", "==", admissionNo)
        .limit(1)
        .get();
      if (snapshot.empty) return null;
      const doc = snapshot.docs[0];
      return { id: doc.id, ...doc.data() } as StudentDocument;
    } catch (error) {
      throw new RepositoryException("Failed to find student by admission no", { admissionNo, tenantId });
    }
  }

  async findByStatus(
    status: string,
    tenantId: string
  ): Promise<StudentDocument[]> {
    try {
      const snapshot = await this.db
        .collection(this.collectionName)
        .where("tenantId", "==", tenantId)
        .where("status", "==", status)
        .get();
      return snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }) as StudentDocument);
    } catch (error) {
      throw new RepositoryException("Failed to find students by status", { status, tenantId });
    }
  }

  async findByHouse(
    house: string,
    tenantId: string
  ): Promise<StudentDocument[]> {
    try {
      const snapshot = await this.db
        .collection(this.collectionName)
        .where("tenantId", "==", tenantId)
        .where("house", "==", house)
        .get();
      return snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }) as StudentDocument);
    } catch (error) {
      throw new RepositoryException("Failed to find students by house", { house, tenantId });
    }
  }

  async findByParent(
    parentId: string,
    tenantId: string
  ): Promise<StudentDocument[]> {
    try {
      const snapshot = await this.db
        .collection(this.collectionName)
        .where("tenantId", "==", tenantId)
        .where("parentId", "==", parentId)
        .get();
      return snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }) as StudentDocument);
    } catch (error) {
      throw new RepositoryException("Failed to find students by parent", { parentId, tenantId });
    }
  }

  async findByTransport(
    transportRouteId: string,
    tenantId: string
  ): Promise<StudentDocument[]> {
    try {
      const snapshot = await this.db
        .collection(this.collectionName)
        .where("tenantId", "==", tenantId)
        .where("transportRouteId", "==", transportRouteId)
        .get();
      return snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }) as StudentDocument);
    } catch (error) {
      throw new RepositoryException("Failed to find students by transport", { transportRouteId, tenantId });
    }
  }

  async findByHostel(
    hostelId: string,
    tenantId: string
  ): Promise<StudentDocument[]> {
    try {
      const snapshot = await this.db
        .collection(this.collectionName)
        .where("tenantId", "==", tenantId)
        .where("hostelId", "==", hostelId)
        .get();
      return snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }) as StudentDocument);
    } catch (error) {
      throw new RepositoryException("Failed to find students by hostel", { hostelId, tenantId });
    }
  }

  async findGraduated(tenantId: string): Promise<StudentDocument[]> {
    return this.findByStatus("graduated", tenantId);
  }

  async findTransferred(tenantId: string): Promise<StudentDocument[]> {
    return this.findByStatus("transferred", tenantId);
  }

  async findDeleted(tenantId: string): Promise<StudentDocument[]> {
    try {
      const snapshot = await this.db
        .collection(this.collectionName)
        .where("tenantId", "==", tenantId)
        .where("deleted", "==", true)
        .get();
      return snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as StudentDocument));
    } catch (error) {
      throw new RepositoryException("Failed to find deleted students", { tenantId });
    }
  }

  async advancedFilter(
    tenantId: string,
    filter: StudentFilter
  ): Promise<PaginatedResult<StudentDocument>> {
    try {
      let all = await this.findAll(tenantId);

      // Apply in-memory filters (Firestore doesn't support composite queries well)
      let filtered = all.filter(s => {
        // Audit 31: loose class/section match — a student stored with
        // the legacy truncated section ("N") must still be found when
        // the dropdown offers the full name, and vice versa. Strict
        // equality emptied the Skills/Behavior student lists.
        if (filter.classGrade && formatClassLabel(s.classGrade) !== formatClassLabel(filter.classGrade)) return false;
        if (filter.section && !sectionsMatch(s.section, filter.section)) return false;
        if (filter.gender && s.gender !== filter.gender) return false;
        if (filter.status && (s.status || "active") !== filter.status) return false;
        if (filter.house && s.house !== filter.house) return false;
        if (filter.academicYear && s.academicYear !== filter.academicYear) return false;
        if (filter.search) {
          const q = filter.search.toLowerCase();
          const matches =
            s.fullName?.toLowerCase().includes(q) ||
            s.fatherName?.toLowerCase().includes(q) ||
            String(s.rollNumber).includes(q) ||
            s.admissionNumber?.includes(q) ||
            s.phone?.includes(q) ||
            s.cnic?.includes(q) ||
            s.email?.toLowerCase().includes(q);
          if (!matches) return false;
        }
        return true;
      });

      // Sorting
      const orderBy = filter.orderBy || "rollNumber";
      const dir = filter.direction === "desc" ? -1 : 1;
      filtered.sort((a, b) => {
        const aVal = (a as unknown as Record<string, unknown>)[orderBy];
        const bVal = (b as unknown as Record<string, unknown>)[orderBy];
        if (aVal == null && bVal == null) return 0;
        if (aVal == null) return 1;
        if (bVal == null) return -1;
        if (typeof aVal === "number" && typeof bVal === "number") return (aVal - bVal) * dir;
        return String(aVal).localeCompare(String(bVal)) * dir;
      });

      // Pagination
      const total = filtered.length;
      const page = filter.page || 1;
      const limit = filter.limit || 20;
      const totalPages = Math.ceil(total / limit) || 1;
      const start = (page - 1) * limit;
      const data = filtered.slice(start, start + limit);

      return { data, total, page, totalPages };
    } catch (error) {
      throw new RepositoryException("Failed to advanced filter students", { tenantId, filter });
    }
  }

  async bulkUpdate(
    tenantId: string,
    ids: string[],
    data: Partial<StudentDocument>
  ): Promise<void> {
    if (ids.length === 0) return;
    try {
      const existing = await this.batchFindByIds(tenantId, ids);
      if (existing.length !== ids.length) {
        throw new RepositoryException("Failed to bulk update students: unauthorized or missing students", {
          tenantId,
          requested: ids.length,
          found: existing.length,
        });
      }
      const batch = this.db.batch();
      for (const id of ids) {
        const docRef = this.db.collection(this.collectionName).doc(id);
        batch.update(docRef, { ...data, updatedAt: dbTimestamp });
      }
      await batch.commit();
    } catch (error) {
      if (error instanceof RepositoryException) throw error;
      throw new RepositoryException("Failed to bulk update students", { tenantId, count: ids.length });
    }
  }

  async bulkDelete(tenantId: string, ids: string[]): Promise<void> {
    if (ids.length === 0) return;
    try {
      const existing = await this.batchFindByIds(tenantId, ids);
      if (existing.length !== ids.length) {
        throw new RepositoryException("Failed to bulk delete students: unauthorized or missing students", {
          tenantId,
          requested: ids.length,
          found: existing.length,
        });
      }
      const batch = this.db.batch();
      for (const id of ids) {
        const docRef = this.db.collection(this.collectionName).doc(id);
        batch.update(docRef, { deleted: true, deletedAt: dbTimestamp, updatedAt: dbTimestamp });
      }
      await batch.commit();
    } catch (error) {
      if (error instanceof RepositoryException) throw error;
      throw new RepositoryException("Failed to bulk delete students", { tenantId, count: ids.length });
    }
  }

  async archive(tenantId: string, id: string): Promise<void> {
    await this.update(id, { status: "archived" } as Partial<StudentDocument>, tenantId);
  }

  async restore(tenantId: string, id: string): Promise<void> {
    try {
      const docRef = this.db.collection(this.collectionName).doc(id);
      await docRef.update({
        status: "active",
        deleted: false,
        deletedAt: null,
        updatedAt: dbTimestamp,
      });
    } catch (error) {
      throw new RepositoryException("Failed to restore student", { tenantId, id });
    }
  }

  async studentAnalytics(tenantId: string): Promise<StudentAnalytics> {
    try {
      const all = await this.findAll(tenantId);
      const analytics: StudentAnalytics = {
        total: all.length,
        active: 0,
        graduated: 0,
        transferred: 0,
        suspended: 0,
        archived: 0,
        dropped: 0,
        byClass: {},
        bySection: {},
        byGender: {},
        byHouse: {},
        riskCount: 0,
      };

      for (const s of all) {
        const status = s.status || (s.deleted ? "archived" : "active");
        if (status === "active") analytics.active++;
        else if (status === "graduated") analytics.graduated++;
        else if (status === "transferred") analytics.transferred++;
        else if (status === "suspended") analytics.suspended++;
        else if (status === "archived") analytics.archived++;
        else if (status === "dropped") analytics.dropped++;

        const cls = s.classGrade || "Unknown";
        analytics.byClass[cls] = (analytics.byClass[cls] || 0) + 1;

        const sec = s.section || "Unknown";
        if (!analytics.bySection[cls]) analytics.bySection[cls] = {};
        analytics.bySection[cls][sec] = (analytics.bySection[cls][sec] || 0) + 1;

        const gender = s.gender || "Unknown";
        analytics.byGender[gender] = (analytics.byGender[gender] || 0) + 1;

        if (s.house) {
          analytics.byHouse[s.house] = (analytics.byHouse[s.house] || 0) + 1;
        }
      }

      return analytics;
    } catch (error) {
      throw new RepositoryException("Failed to compute student analytics", { tenantId });
    }
  }

  // 🟢 Helper Method for Date Parsing
  private toIsoDate(value: any): string | null {
    if (!value) return null;

    // Firestore Timestamp
    if (typeof value?.toDate === "function") {
      return value.toDate().toISOString();
    }

    // JS Date
    if (value instanceof Date) {
      return value.toISOString();
    }

    // ISO String
    if (typeof value === "string") {
      const d = new Date(value);
      return isNaN(d.getTime()) ? null : d.toISOString();
    }

    return null;
  }

  async timeline(tenantId: string, studentId: string): Promise<TimelineEntry[]> {
    try {
      const student = await this.findById(studentId, tenantId);
      if (!student) return [];

      const entries: TimelineEntry[] = [];

      // Admission entry
      const created = this.toIsoDate(student.createdAt || student.metadata?.createdAt);
      if (created) {
        entries.push({
          date: created,
          type: "admission",
          title: "Student Admitted",
          description: `Admitted to class ${student.classGrade} section ${student.section}`,
          metadata: { admissionNumber: student.admissionNumber },
        });
      }

      // Promotion entries (legacy field: older student docs may carry it).
      const studentWithHistory = student as StudentDocument & {
        promotionHistory?: Array<{
          promotedAt?: unknown;
          fromClass?: string;
          fromSection?: string;
          toClass?: string;
          toSection?: string;
          academicYear?: string;
        }>;
        promotedAt?: unknown;
      };
      if (Array.isArray(studentWithHistory.promotionHistory)) {
        for (const promo of studentWithHistory.promotionHistory) {
          if (!promo) continue;
          const promoDate = this.toIsoDate(promo.promotedAt);
          if (promoDate) {
            entries.push({
              date: promoDate,
              type: "promotion",
              title: "Promoted",
              description: `Promoted from ${promo.fromClass}-${promo.fromSection} to ${promo.toClass}-${promo.toSection}`,
              metadata: { academicYear: promo.academicYear },
            });
          }
        }
      }

      // Graduation entry
      const promoted = this.toIsoDate(studentWithHistory.promotedAt);
      if (student.status === "graduated" && promoted) {
        entries.push({
          date: promoted,
          type: "graduation",
          title: "Graduated",
          description: `Student graduated from class ${student.classGrade}`,
        });
      }

      // Transfer entry
      const updated = this.toIsoDate(student.updatedAt);
      if (student.status === "transferred" && updated) {
        entries.push({
          date: updated,
          type: "transfer",
          title: "Transferred",
          description: "Student transferred to another institution",
        });
      }

      // Sort by date descending
      entries.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

      return entries;
    } catch (error) {
      throw new RepositoryException("Failed to build student timeline", { tenantId, studentId, originalError: error });
    }
  }

  async softDelete(studentId: string, tenantId: string): Promise<void> {
    await this.delete(studentId, tenantId);
  }

  async delete(studentId: string, tenantId: string): Promise<void> {
    const docRef = this.db.collection(this.collectionName).doc(studentId);
    const snap = await docRef.get();
    if (snap.exists) {
      const data = snap.data();
      if (!data?.tenantId || data.tenantId === tenantId || data.schoolId === tenantId) {
        await docRef.delete();
      }
    }
  }
}

export const studentRepository = new StudentRepository();
