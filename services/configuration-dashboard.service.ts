import {
  ConfigurationRepository,
} from "@/repositories/configuration.repository";
import {
  AcademicYearRepository,
} from "@/repositories/academic-year.repository";
import { ClassRepository } from "@/repositories/class.repository";
import { SectionRepository } from "@/repositories/section.repository";
import { StudentRepository } from "@/repositories/student.repository";
import { StaffRepository } from "@/repositories/staff.repository";
import { ParentsRepository } from "@/repositories/parents.repository";
import { RoomRepository } from "@/repositories/room.repository";
import { BuildingRepository } from "@/repositories/building.repository";
import { FacilityRepository } from "@/repositories/facility.repository";
import { LibraryRepository } from "@/repositories/library.repository";
import { TransportRepository } from "@/repositories/transport.repository";
import { HostelRepository } from "@/repositories/hostel.repository";
import { FeeStructureRepository } from "@/repositories/fee-structure.repository";
import { HouseRepository } from "@/repositories/house.repository";
import { ShiftRepository } from "@/repositories/shift.repository";
import { GradingRepository } from "@/repositories/grading.repository";
import { DepartmentRepository } from "@/repositories/department.repository";
import { formatClassLabel } from "@/lib/utils/formatClassLabel";
import { countParentDirectory } from "@/lib/parents/directory";
import { countStaffByDepartment, isCountedStaffRecord } from "@/lib/aggregations/shared-metrics";
import type {
  IConfigurationDashboardService,
  ConfigurationDashboardMetrics,
} from "@/interfaces/IConfigurationDashboardService";
import type { MasterSchoolConfiguration } from "@/types/configuration";

export class ConfigurationDashboardService
  implements IConfigurationDashboardService
{
  constructor(
    private readonly configurationRepo: ConfigurationRepository,
    private readonly academicYearRepo: AcademicYearRepository,
    private readonly classRepo: ClassRepository,
    private readonly sectionRepo: SectionRepository,
    private readonly studentRepo: StudentRepository,
    private readonly staffRepo: StaffRepository,
    private readonly parentRepo: ParentsRepository,
    private readonly roomRepo: RoomRepository,
    private readonly buildingRepo: BuildingRepository,
    private readonly facilityRepo: FacilityRepository,
    private readonly libraryRepo: LibraryRepository,
    private readonly transportRepo: TransportRepository,
    private readonly hostelRepo: HostelRepository,
    private readonly feeStructureRepo: FeeStructureRepository,
    private readonly houseRepo: HouseRepository,
    private readonly shiftRepo: ShiftRepository,
    private readonly gradingRepo: GradingRepository,
    private readonly departmentRepo: DepartmentRepository
  ) {}

  async getDashboardMetrics(
    tenantId: string
  ): Promise<ConfigurationDashboardMetrics> {
    const [config, counts] = await Promise.all([
      this.configurationRepo.getConfiguration(tenantId),
      this.getCounts(tenantId),
    ]);
    const completion = this.calcCompletion(
      tenantId,
      config as MasterSchoolConfiguration | null,
      counts
    );

    const rawSchool = config?.school;
    // T6: the dashboard shows the tenant's own configured identity, or
    // neutral placeholders when nothing is configured — never a real
    // school's name, type or board as a fallback.
    const schoolInfo = {
      name: rawSchool?.name || "Your School",
      type: rawSchool?.type || "",
      boardName: rawSchool?.boardName || "",
      country: rawSchool?.country || "PK",
    };

    return {
      schoolInfo,
      academicYearCount: counts.academicYear,
      configuredClasses: counts.classes,
      configuredSections: counts.sections,
      configuredSubjects: config?.academic?.subjects?.length || 0,
      configuredTeachers: counts.staff,
      configuredStaff: counts.staff,
      configuredStudents: counts.students,
      configuredParents: counts.parents,
      configuredRooms: counts.rooms,
      configuredBuildings: counts.buildings,
      configuredFacilities: counts.facilities,
      // N38: departments as the Departments page lists them — distinct
      // departments among staff records (see getCounts.staffDepartments).
      // Never the hardcoded 8 the page used to show, and never the
      // `departments` collection count: the page renders
      // staffAnalytics.byDepartment, i.e. countStaffByDepartment over
      // the same staff list, so this is the number that must agree.
      configuredDepartments: counts.staffDepartments,
      schoolProfileConfigured: !!config?.school?.name,
      configuredFeeStructures: counts.feeStructure,
      configuredHouses: counts.houses,
      configuredShifts: counts.shifts,
      configuredGrading: counts.grading,
      configuredLibrary: counts.library,
      configuredTransport: counts.transport,
      configuredHostel: counts.hostel,
      libraryStatus: counts.library > 0 ? "Configured" : "Not Configured",
      transportStatus: counts.transport > 0 ? "Configured" : "Not Configured",
      hostelStatus: counts.hostel > 0 ? "Configured" : "Not Configured",
      feeConfiguration: counts.feeStructure > 0 ? "Configured" : "Not Configured",
      configurationCompletion: completion,
      warnings:
        completion.missing.length > 0
          ? `Missing: ${completion.missing.join(", ")}`
          : "All in-scope modules configured (100% complete)",
      missingConfigurations: completion.missing,
      totalCount: completion.total,
      completedCount: completion.completed,
      outOfScopeModules: completion.outOfScopeModules,
    };
  }

  async refreshDashboardStats(_tenantId: string): Promise<void> {
    return;
  }

  private async getCounts(
    tenantId: string
  ): Promise<{
    academicYear: number;
    classes: number;
    sections: number;
    students: number;
    staff: number;
    parents: number;
    rooms: number;
    buildings: number;
    facilities: number;
    library: number;
    transport: number;
    hostel: number;
    feeStructure: number;
    houses: number;
    shifts: number;
    grading: number;
    departments: number;
    // N38: distinct departments among staff records — the number the
    // Departments page lists (staffAnalytics.byDepartment keys). Kept
    // separate from `departments` (the departments collection count),
    // which the page does NOT list.
    staffDepartments: number;
  }> {
    const [
      academicYear,
      classes,
      sections,
      students,
      staffList,
      parentsList,
      rooms,
      buildings,
      facilities,
      library,
      transport,
      hostel,
      feeStructure,
      houses,
      shifts,
      grading,
      departments,
    ] = await Promise.all([
      this.academicYearRepo.findAllByTenant(tenantId),
      this.classRepo.getAll(tenantId),
      this.sectionRepo.findAllActive(tenantId),
      this.studentRepo.countNonDeleted(tenantId),
      this.staffRepo.findAll(tenantId),
      this.parentRepo.findAll(tenantId),
      this.roomRepo.getAll(tenantId),
      this.buildingRepo.getAll(tenantId),
      this.facilityRepo.getAll(tenantId),
      this.libraryRepo.getAll(tenantId),
      this.transportRepo.getAll(tenantId),
      this.hostelRepo.getAll(tenantId),
      this.feeStructureRepo.getFeeStructures(tenantId),
      this.houseRepo.getAll(tenantId),
      this.shiftRepo.getAll(tenantId),
      this.gradingRepo.getAll(tenantId),
      this.departmentRepo.getAll(tenantId),
    ]);

    // F4-residual: findAll() is unfiltered, so the raw list length still
    // counted bulk-soft-deleted (`deleted: true`) and archived
    // (`deletedAt` only) staff. Filter with the one shared rule
    // (isCountedStaffRecord) and derive staffDepartments from the same
    // filtered list, so it keeps agreeing with staffAnalytics.byDepartment
    // (N38) and the Departments page. Students come from
    // countNonDeleted above (the Dashboard's `!deleted` rule), never the
    // unfiltered BaseRepository.count().
    const studentList: any[] = typeof (this.studentRepo as any).findAll === "function"
      ? await (this.studentRepo as any).findAll(tenantId).catch(() => [])
      : [];
    const countedStaff = Array.isArray(staffList) ? staffList.filter(isCountedStaffRecord) : [];

    return {
      academicYear: academicYear.length,
      // The current operational model stores class/section pairs in the
      // canonical `sections` collection. A class is therefore a distinct
      // classGrade, while a section is a document in that collection.
      classes: Array.isArray(classes)
        ? new Set(classes.map((record) => formatClassLabel(record.classGrade).toLowerCase())).size
        : 0,
      sections: Array.isArray(sections) ? sections.length : 0,
      students,
      staff: countedStaff.length,
      // Canonical directory definition (shared builder with
      // /api/v1/admin/parents): portal parents + deduped guardians of
      // unlinked students. Distinct-guardian-key counting double-counted
      // the portal-linked student's guardian and sibling name matches
      // (dashboard 49 vs directory 48, PR #126 residual).
      parents: countParentDirectory(
        Array.isArray(parentsList) ? parentsList : [],
        studentList
      ),
      rooms: Array.isArray(rooms) ? rooms.length : 0,
      buildings: Array.isArray(buildings) ? buildings.length : 0,
      facilities: Array.isArray(facilities) ? facilities.length : 0,
      library: Array.isArray(library) ? library.length : 0,
      transport: Array.isArray(transport) ? transport.length : 0,
      hostel: Array.isArray(hostel) ? hostel.length : 0,
      feeStructure: Array.isArray(feeStructure) ? feeStructure.length : 0,
      houses: Array.isArray(houses) ? houses.length : 0,
      shifts: Array.isArray(shifts) ? shifts.length : 0,
      grading: Array.isArray(grading) ? grading.length : 0,
      departments: Array.isArray(departments) ? departments.length : 0,
      // N38: the Departments page lists staffAnalytics.byDepartment,
      // which is countStaffByDepartment over the F4-filtered staff list
      // — so the Config dashboard reads the same count from the same
      // (filtered) list. (A school with 8 provisioned departments but
      // staff in only 1 reports 1 here, matching the page; the collection
      // count above is a different question and stays out of the dashboard
      // figure.) Deleted/archived staff in a department of their own must
      // not add a department here either.
      staffDepartments: Object.keys(countStaffByDepartment(countedStaff)).length,
    };
  }

  private calcCompletion(
    tenantId: string,
    config: MasterSchoolConfiguration | null,
    counts: {
      academicYear: number;
      classes: number;
      sections: number;
      students: number;
      staff: number;
      parents: number;
      rooms: number;
      buildings: number;
      facilities: number;
      library: number;
      transport: number;
      hostel: number;
      feeStructure: number;
      houses: number;
      shifts: number;
      grading: number;
      departments: number;
      staffDepartments: number;
    }
  ): {
    percentage: number;
    total: number;
    completed: number;
    missing: string[];
    outOfScopeModules: { module: string; reason: string }[];
  } {
    const OUT_OF_SCOPE_MODULES: Record<string, string> = {
      parents: "Parent portal self-service is an Enterprise add-on (Out of scope for Free Plan)",
      library: "Barcode library catalog & book circulation is an Enterprise add-on (Out of scope for Free Plan)",
      transport: "Bus fleet route GPS tracking is an Enterprise add-on (Out of scope for Free Plan)",
      hostel: "Residential boarding management is an Enterprise add-on (Out of scope for Free Plan)",
    };

    const checks = [
      {
        key: "schoolProfile",
        label: "School Profile",
        condition: !!config?.school?.name,
        outOfScope: false,
      },
      {
        key: "academicYear",
        label: "Academic Year",
        condition: (counts.academicYear || 0) > 0,
        outOfScope: false,
      },
      {
        key: "classes",
        label: "Classes",
        condition: (counts.classes || 0) > 0,
        outOfScope: false,
      },
      {
        key: "sections",
        label: "Sections",
        condition: (counts.sections || 0) > 0,
        outOfScope: false,
      },
      {
        key: "subjects",
        label: "Subjects",
        condition: (config?.academic?.subjects?.length || 0) > 0,
        outOfScope: false,
      },
      {
        key: "teachers",
        label: "Teachers",
        condition: (counts.staff || 0) > 0,
        outOfScope: false,
      },
      {
        key: "staff",
        label: "Staff",
        condition: (counts.staff || 0) > 0,
        outOfScope: false,
      },
      {
        key: "students",
        label: "Students",
        condition: (counts.students || 0) > 0,
        outOfScope: false,
      },
      {
        key: "departments",
        label: "Departments",
        condition: (counts.departments || 0) > 0,
        outOfScope: false,
      },
      {
        key: "rooms",
        label: "Rooms",
        condition: (counts.rooms || 0) > 0,
        outOfScope: false,
      },
      {
        key: "buildings",
        label: "Buildings",
        condition: (counts.buildings || 0) > 0,
        outOfScope: false,
      },
      {
        key: "facilities",
        label: "Facilities",
        condition: (counts.facilities || 0) > 0,
        outOfScope: false,
      },
      {
        key: "feeStructure",
        label: "Fee Structure",
        condition: (counts.feeStructure || 0) > 0,
        outOfScope: false,
      },
      {
        key: "houses",
        label: "Houses",
        condition: (counts.houses || 0) > 0,
        outOfScope: false,
      },
      {
        key: "shifts",
        label: "Shifts",
        condition: (counts.shifts || 0) > 0,
        outOfScope: false,
      },
      {
        key: "grading",
        label: "Grading",
        condition: (counts.grading || 0) > 0,
        outOfScope: false,
      },
      // Explicitly Out of Scope for Free Plan:
      {
        key: "parents",
        label: "Parents",
        condition: (counts.parents || 0) > 0,
        outOfScope: true,
      },
      {
        key: "library",
        label: "Library",
        condition: (counts.library || 0) > 0,
        outOfScope: true,
      },
      {
        key: "transport",
        label: "Transport",
        condition: (counts.transport || 0) > 0,
        outOfScope: true,
      },
      {
        key: "hostel",
        label: "Hostel",
        condition: (counts.hostel || 0) > 0,
        outOfScope: true,
      },
    ];

    const inScopeChecks = checks.filter((c) => !c.outOfScope);
    const total = inScopeChecks.length;
    const completed = inScopeChecks.filter((c) => c.condition).length;
    const missing = inScopeChecks.filter((c) => !c.condition).map((c) => c.label);
    const percentage = total > 0 ? Math.round((completed / total) * 100) : 100;

    const outOfScopeModules = Object.entries(OUT_OF_SCOPE_MODULES).map(([mod, reason]) => ({
      module: mod.charAt(0).toUpperCase() + mod.slice(1),
      reason,
    }));

    return { percentage, total, completed, missing, outOfScopeModules };
  }
}

export const configurationDashboardService = new ConfigurationDashboardService(
  new ConfigurationRepository(),
  new AcademicYearRepository(),
  new ClassRepository(),
  new SectionRepository(),
  new StudentRepository(),
  new StaffRepository(),
  new ParentsRepository(),
  new RoomRepository(),
  new BuildingRepository(),
  new FacilityRepository(),
  new LibraryRepository(),
  new TransportRepository(),
  new HostelRepository(),
  new FeeStructureRepository(),
  new HouseRepository(),
  new ShiftRepository(),
  new GradingRepository(),
  new DepartmentRepository()
);
