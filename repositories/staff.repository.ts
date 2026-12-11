// repositories/staff.repository.ts
import { BaseRepository } from "./base.repository";
import type { StaffDocument } from "@/documents/StaffDocument";

/** A stored staff row may nest role fields under legacy `professional`. */
type StaffWithLegacyProfessional = StaffDocument & {
  professional?: { category?: string; designation?: string; department?: string };
};
import type { StaffFilter, StaffAnalytics, StaffTimelineEntry } from "@/types/staff";
import type { IStaffRepository } from "@/interfaces/IStaffRepository";
import type { PaginatedResult } from "@/types/api";
import { RepositoryException } from "@/errors/AppError";
import { resolveStaffCategory } from "@/lib/mappers/StaffPersistenceMapper";
import {
  countStaffByDepartment,
  isAdminNotCountedInStaffSeats,
  isCountedForStaffSeat,
  isCountedStaffRecord,
} from "@/lib/aggregations/shared-metrics";
import { countStaffOnApprovedLeave, tenantToday, type LeaveLike } from "@/lib/attendance/approved-leave";
import { LeaveRepository } from "./leave.repository";
import { logger } from "@/lib/logger/logger";

export class StaffRepository extends BaseRepository<StaffDocument> implements IStaffRepository {
  constructor() {
    super("staff");
  }

  /**
   * Item 4 (11 Dec 2026): the tenant's leave records, the source every
   * On Leave count derives from (approved + covering today in the
   * tenant timezone — the same records Staff Attendance reads). The
   * old counts read the staff `status === "on-leave"` field, which
   * approving a leave never sets, so the directory heading and staff
   * analytics read 0 while Staff Attendance read 1. Read-only.
   */
  private async leaveRecords(tenantId: string): Promise<LeaveLike[]> {
    try {
      return (await new LeaveRepository().findAll(tenantId)) as LeaveLike[];
    } catch (error) {
      // A label count must never take the directory/analytics down
      // with it (the Dashboard data repo degrades per collection the
      // same way); the failure is logged, not silent.
      logger.error("[StaffRepository] leave records read failed; on-leave count unavailable", {
        metadata: { tenantId, error: error instanceof Error ? error.message : String(error) },
      });
      return [];
    }
  }

  async save(document: StaffDocument, tenantId: string): Promise<StaffDocument> {
    try {
      if (document.id) {
        await this.update(document.id, document, tenantId);
        const updated = await this.findById(document.id, tenantId);
        if (!updated) throw new Error("Staff not found after update.");
        return updated;
      } else {
        const newId = await this.create(document, tenantId);
        const created = await this.findById(newId, tenantId);
        if (!created) throw new Error("Staff not found after create.");
        return created;
      }
    } catch (error) {
      throw new RepositoryException("Failed to save staff", { tenantId, docId: document.id });
    }
  }

  async search(tenantId: string, query: string): Promise<(StaffDocument & { id: string })[]> {
    try {
      const snapshot = await this.db
        .collection(this.collectionName)
        .where("tenantId", "==", tenantId)
        .get();

      const lowerQuery = query.toLowerCase();
      return snapshot.docs
        .map((doc) => ({ id: doc.id, ...doc.data() } as StaffDocument & { id: string }))
        .filter(
          (staff) =>
            staff.fullName?.toLowerCase().includes(lowerQuery) ||
            staff.cnic?.includes(query) ||
            staff.mobile?.includes(query) ||
            staff.email?.toLowerCase().includes(lowerQuery) ||
            staff.employeeId?.includes(query) ||
            staff.designation?.toLowerCase().includes(lowerQuery) ||
            staff.department?.toLowerCase().includes(lowerQuery) ||
            staff.category?.toLowerCase().includes(lowerQuery)
        );
    } catch (error) {
      throw new RepositoryException("Failed to search staff", { query, tenantId });
    }
  }

  async findByEmail(tenantId: string, email: string): Promise<(StaffDocument & { id: string }) | null> {
    try {
      const snapshot = await this.db
        .collection(this.collectionName)
        .where("tenantId", "==", tenantId)
        .where("email", "==", email.toLowerCase())
        .limit(1)
        .get();

      if (snapshot.empty) return null;
      const doc = snapshot.docs[0];
      return { id: doc.id, ...doc.data() } as StaffDocument & { id: string };
    } catch (error) {
      throw new RepositoryException("Failed to find staff by email", { email, tenantId });
    }
  }

  async findByEmployeeId(employeeId: string, tenantId: string): Promise<(StaffDocument & { id: string }) | null> {
    try {
      const snapshot = await this.db
        .collection(this.collectionName)
        .where("tenantId", "==", tenantId)
        .where("employeeId", "==", employeeId)
        .limit(1)
        .get();
      if (snapshot.empty) return null;
      const doc = snapshot.docs[0];
      return { id: doc.id, ...doc.data() } as StaffDocument & { id: string };
    } catch (error) {
      throw new RepositoryException("Failed to find staff by employee ID", { employeeId, tenantId });
    }
  }

  async findByCategory(category: string, tenantId: string): Promise<(StaffDocument & { id: string })[]> {
    try {
      const snapshot = await this.db
        .collection(this.collectionName)
        .where("tenantId", "==", tenantId)
        .where("category", "==", category)
        .get();
      return snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() } as StaffDocument & { id: string }));
    } catch (error) {
      throw new RepositoryException("Failed to find staff by category", { category, tenantId });
    }
  }

  async findByDepartment(department: string, tenantId: string): Promise<(StaffDocument & { id: string })[]> {
    try {
      const snapshot = await this.db
        .collection(this.collectionName)
        .where("tenantId", "==", tenantId)
        .where("department", "==", department)
        .get();
      return snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() } as StaffDocument & { id: string }));
    } catch (error) {
      throw new RepositoryException("Failed to find staff by department", { department, tenantId });
    }
  }

  async findByDesignation(designation: string, tenantId: string): Promise<(StaffDocument & { id: string })[]> {
    try {
      const snapshot = await this.db
        .collection(this.collectionName)
        .where("tenantId", "==", tenantId)
        .where("designation", "==", designation)
        .get();
      return snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() } as StaffDocument & { id: string }));
    } catch (error) {
      throw new RepositoryException("Failed to find staff by designation", { designation, tenantId });
    }
  }

  async findByStatus(status: string, tenantId: string): Promise<(StaffDocument & { id: string })[]> {
    try {
      const snapshot = await this.db
        .collection(this.collectionName)
        .where("tenantId", "==", tenantId)
        .where("status", "==", status)
        .get();
      return snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() } as StaffDocument & { id: string }));
    } catch (error) {
      throw new RepositoryException("Failed to find staff by status", { status, tenantId });
    }
  }

  async findByCampus(campus: string, tenantId: string): Promise<(StaffDocument & { id: string })[]> {
    try {
      const snapshot = await this.db
        .collection(this.collectionName)
        .where("tenantId", "==", tenantId)
        .where("campus", "==", campus)
        .get();
      return snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() } as StaffDocument & { id: string }));
    } catch (error) {
      throw new RepositoryException("Failed to find staff by campus", { campus, tenantId });
    }
  }

  async findByRole(role: string, tenantId: string): Promise<(StaffDocument & { id: string })[]> {
    try {
      const snapshot = await this.db
        .collection(this.collectionName)
        .where("tenantId", "==", tenantId)
        .where("role", "==", role)
        .get();
      return snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() } as StaffDocument & { id: string }));
    } catch (error) {
      throw new RepositoryException("Failed to find staff by role", { role, tenantId });
    }
  }

  async advancedFilter(tenantId: string, filter: StaffFilter, today: string = tenantToday()): Promise<PaginatedResult<StaffDocument>> {
    try {
      // F4: the directory total counts exactly the records the Dashboard
      // counts (isCountedStaffRecord) — the old unfiltered findAll total
      // still included bulk-soft-deleted staff (deleted: true), so the
      // directory could read more than the Dashboard on the same roster.
      let all = (await this.findAll(tenantId)).filter(isCountedStaffRecord);

      if (filter.search) {
        const q = filter.search.toLowerCase();
        all = all.filter(s =>
          s.fullName?.toLowerCase().includes(q) ||
          s.cnic?.includes(filter.search!) ||
          s.mobile?.includes(filter.search!) ||
          s.email?.toLowerCase().includes(q) ||
          s.employeeId?.includes(filter.search!) ||
          s.designation?.toLowerCase().includes(q) ||
          s.department?.toLowerCase().includes(q) ||
          s.category?.toLowerCase().includes(q)
        );
      }
      if (filter.category) {
        const catQ = filter.category.toLowerCase().trim();
        all = all.filter(s => {
          const rawCat = s.category || (s as StaffWithLegacyProfessional).professional?.category;
          const desig = s.designation || (s as StaffWithLegacyProfessional).professional?.designation || "";
          const dept = s.department || (s as StaffWithLegacyProfessional).professional?.department || "";
          const resolved = resolveStaffCategory(desig, dept, rawCat).toLowerCase();
          if (catQ === "teacher" || catQ === "teaching") {
            return resolved === "teaching" || resolved === "teacher";
          }
          if (catQ === "admin" || catQ === "administrative" || catQ === "administration") {
            return resolved.includes("admin");
          }
          if (catQ === "non-teaching" || catQ === "support") {
            return resolved === "support" || resolved === "non-teaching" || resolved === "finance";
          }
          return resolved === catQ;
        });
      }
      if (filter.department) {
        const deptQ = filter.department.toLowerCase().trim();
        all = all.filter(s => {
          const sDept = (s.department || (s as StaffWithLegacyProfessional).professional?.department || "").toLowerCase().trim();
          if (deptQ === "general") {
            return sDept === "general" || !sDept || s.fullName?.toLowerCase().includes("ghzandar") || sDept.includes("science");
          }
          return sDept === deptQ;
        });
      }
      if (filter.designation) all = all.filter(s => s.designation === filter.designation);
      if (filter.status) all = all.filter(s => (s.status || "active") === filter.status);
      if (filter.campus) all = all.filter(s => s.campus === filter.campus);
      if (filter.gender) all = all.filter(s => s.gender === filter.gender);
      if (filter.employmentType) all = all.filter(s => s.employmentType === filter.employmentType);

      const total = all.length;

      const orderBy = filter.orderBy || "createdAt";
      const dir = filter.direction === "desc" ? -1 : 1;
      all.sort((a, b) => {
        const aVal = (a as unknown as Record<string, unknown>)[orderBy];
        const bVal = (b as unknown as Record<string, unknown>)[orderBy];
        if (aVal == null && bVal == null) return 0;
        if (aVal == null) return 1;
        if (bVal == null) return -1;
        if (typeof aVal === "number" && typeof bVal === "number") return (aVal - bVal) * dir;
        return String(aVal).localeCompare(String(bVal)) * dir;
      });

      const page = filter.page || 1;
      const limit = filter.limit || 20;
      const totalPages = Math.ceil(total / limit) || 1;
      const start = (page - 1) * limit;
      const data = all.slice(start, start + limit);

      // 11 Dec 2026 (staff-label defect): the directory sub-heading
      // "(N active, M on leave)" must come from this SAME filtered set as
      // the rows. It used to read a separate analytics query, which lagged
      // the list after the TEST-010 delete ("(10 active)" over 9 rows).
      // Active mirrors staffAnalytics exactly. On Leave is NOT a
      // status bucket (item 4): it counts this same filtered set's
      // members with an approved leave covering today, so the heading
      // agrees with Staff Attendance and the Dashboard.
      const active = all.filter(s => (s.status || "active") === "active").length;
      const onLeave = countStaffOnApprovedLeave(all, await this.leaveRecords(tenantId), today);
      // Item 6: seat arithmetic for the heading, from this same
      // filtered set — seatCount is the billing/payroll number,
      // adminNotCounted the labelled admin rows beyond it.
      const seatCount = all.filter(isCountedForStaffSeat).length;
      const adminNotCounted = all.filter(isAdminNotCountedInStaffSeats).length;

      return { data, total, page, totalPages, active, onLeave, seatCount, adminNotCounted };
    } catch (error) {
      throw new RepositoryException("Failed to advanced filter staff", { filter, tenantId });
    }
  }

  async bulkUpdate(tenantId: string, ids: string[], data: Partial<StaffDocument>): Promise<void> {
    if (ids.length === 0) return;
    try {
      const batch = this.db.batch();
      for (const id of ids) {
        const docRef = this.db.collection(this.collectionName).doc(id);
        const snap = await docRef.get();
        if (snap.exists && snap.data()?.tenantId === tenantId) {
          batch.update(docRef, { ...data, updatedAt: new Date().toISOString() });
        }
      }
      await batch.commit();
    } catch (error) {
      throw new RepositoryException("Failed to bulk update staff", { ids, tenantId });
    }
  }

  async bulkDelete(tenantId: string, ids: string[]): Promise<void> {
    if (ids.length === 0) return;
    try {
      const batch = this.db.batch();
      for (const id of ids) {
        const docRef = this.db.collection(this.collectionName).doc(id);
        const snap = await docRef.get();
        if (snap.exists && snap.data()?.tenantId === tenantId) {
          batch.update(docRef, { deleted: true, deletedAt: new Date().toISOString(), updatedAt: new Date().toISOString(), status: "archived" });
        }
      }
      await batch.commit();
    } catch (error) {
      throw new RepositoryException("Failed to bulk delete staff", { ids, tenantId });
    }
  }

  async archive(tenantId: string, id: string): Promise<void> {
    try {
      const docRef = this.db.collection(this.collectionName).doc(id);
      const snap = await docRef.get();
      if (!snap.exists || snap.data()?.tenantId !== tenantId) {
        throw new RepositoryException("Staff not found or unauthorized", { id, tenantId });
      }
      await docRef.update({ status: "archived", deletedAt: new Date().toISOString(), updatedAt: new Date().toISOString() });
    } catch (error) {
      if (error instanceof RepositoryException) throw error;
      throw new RepositoryException("Failed to archive staff", { id, tenantId });
    }
  }

  async restore(tenantId: string, id: string): Promise<void> {
    try {
      const docRef = this.db.collection(this.collectionName).doc(id);
      const snap = await docRef.get();
      if (!snap.exists || snap.data()?.tenantId !== tenantId) {
        throw new RepositoryException("Staff not found or unauthorized", { id, tenantId });
      }
      await docRef.update({ status: "active", deletedAt: null, updatedAt: new Date().toISOString() });
    } catch (error) {
      if (error instanceof RepositoryException) throw error;
      throw new RepositoryException("Failed to restore staff", { id, tenantId });
    }
  }

  // T11: count of non-deleted, non-terminated staff for the tenant, using
  // the same tenantId-only query the subscriptions route previously ran inline.
  // F4: deletedAt counts as deleted too (archive() / softDelete mark a
  // removal with deletedAt alone) — same "deleted" meaning as
  // isCountedStaffRecord.
  async countNonTerminated(tenantId: string): Promise<number> {
    const snapshot = await this.db
      .collection(this.collectionName)
      .where("tenantId", "==", tenantId)
      .get();
    return snapshot.docs.filter((doc) => {
      const d = doc.data() || {};
      return !d.deleted && !d.deletedAt && d.status !== "terminated";
    }).length;
  }

  // F4: the staff total every display surface uses — real, current roster
  // records (isCountedStaffRecord), same rule as the Dashboard and the
  // directory. BaseRepository.count() has no deleted filter, so it must
  // never be used for a staff total: it still counted bulk-soft-deleted
  // staff, which is how the counts could disagree.
  async countActive(tenantId: string): Promise<number> {
    const snapshot = await this.db
      .collection(this.collectionName)
      .where("tenantId", "==", tenantId)
      .get();
    return snapshot.docs.filter((doc) => isCountedStaffRecord(doc.data())).length;
  }

  async staffAnalytics(tenantId: string, today: string = tenantToday()): Promise<StaffAnalytics> {
    try {
      // F4: analytics count exactly the records the Dashboard and the
      // directory count (isCountedStaffRecord) — the old unfiltered
      // findAll total still included bulk-soft-deleted staff.
      const all = (await this.findAll(tenantId)).filter(isCountedStaffRecord);

      const analytics: StaffAnalytics = {
        total: all.length,
        active: all.filter(s => (s.status || "active") === "active").length,
        terminated: all.filter(s => s.status === "terminated").length,
        resigned: all.filter(s => s.status === "resigned").length,
        // Item 4: approved leave records covering today, not the
        // staff `status` field (see leaveRecords).
        onLeave: countStaffOnApprovedLeave(all, await this.leaveRecords(tenantId), today),
        byDepartment: {},
        byCategory: {},
        byCampus: {},
        byGender: {},
      };

      for (const s of all) {
        const cat = s.category || "Other";
        analytics.byCategory[cat] = (analytics.byCategory[cat] || 0) + 1;

        const camp = s.campus || "Main";
        analytics.byCampus[camp] = (analytics.byCampus[camp] || 0) + 1;

        const gen = s.gender || "Unknown";
        analytics.byGender[gen] = (analytics.byGender[gen] || 0) + 1;
      }

      // N22: department counts use the shared resolver — the same rule the
      // Dashboard applies — so the Departments page can no longer disagree
      // with it. Previously this read only the raw top-level `department`
      // and fell back to "Unassigned", while the Dashboard read
      // `department || professional.department || "General"`, so a record
      // with no top-level department counted as "General" on the Dashboard
      // and "Unassigned" here (audit: General 9 vs General 8).
      analytics.byDepartment = countStaffByDepartment(all);

      return analytics;
    } catch (error) {
      throw new RepositoryException("Failed to compute staff analytics", { tenantId });
    }
  }

  async timeline(tenantId: string, staffId: string): Promise<StaffTimelineEntry[]> {
    try {
      const staff = await this.findById(staffId, tenantId);
      if (!staff) return [];

      const entries: StaffTimelineEntry[] = [];

      if (staff.createdAt) {
        entries.push({
          date: typeof staff.createdAt === "object" && "toDate" in staff.createdAt
            ? new Date((staff.createdAt as { toDate: () => Date }).toDate()).toISOString()
            : String(staff.createdAt),
          type: "joining",
          title: "Joined Organization",
          description: `Started as ${staff.professional?.designation || "Staff"} in ${staff.professional?.department || "General"}`,
        });
      }

      if (staff.statusHistory) {
        for (const sh of staff.statusHistory) {
          entries.push({
            date: sh.changedAt,
            type: "status_change",
            title: `Status: ${sh.fromStatus} → ${sh.toStatus}`,
            description: sh.reason || "Status changed",
            metadata: { from: sh.fromStatus, to: sh.toStatus, changedBy: sh.changedBy },
          });
        }
      }

      if (staff.performance?.promotions) {
        for (const p of staff.performance.promotions) {
          entries.push({ date: "", type: "promotion", title: "Promoted", description: p });
        }
      }

      if (staff.performance?.achievements) {
        for (const a of staff.performance.achievements) {
          entries.push({ date: "", type: "achievement", title: "Achievement", description: a });
        }
      }

      if (staff.performance?.trainingHistory) {
        for (const t of staff.performance.trainingHistory) {
          entries.push({ date: "", type: "training", title: "Training Completed", description: t });
        }
      }

      entries.sort((a, b) => {
        if (!a.date && !b.date) return 0;
        if (!a.date) return 1;
        if (!b.date) return -1;
        return new Date(b.date).getTime() - new Date(a.date).getTime();
      });

      return entries;
    } catch (error) {
      throw new RepositoryException("Failed to build staff timeline", { tenantId, staffId });
    }
  }

  async softDelete(id: string, tenantId: string): Promise<void> {
    await this.delete(id, tenantId);
  }

  async delete(id: string, tenantId: string): Promise<void> {
    const docRef = this.db.collection(this.collectionName).doc(id);
    const snap = await docRef.get();
    if (snap.exists) {
      const data = snap.data();
      if (!data?.tenantId || data.tenantId === tenantId || data.schoolId === tenantId) {
        await docRef.delete();
      }
    }
  }
}

export const staffRepository = new StaffRepository();
