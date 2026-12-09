// services/report-builder.service.ts
// Custom report builder (Top 10 #10): saved definitions produce tabular
// reports (rows + columns) rendered as CSV for download or scheduled email.
// Column sets are fixed per report type — a definition can only request
// columns the type actually has, so a stale or hand-edited definition can
// never produce a column of `undefined`.
//
// Data comes from the existing repositories through the same single-field
// queries the rest of the app uses; all further filtering (class, term,
// month, date window) happens in memory here.

import { StudentRepository } from "@/repositories/student.repository";
import { AttendanceRepository } from "@/repositories/attendance.repository";
import { FeesRepository } from "@/repositories/fees.repository";
import { MarksRepository } from "@/repositories/marks.repository";
import type {
  ReportDefinitionDocument,
  ReportDefinitionType,
  ReportFilters,
} from "@/documents/ReportDefinitionDocument";
import { REPORT_DEFINITION_TYPES } from "@/documents/ReportDefinitionDocument";
import { EarlyWarningService, feeOutstanding } from "@/services/early-warning.service";

export interface ReportColumn {
  key: string;
  label: string;
}

export const REPORT_COLUMNS: Record<ReportDefinitionType, ReportColumn[]> = {
  students: [
    { key: "name", label: "Student" },
    { key: "classGrade", label: "Class" },
    { key: "section", label: "Section" },
    { key: "rollNumber", label: "Roll No" },
    { key: "fatherName", label: "Father Name" },
    { key: "status", label: "Status" },
  ],
  attendance: [
    { key: "studentName", label: "Student" },
    { key: "classGrade", label: "Class" },
    { key: "date", label: "Date" },
    { key: "status", label: "Status" },
  ],
  fees: [
    { key: "studentName", label: "Student" },
    { key: "feeMonth", label: "Fee Month" },
    { key: "totalAmount", label: "Total (Rs)" },
    { key: "paidAmount", label: "Paid (Rs)" },
    { key: "outstanding", label: "Outstanding (Rs)" },
    { key: "dueDate", label: "Due Date" },
    { key: "status", label: "Status" },
  ],
  marks: [
    { key: "studentName", label: "Student" },
    { key: "classGrade", label: "Class" },
    { key: "subject", label: "Subject" },
    { key: "term", label: "Term" },
    { key: "totalMarks", label: "Total Marks" },
    { key: "marksObtained", label: "Obtained" },
    { key: "percentage", label: "Percentage" },
    { key: "grade", label: "Grade" },
  ],
  "early-warning": [
    { key: "studentName", label: "Student" },
    { key: "classGrade", label: "Class" },
    { key: "reasons", label: "Reasons" },
    { key: "attendanceRate", label: "Attendance %" },
    { key: "markedDays", label: "Marked Days" },
    { key: "overdueFees", label: "Overdue Fees" },
    { key: "overdueAmount", label: "Overdue Amount (Rs)" },
    { key: "marksDrop", label: "Marks Drop (pts)" },
  ],
};

export interface BuiltReport {
  columns: ReportColumn[];
  rows: Record<string, unknown>[];
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Validate a definition payload (create or update). Returns error strings; empty = valid. */
export function validateDefinition(input: any): string[] {
  const errors: string[] = [];
  if (!input || typeof input !== "object") return ["Definition is required"];
  if (!input.name || !String(input.name).trim()) errors.push("Name is required");
  if (!REPORT_DEFINITION_TYPES.includes(input.type)) {
    errors.push(`Type must be one of: ${REPORT_DEFINITION_TYPES.join(", ")}`);
  } else if (Array.isArray(input.columns)) {
    const allowed = new Set(REPORT_COLUMNS[input.type as ReportDefinitionType].map((c) => c.key));
    for (const col of input.columns) {
      if (!allowed.has(col)) errors.push(`Unknown column "${col}" for type "${input.type}"`);
    }
  }
  const schedule = input.schedule;
  if (schedule !== undefined && schedule !== null) {
    const freq = schedule.frequency;
    if (freq !== undefined && !["daily", "weekly", "monthly", "none"].includes(freq)) {
      errors.push(`Schedule frequency must be daily, weekly, monthly or none`);
    }
    if (freq === "weekly" && schedule.dayOfWeek !== undefined) {
      const d = Number(schedule.dayOfWeek);
      if (!Number.isInteger(d) || d < 0 || d > 6) errors.push("dayOfWeek must be 0 (Sunday) – 6 (Saturday)");
    }
    if (freq === "monthly" && schedule.dayOfMonth !== undefined) {
      const d = Number(schedule.dayOfMonth);
      if (!Number.isInteger(d) || d < 1 || d > 28) errors.push("dayOfMonth must be 1 – 28");
    }
    if (Array.isArray(schedule.recipients)) {
      for (const r of schedule.recipients) {
        if (!EMAIL_RE.test(String(r || "").trim())) errors.push(`Invalid recipient email: ${r}`);
      }
    }
    if (schedule.enabled && freq !== "none" && (!Array.isArray(schedule.recipients) || schedule.recipients.length === 0)) {
      errors.push("An enabled schedule needs at least one recipient email");
    }
  }
  return errors;
}

export function resolveColumns(definition: ReportDefinitionDocument): ReportColumn[] {
  const allowed = REPORT_COLUMNS[definition.type];
  if (!Array.isArray(definition.columns) || definition.columns.length === 0) return allowed;
  const byKey = new Map(allowed.map((c) => [c.key, c]));
  return definition.columns.filter((k) => byKey.has(k)).map((k) => byKey.get(k)!);
}

function csvEscape(value: unknown): string {
  if (value === null || value === undefined) return "";
  const s = String(value);
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function toCSV(columns: ReportColumn[], rows: Record<string, unknown>[]): string {
  const header = columns.map((c) => csvEscape(c.label)).join(",");
  const lines = rows.map((row) => columns.map((c) => csvEscape(row[c.key])).join(","));
  return [header, ...lines].join("\n");
}

export function reportFileName(definition: ReportDefinitionDocument, dateStr: string): string {
  const slug = String(definition.name || definition.type)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60) || "report";
  return `${slug}-${dateStr}.csv`;
}

export class ReportBuilderService {
  private studentRepo: StudentRepository;
  private attendanceRepo: AttendanceRepository;
  private feesRepo: FeesRepository;
  private marksRepo: MarksRepository;
  private earlyWarning: EarlyWarningService;

  constructor(
    studentRepo?: StudentRepository,
    attendanceRepo?: AttendanceRepository,
    feesRepo?: FeesRepository,
    marksRepo?: MarksRepository,
    earlyWarning?: EarlyWarningService
  ) {
    this.studentRepo = studentRepo ?? new StudentRepository();
    this.attendanceRepo = attendanceRepo ?? new AttendanceRepository();
    this.feesRepo = feesRepo ?? new FeesRepository();
    this.marksRepo = marksRepo ?? new MarksRepository();
    this.earlyWarning = earlyWarning ?? new EarlyWarningService();
  }

  async buildReport(tenantId: string, definition: ReportDefinitionDocument): Promise<BuiltReport> {
    const columns = resolveColumns(definition);
    const filters: ReportFilters = definition.filters ?? {};
    switch (definition.type) {
      case "students":
        return { columns, rows: await this.buildStudents(tenantId, filters) };
      case "attendance":
        return { columns, rows: await this.buildAttendance(tenantId, filters) };
      case "fees":
        return { columns, rows: await this.buildFees(tenantId, filters) };
      case "marks":
        return { columns, rows: await this.buildMarks(tenantId, filters) };
      case "early-warning":
        return { columns, rows: await this.buildEarlyWarning(tenantId, filters) };
      default:
        throw new Error(`Unknown report type: ${(definition as any).type}`);
    }
  }

  private async buildStudents(tenantId: string, filters: ReportFilters): Promise<Record<string, unknown>[]> {
    const students = (await this.studentRepo.findAll(tenantId)) as any[];
    return students
      .filter((s) => !filters.classGrade || String(s.classGrade ?? "") === filters.classGrade)
      .filter((s) => !filters.section || String(s.section ?? "") === filters.section)
      .map((s) => ({
        name: s.fullName || s.name || "",
        classGrade: s.classGrade || "",
        section: s.section || "",
        rollNumber: s.rollNumber ?? "",
        fatherName: s.fatherName || "",
        status: s.status || "",
      }));
  }

  private async buildAttendance(tenantId: string, filters: ReportFilters): Promise<Record<string, unknown>[]> {
    const records = (await this.attendanceRepo.findWithFilters(
      tenantId,
      filters.dateFrom || filters.dateTo
        ? { dateRange: { gte: filters.dateFrom ?? "0000-01-01", lte: filters.dateTo ?? "9999-12-31" } }
        : undefined
    )) as any[];
    return records
      .filter((r) => !filters.classGrade || String(r.classGrade ?? "") === filters.classGrade)
      .filter((r) => !filters.section || String(r.section ?? "") === filters.section)
      .map((r) => ({
        studentName: r.studentName || "",
        classGrade: r.classGrade || "",
        date: r.date || "",
        status: r.status || "",
      }));
  }

  private async buildFees(tenantId: string, filters: ReportFilters): Promise<Record<string, unknown>[]> {
    const fees = (await this.feesRepo.findWithFilters(tenantId, {})) as any[];
    const students = (await this.studentRepo.findAll(tenantId)) as any[];
    const names = new Map(students.map((s) => [String(s.id), s.fullName || s.name || ""]));
    return fees
      .filter((f) => !filters.month || String(f.feeMonth ?? "") === filters.month)
      .map((f) => {
        const total = Number(f.totalAmount ?? f.amount ?? f.amountPaid ?? 0);
        const paid = Number(f.paidAmount ?? f.amountPaid ?? 0);
        return {
          studentName: f.studentName || names.get(String(f.studentId)) || "",
          feeMonth: f.feeMonth || "",
          totalAmount: total,
          paidAmount: paid,
          outstanding: feeOutstanding(f),
          dueDate: f.dueDate || "",
          status: f.status || "",
        };
      });
  }

  private async buildMarks(tenantId: string, filters: ReportFilters): Promise<Record<string, unknown>[]> {
    const marks = (await this.marksRepo.findWithFilters(
      tenantId,
      filters.term ? { term: filters.term } : {}
    )) as any[];
    const students = (await this.studentRepo.findAll(tenantId)) as any[];
    const byId = new Map(students.map((s) => [String(s.id), s as any]));
    return marks
      .filter((m) => !filters.classGrade || String(m.classGrade ?? byId.get(String(m.studentId))?.classGrade ?? "") === filters.classGrade)
      .map((m) => {
        const total = Number(m.totalMarks ?? 0);
        const obtained = Number(m.marksObtained ?? 0);
        return {
          studentName: m.studentName || byId.get(String(m.studentId))?.fullName || byId.get(String(m.studentId))?.name || "",
          classGrade: m.classGrade || byId.get(String(m.studentId))?.classGrade || "",
          subject: m.subject || "",
          term: m.term || m.examType || "",
          totalMarks: total,
          marksObtained: obtained,
          percentage: total > 0 ? Math.round((obtained / total) * 1000) / 10 : "",
          grade: m.grade || "",
        };
      });
  }

  private async buildEarlyWarning(tenantId: string, filters: ReportFilters): Promise<Record<string, unknown>[]> {
    const flags = await this.earlyWarning.runEarlyWarning(tenantId, {
      currentTerm: filters.term,
      previousTerm: filters.previousTerm,
    });
    return flags
      .filter((f) => !filters.classGrade || f.classGrade === filters.classGrade)
      .map((f) => ({
        studentName: f.studentName,
        classGrade: f.classGrade,
        reasons: f.reasons.join(", "),
        attendanceRate: f.attendanceRate === null ? "" : Math.round(f.attendanceRate * 10) / 10,
        markedDays: f.markedDays,
        overdueFees: f.overdueFees,
        overdueAmount: f.overdueAmount,
        marksDrop: f.marksDrop === null ? "" : Math.round(f.marksDrop * 10) / 10,
      }));
  }
}

export const reportBuilderService = new ReportBuilderService();
