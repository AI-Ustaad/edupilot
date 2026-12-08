// documents/ReportDefinitionDocument.ts
// Custom report builder (Top 10 #10). A report definition is a saved,
// reusable report: what it covers (type + filters + columns) and, when
// scheduled, who gets it by email and how often. Stored as a subcollection
// `tenants/{tenantId}/reportDefinitions` so a definition is always scoped
// to exactly one tenant and can never leak across schools.

export type ReportDefinitionType =
  | "attendance"
  | "fees"
  | "marks"
  | "students"
  | "early-warning";

export type ReportScheduleFrequency = "daily" | "weekly" | "monthly" | "none";

export interface ReportSchedule {
  frequency: ReportScheduleFrequency;
  /** 0 (Sunday) – 6 (Saturday); weekly only. Default 1 (Monday). */
  dayOfWeek?: number;
  /** 1 – 28; monthly only. Default 1. */
  dayOfMonth?: number;
  /** Recipient email addresses for scheduled delivery. */
  recipients: string[];
  enabled: boolean;
}

export interface ReportFilters {
  classGrade?: string;
  section?: string;
  /** Marks term, e.g. "Mid Term". */
  term?: string;
  /** Previous term for early-warning marks-drop comparison. */
  previousTerm?: string;
  /** Fee month, e.g. "December 2026". */
  month?: string;
  /** Attendance window, YYYY-MM-DD. */
  dateFrom?: string;
  dateTo?: string;
}

export interface ReportDefinitionDocument {
  id?: string;
  tenantId: string;
  name: string;
  type: ReportDefinitionType;
  filters?: ReportFilters;
  /** Requested column keys; validated against the allowed set for the type. Empty = all default columns. */
  columns?: string[];
  schedule?: ReportSchedule;
  createdBy?: string;
  createdAt?: any;
  updatedAt?: any;
  [key: string]: any;
}

export const REPORT_DEFINITION_TYPES: ReportDefinitionType[] = [
  "attendance",
  "fees",
  "marks",
  "students",
  "early-warning",
];
