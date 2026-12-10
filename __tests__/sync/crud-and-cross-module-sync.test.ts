import React from "react";
import { renderToString } from "react-dom/server";
import { StudentService } from "@/services/StudentService";
import { StaffService } from "@/services/StaffService";
import { ConfigurationService } from "@/services/configuration.service";
import EditStudentModal from "@/components/students/EditStudentModal";
import EditStaffModal from "@/components/staff/EditStaffModal";
import { PageHeader } from "@/app/(protected)/admin/school-setup/components/PageHeader";

// Mock QueryClient / TanStack Query
jest.mock("@tanstack/react-query", () => {
  const actual = jest.requireActual("@tanstack/react-query");
  return {
    ...actual,
    useQueryClient: () => ({
      invalidateQueries: jest.fn(),
      cancelQueries: jest.fn(),
      getQueryData: jest.fn(),
      setQueryData: jest.fn(),
    }),
  };
});

// Mock hooks
jest.mock("@/hooks/useClasses", () => ({
  useClasses: () => ({
    data: [
      { id: "cls-1", classGrade: "Grade 5", sectionName: "A" },
      { id: "cls-2", classGrade: "Grade 6", sectionName: "B" },
    ],
    isLoading: false,
  }),
}));

// T8: the edit modals now read sections via useSections(), which also reads
// the published config through useSettings(). Mock it like useClasses so
// the render smoke tests below do not need a live QueryClient.
jest.mock("@/hooks/useSettings", () => ({
  useSettings: () => ({
    data: undefined,
    isLoading: false,
  }),
}));

jest.mock("@/components/ToastProvider", () => ({
  useToast: () => ({
    showToast: jest.fn(),
  }),
}));

jest.mock("@/hooks/useStudents", () => ({
  useUpdateStudent: () => ({
    mutateAsync: jest.fn(),
    isPending: false,
  }),
}));

jest.mock("@/hooks/useStaff", () => ({
  useUpdateStaff: () => ({
    mutateAsync: jest.fn(),
    isPending: false,
  }),
}));

describe("Phase 10 — Full Edit Capabilities & Cross-Module Relational Data Synchronization", () => {
  const tenantId = "tenant-phase10-sync";
  const userId = "admin-user-p10";

  // In-memory collections store for integration testing
  const mockDbStore: Record<string, any[]> = {
    students: [],
    staff: [],
    sections: [],
    fees: [],
    attendance: [],
    marks: [],
    invoices: [],
    users: [],
    tenants: [],
    fee_structures: [],
    exam_terms: [],
    configurations: [],
  };

  const createMockDb = () => {
    return {
      collection: (colName: string) => ({
        doc: (id: string) => ({
          get: jest.fn().mockImplementation(async () => {
            const found = (mockDbStore[colName] || []).find((d: any) => d.id === id);
            return {
              exists: Boolean(found),
              id,
              data: () => found,
            };
          }),
          set: jest.fn().mockImplementation(async (data: any, options?: any) => {
            const list = mockDbStore[colName] || [];
            const idx = list.findIndex((d: any) => d.id === id);
            if (idx >= 0) {
              list[idx] = options?.merge ? { ...list[idx], ...data, id } : { ...data, id };
            } else {
              list.push({ ...data, id });
            }
            mockDbStore[colName] = list;
          }),
          update: jest.fn().mockImplementation(async (data: any) => {
            const list = mockDbStore[colName] || [];
            const idx = list.findIndex((d: any) => d.id === id);
            if (idx >= 0) {
              list[idx] = { ...list[idx], ...data };
            }
          }),
          delete: jest.fn().mockImplementation(async () => {
            mockDbStore[colName] = (mockDbStore[colName] || []).filter((d: any) => d.id !== id);
          }),
        }),
        add: jest.fn().mockImplementation(async (data: any) => {
          const id = `doc_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
          const doc = { ...data, id };
          if (!mockDbStore[colName]) mockDbStore[colName] = [];
          mockDbStore[colName].push(doc);
          return { id };
        }),
        where: jest.fn().mockImplementation(function (field: string, op: string, val: any) {
          let filtered = (mockDbStore[colName] || []).filter((d: any) => {
            if (op === "==") return d[field] === val;
            return true;
          });
          const chain = {
            where: jest.fn().mockImplementation((f2: string, op2: string, v2: any) => {
              filtered = filtered.filter((d: any) => {
                if (op2 === "==") return d[f2] === v2;
                return true;
              });
              return chain;
            }),
            limit: jest.fn().mockImplementation(() => chain),
            get: jest.fn().mockImplementation(async () => ({
              empty: filtered.length === 0,
              size: filtered.length,
              docs: filtered.map((item: any) => ({
                id: item.id,
                data: () => item,
                ref: {
                  id: item.id,
                  update: jest.fn().mockImplementation(async (patch: any) => {
                    Object.assign(item, patch);
                  }),
                },
              })),
            })),
          };
          return chain;
        }),
        get: jest.fn().mockImplementation(async () => {
          const list = mockDbStore[colName] || [];
          return {
            empty: list.length === 0,
            size: list.length,
            docs: list.map((item: any) => ({
              id: item.id,
              data: () => item,
              ref: {
                id: item.id,
                update: jest.fn().mockImplementation(async (patch: any) => {
                  Object.assign(item, patch);
                }),
              },
            })),
          };
        }),
      }),
    };
  };

  beforeEach(() => {
    Object.keys(mockDbStore).forEach((key) => {
      mockDbStore[key] = [];
    });
  });

  describe("1. Student Edit & Relational Sync", () => {
    it("provisions an initial fee record and verifies section roster on student creation", async () => {
      const mockDb = createMockDb();
      const mockRepo: any = {
        db: mockDb,
        findByRollNumber: jest.fn().mockResolvedValue(null),
        save: jest.fn().mockImplementation(async (doc: any) => {
          const id = `stu_${Date.now()}`;
          const saved = { ...doc, id };
          mockDbStore.students.push(saved);
          return saved;
        }),
      };

      // T11: the fee provision + section ensure now go through
      // repositories, so the test supplies repository mocks backed by
      // the same mockDbStore (same assertions as before — only the
      // seam changed).
      const mockFeesRepo: any = {
        create: jest.fn().mockImplementation(async (fee: any) => {
          const id = `fee_${Date.now()}`;
          mockDbStore.fees.push({ ...fee, id });
          return id;
        }),
      };
      const mockSectionRepo: any = {
        ensureSection: jest.fn().mockImplementation(async (tId: string, classGrade: string, sectionName: string, by: string) => {
          const existing = mockDbStore.sections.find(
            (s: any) => s.tenantId === tId && s.classGrade === classGrade && s.sectionName === sectionName
          );
          if (existing) return existing.id;
          const id = `sec_${Date.now()}`;
          mockDbStore.sections.push({
            id, classGrade, sectionName, tenantId: tId, deleted: false,
            createdAt: new Date().toISOString(), createdBy: by,
          });
          return id;
        }),
      };

      const studentService = new StudentService(mockRepo, undefined, {
        fees: mockFeesRepo,
        sections: mockSectionRepo,
      });

      const created = await studentService.create(
        {
          fullName: "John Alexander",
          rollNumber: "101",
          classGrade: "Grade 5",
          section: "A",
          guardianName: "Alexander Senior",
          // Guardian email is required on create (feature #2, 8 Dec 2026).
          guardianEmail: "guardian@school.edu.pk",
          monthlyFee: 6500,
        },
        tenantId,
        userId
      );

      expect(created).toBeDefined();
      expect(mockDbStore.students.length).toBe(1);

      // Verify Initial Fee Provisioning
      const fees = mockDbStore.fees;
      expect(fees.length).toBe(1);
      expect(fees[0].studentName).toBe("John Alexander");
      expect(fees[0].amount).toBe(6500);
      expect(fees[0].amountPaid).toBe(0);
      expect(fees[0].status).toBe("Pending");
      expect(["Class 5", "Grade 5"]).toContain(fees[0].classGrade);

      // Verify Section Roster Existence
      const sections = mockDbStore.sections;
      expect(sections.length).toBe(1);
      expect(["Class 5", "Grade 5"]).toContain(sections[0].classGrade);
      expect(sections[0].sectionName).toBe("A");
    });

    it("updates student profile and atomically propagates changes to fees, attendance, and marks", async () => {
      const mockDb = createMockDb();
      const studentId = "stu-sync-01";

      // Seed student
      const initialStudent = {
        id: studentId,
        tenantId,
        fullName: "Original Student",
        rollNumber: "10",
        classGrade: "Grade 4",
        section: "A",
        guardianName: "Original Guardian",
        // Stored record already carries a guardian email, so the update
        // path does not demand a new one (feature #2).
        guardianEmail: "guardian@school.edu.pk",
        status: "active",
      };
      mockDbStore.students.push(initialStudent);

      // Seed dependent module records
      mockDbStore.fees.push({
        id: "fee-1",
        tenantId,
        studentId,
        studentName: "Original Student",
        classGrade: "Grade 4",
        rollNumber: 10,
        amount: 5000,
        amountPaid: 0,
        status: "Pending",
      });

      mockDbStore.attendance.push({
        id: "att-1",
        tenantId,
        studentId,
        studentName: "Original Student",
        classGrade: "Grade 4",
        section: "A",
        rollNumber: "10",
        date: "2026-11-01",
        status: "Present",
      });

      mockDbStore.marks.push({
        id: "mark-1",
        tenantId,
        studentId,
        studentName: "Original Student",
        classGrade: "Grade 4",
        section: "A",
        rollNumber: "10",
        subject: "Mathematics",
        marksObtained: 85,
        totalMarks: 100,
      });

      const mockRepo: any = {
        db: mockDb,
        findById: jest.fn().mockImplementation(async (id: string) => {
          return mockDbStore.students.find((s) => s.id === id) || null;
        }),
        update: jest.fn().mockImplementation(async (id: string, updates: any) => {
          const idx = mockDbStore.students.findIndex((s) => s.id === id);
          if (idx >= 0) {
            mockDbStore.students[idx] = { ...mockDbStore.students[idx], ...updates };
          }
        }),
      };

      // T11: the update cascade now goes through per-collection
      // updateByStudent repository methods, so the test supplies
      // repository mocks that apply the patch to the same mockDbStore
      // (same assertions as before — only the seam changed).
      const makeCascadeRepo = (collection: string) => ({
        // `create` is part of the fees deps Pick; unused by the cascade
        // mocks for the other collections but harmless there.
        create: jest.fn(),
        updateByStudent: jest.fn().mockImplementation(async (tId: string, sId: string, patch: any) => {
          let updated = 0;
          for (const doc of mockDbStore[collection] || []) {
            if (doc.tenantId === tId && doc.studentId === sId) {
              Object.assign(doc, patch);
              updated += 1;
            }
          }
          return updated;
        }),
      });

      const studentService = new StudentService(mockRepo, undefined, {
        fees: makeCascadeRepo("fees"),
        attendance: makeCascadeRepo("attendance"),
        marks: makeCascadeRepo("marks"),
        invoices: makeCascadeRepo("invoices"),
      });

      // Execute Student Edit
      const updated = await studentService.update(
        tenantId,
        studentId,
        {
          fullName: "Updated Student Ahmed",
          rollNumber: "99",
          classGrade: "Grade 5",
          section: "B",
          guardianName: "Updated Guardian",
        },
        userId
      );

      expect(updated).toBeDefined();

      // Verify Student Persistence
      const persistedStudent = mockDbStore.students.find((s) => s.id === studentId);
      expect(persistedStudent?.fullName).toBe("Updated Student Ahmed");
      expect(persistedStudent?.rollNumber).toBe("99");
      expect(persistedStudent?.classGrade).toBe("Grade 5");
      expect(persistedStudent?.section).toBe("B");

      // Verify Cascading Relational Sync in Fees
      const feeDoc = mockDbStore.fees[0];
      expect(feeDoc.studentName).toBe("Updated Student Ahmed");
      expect(feeDoc.classGrade).toBe("Grade 5");
      expect(feeDoc.rollNumber).toBe(99);

      // Verify Cascading Relational Sync in Attendance
      const attDoc = mockDbStore.attendance[0];
      expect(attDoc.studentName).toBe("Updated Student Ahmed");
      expect(attDoc.classGrade).toBe("Grade 5");
      expect(attDoc.section).toBe("B");
      expect(attDoc.rollNumber).toBe("99");

      // Verify Cascading Relational Sync in Marks / Exam Results
      const markDoc = mockDbStore.marks[0];
      expect(markDoc.studentName).toBe("Updated Student Ahmed");
      expect(markDoc.classGrade).toBe("Grade 5");
      expect(markDoc.section).toBe("B");
      expect(markDoc.rollNumber).toBe("99");
    });
  });

  describe("2. Teacher Edit & Allocation Sync", () => {
    it("updates teacher profile and propagates class teacher name to assigned classes and linked user", async () => {
      const mockDb = createMockDb();
      const teacherId = "stf-teacher-01";
      const teacherEmail = "teacher.sarah@school.edu";

      // Seed teacher
      mockDbStore.staff.push({
        id: teacherId,
        tenantId,
        personal: { fullName: "Sarah Jenkins" },
        contact: { email: teacherEmail, mobile: "+92 300 1111111" },
        professional: { designation: "Teacher", department: "Science", personnelNo: "STF-001" },
        academic: { classesAssigned: ["Grade 5"], sectionAssignment: "A" },
        payroll: { basicSalary: 45000 },
        status: "active",
      });

      // Seed linked section in sections collection
      mockDbStore.sections.push({
        id: "sec-grade5-a",
        tenantId,
        classGrade: "Grade 5",
        sectionName: "A",
        classTeacherId: teacherId,
        classTeacherName: "Sarah Jenkins",
        incharge: "Sarah Jenkins",
      });

      // Seed linked user in users collection
      mockDbStore.users.push({
        id: "usr-sarah-01",
        tenantId,
        staffId: teacherId,
        email: teacherEmail,
        displayName: "Sarah Jenkins",
        role: "teacher",
      });

      const mockRepo: any = {
        findById: jest.fn().mockImplementation(async (id: string) => {
          return mockDbStore.staff.find((s) => s.id === id) || null;
        }),
        update: jest.fn().mockImplementation(async (id: string, updates: any) => {
          const idx = mockDbStore.staff.findIndex((s) => s.id === id);
          if (idx >= 0) {
            mockDbStore.staff[idx] = { ...mockDbStore.staff[idx], ...updates };
          }
        }),
      };

      // T11: the teacher cascade now goes through repositories, so the
      // test supplies repository mocks backed by the same mockDbStore
      // (same assertions as before — only the seam changed).
      const mockSectionRepo: any = {
        listRawByTenant: jest.fn().mockImplementation(async (tId: string) =>
          mockDbStore.sections.filter((s: any) => s.tenantId === tId)
        ),
        update: jest.fn().mockImplementation(async (id: string, patch: any) => {
          const idx = mockDbStore.sections.findIndex((s: any) => s.id === id);
          if (idx >= 0) mockDbStore.sections[idx] = { ...mockDbStore.sections[idx], ...patch };
        }),
      };
      const mockUserRepo: any = {
        listRawByTenant: jest.fn().mockImplementation(async (tId: string) =>
          mockDbStore.users.filter((u: any) => u.tenantId === tId)
        ),
        update: jest.fn().mockImplementation(async (id: string, patch: any) => {
          const idx = mockDbStore.users.findIndex((u: any) => u.id === id);
          if (idx >= 0) mockDbStore.users[idx] = { ...mockDbStore.users[idx], ...patch };
        }),
      };

      const staffService = new StaffService(mockRepo, {
        sections: mockSectionRepo,
        users: mockUserRepo,
      });

      // Execute Teacher Update (Promotion & Name change)
      await staffService.update(
        tenantId,
        teacherId,
        {
          fullName: "Dr. Sarah Jenkins Ph.D",
          designation: "Senior Science Head",
          classesAssigned: ["Grade 5", "Grade 6"],
          sectionAssignment: "A",
          basicSalary: 65000,
        },
        userId
      );

      // Verify Staff document
      const updatedStaff = mockDbStore.staff.find((s) => s.id === teacherId);
      expect(updatedStaff.personal.fullName).toBe("Dr. Sarah Jenkins Ph.D");

      // Verify Section & Class Allocation Sync
      const sectionDoc = mockDbStore.sections.find((sec) => sec.id === "sec-grade5-a");
      expect(sectionDoc.classTeacherName).toBe("Dr. Sarah Jenkins Ph.D");
      expect(sectionDoc.incharge).toBe("Dr. Sarah Jenkins Ph.D");

      // Verify User Account Sync
      const userDoc = mockDbStore.users.find((u) => u.staffId === teacherId);
      expect(userDoc.displayName).toBe("Dr. Sarah Jenkins Ph.D");
    });
  });

  describe("3. School Configuration Edit & Module Seeding/Sync", () => {
    it("updates tenant profile and seeds canonical fee structures and exam terms", async () => {
      const mockDb = createMockDb();

      // Seed tenant
      mockDbStore.tenants.push({
        id: tenantId,
        name: "Old Academy",
        currency: "USD",
      });

      const mockConfigRepo: any = {
        db: mockDb,
        getConfiguration: jest.fn().mockResolvedValue({
          id: "current",
          tenantId,
          version: { number: 1 },
          features: {},
          academic: { classes: [], sectionNames: ["A"] },
          school: { name: "Old Academy", type: "Private", country: "PK" },
          metadata: { academicYearId: "ay-2026" },
        }),
        publishConfiguration: jest.fn().mockImplementation(async (_tId: string, cfg: any) => {
          mockDbStore.configurations.push(cfg);
        }),
      };

      const mockHealthService: any = {
        checkHealth: jest.fn().mockResolvedValue({
          diagnostics: { tenantValid: true },
        }),
      };

      const mockProvisioningService: any = {
        provisionFromConfiguration: jest.fn().mockResolvedValue({
          academicYearId: "ay-2026-2027",
          sectionsCreated: 4,
          departmentsCreated: 2,
        }),
      };

      const mockCache: any = {
        invalidateConfiguration: jest.fn(),
        setConfiguration: jest.fn(),
      };

      // T11: the cross-module sync now goes through repositories, so the
      // test supplies repository mocks backed by the same mockDbStore
      // (same assertions as before — only the seam changed).
      const mockTenantRepo: any = {
        updateProfile: jest.fn().mockImplementation(async (tId: string, data: any) => {
          const idx = mockDbStore.tenants.findIndex((t: any) => t.id === tId);
          if (idx >= 0) mockDbStore.tenants[idx] = { ...mockDbStore.tenants[idx], ...data };
        }),
      };
      const mockFeeStructureRepo: any = {
        ensureFeeHead: jest.fn().mockImplementation(async (tId: string, name: string, currency: string) => {
          if (!mockDbStore.fee_structures.some((f: any) => f.tenantId === tId && f.name === name)) {
            mockDbStore.fee_structures.push({
              name, amount: 5000, currency, frequency: "monthly", tenantId: tId,
              createdAt: new Date().toISOString(),
            });
          }
        }),
      };
      const mockExamTermRepo: any = {
        ensureExamTerm: jest.fn().mockImplementation(async (tId: string, name: string, academicYearId: string) => {
          if (!mockDbStore.exam_terms.some((e: any) => e.tenantId === tId && e.name === name)) {
            mockDbStore.exam_terms.push({
              name, academicYearId, tenantId: tId, createdAt: new Date().toISOString(),
            });
          }
        }),
      };

      const configService = new ConfigurationService(
        mockConfigRepo,
        mockCache,
        mockHealthService,
        mockProvisioningService,
        undefined as any,
        {
          tenants: mockTenantRepo,
          feeStructures: mockFeeStructureRepo,
          examTerms: mockExamTermRepo,
        }
      );

      // Execute Save & Publish School Configuration
      await configService.saveAndPublishConfiguration(
        {
          schoolProfile: {
            name: "EduPilot Horizon International",
            type: "Private",
            curriculumId: "oxford",
            boardName: "Federal Board",
            country: "PK",
            sections: ["A", "B"],
          },
          academicStructure: {
            levels: ["primary", "secondary"],
            grades: [
              { name: "Grade 1", levelId: "primary", schemeOfStudy: { subjects: [{ name: "English" }] } },
              { name: "Grade 2", levelId: "primary", schemeOfStudy: { subjects: [{ name: "Math" }] } },
            ],
            allSubjects: [{ name: "English" }, { name: "Math" }],
          },
          currency: "PKR",
          feeCategories: ["Tuition Fee", "Admission Fee", "Computer Lab Fee"],
          examTerms: ["Mid-Term 2026", "Final Term 2027"],
        } as any,
        tenantId,
        userId,
        "admin"
      );

      // Verify Tenant Profile Synchronization
      const updatedTenant = mockDbStore.tenants.find((t) => t.id === tenantId);
      expect(updatedTenant.name).toBe("EduPilot Horizon International");
      expect(updatedTenant.currency).toBe("PKR");
      expect(updatedTenant.academicYear).toBe("ay-2026-2027");

      // Verify Canonical Fee Structures Seeding
      const feeStructures = mockDbStore.fee_structures;
      expect(feeStructures.length).toBeGreaterThanOrEqual(3);
      expect(feeStructures.some((f) => f.name === "Tuition Fee")).toBe(true);
      expect(feeStructures.some((f) => f.name === "Admission Fee")).toBe(true);

      // Verify Canonical Exam Terms Seeding
      const examTerms = mockDbStore.exam_terms;
      expect(examTerms.length).toBeGreaterThanOrEqual(2);
      expect(examTerms.some((e) => e.name === "Mid-Term 2026")).toBe(true);
      expect(examTerms.some((e) => e.name === "Final Term 2027")).toBe(true);
    });
  });

  describe("4. UI Edit Controls Verification", () => {
    it("renders Edit Student modal with pre-populated input controls", () => {
      const mockStudent = {
        id: "stu-ui-01",
        fullName: "Emma Watson",
        rollNumber: "42",
        classGrade: "Grade 5",
        section: "A",
        guardianName: "Chris Watson",
        guardianPhone: "+92 300 9999999",
        monthlyFee: 7500,
      };

      const html = renderToString(
        React.createElement(EditStudentModal, {
          isOpen: true,
          onClose: jest.fn(),
          student: mockStudent,
        })
      );

      expect(html).toContain("Edit Student Profile");
      expect(html).toContain("Save &amp; Sync Student");
      expect(html).toContain("Emma Watson");
      expect(html).toContain("42");
      expect(html).toContain("7500");
    });

    it("renders Edit Staff modal with pre-populated fields and role selectors", () => {
      const mockStaff = {
        id: "stf-ui-01",
        fullName: "Robert Vance",
        email: "robert@school.edu",
        designation: "Senior Teacher",
        department: "Mathematics",
        basicSalary: 60000,
      };

      const html = renderToString(
        React.createElement(EditStaffModal, {
          isOpen: true,
          onClose: jest.fn(),
          staff: mockStaff,
        })
      );

      expect(html).toContain("Edit Staff Member");
      expect(html).toContain("Save &amp; Sync Staff");
      expect(html).toContain("Robert Vance");
      expect(html).toContain("Senior Teacher");
    });

    it("renders Edit Configuration control in PageHeader when school is configured", () => {
      const html = renderToString(
        React.createElement(PageHeader, {
          isConfigured: true,
          onEdit: jest.fn(),
        })
      );

      expect(html).toContain("Edit Configuration");
      expect(html).toContain("School Configuration");
    });
  });
});
