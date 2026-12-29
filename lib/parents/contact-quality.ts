// lib/parents/contact-quality.ts — guardian contact data-quality report.
// Parent alerts can only reach guardians with a valid email / mobile on
// file. This report names exactly which students' guardians are missing
// or carrying an invalid contact so the school office can correct the
// records by hand. It NEVER invents or rewrites a value: a legacy
// 10-digit mobile is reported as "legacy" (a digit is missing and its
// position is unknown), not guessed into an 11-digit number.
import {
  isLegacyPakistaniPhone,
  isPlaceholderEmail,
  isValidEmailAddress,
  isValidPakistaniPhone,
} from "@/lib/validation/contact";
import { studentDisplayName } from "@/lib/gap/core";

export type ContactIssue =
  | "missing-email"
  | "invalid-email"
  | "missing-mobile"
  | "legacy-mobile"
  | "invalid-mobile";

export interface GuardianContactRow {
  studentId: string;
  studentName: string;
  classGrade: string | null;
  rollNumber: string | number | null;
  guardianName: string | null;
  guardianEmail: string | null;
  guardianPhone: string | null;
  issues: ContactIssue[];
}

export interface GuardianContactQuality {
  totalStudents: number;
  reachableByEmail: number;
  reachableByMobile: number;
  fullyReachable: number;
  counts: Record<ContactIssue, number>;
  rows: GuardianContactRow[];
}

function guardianEmailOf(s: any): string {
  return String(s?.guardianEmail || s?.guardian?.email || s?.email || "").trim();
}
function guardianPhoneOf(s: any): string {
  return String(s?.guardianPhone || s?.guardian?.phone || s?.phone || "").trim();
}

export function guardianContactQuality(students: any[]): GuardianContactQuality {
  const counts: Record<ContactIssue, number> = {
    "missing-email": 0,
    "invalid-email": 0,
    "missing-mobile": 0,
    "legacy-mobile": 0,
    "invalid-mobile": 0,
  };
  const rows: GuardianContactRow[] = [];
  let reachableByEmail = 0;
  let reachableByMobile = 0;
  let fullyReachable = 0;

  for (const s of students || []) {
    const email = guardianEmailOf(s);
    const phone = guardianPhoneOf(s);
    const issues: ContactIssue[] = [];

    const emailOk = !!email && isValidEmailAddress(email) && !isPlaceholderEmail(email);
    if (!email) issues.push("missing-email");
    else if (!emailOk) issues.push("invalid-email");

    const mobileOk = !!phone && isValidPakistaniPhone(phone);
    if (!phone) issues.push("missing-mobile");
    else if (isLegacyPakistaniPhone(phone)) issues.push("legacy-mobile");
    else if (!mobileOk) issues.push("invalid-mobile");

    if (emailOk) reachableByEmail += 1;
    if (mobileOk) reachableByMobile += 1;
    if (emailOk && mobileOk) fullyReachable += 1;
    for (const issue of issues) counts[issue] += 1;
    if (issues.length > 0) {
      rows.push({
        studentId: String(s?.id ?? ""),
        studentName: studentDisplayName(s),
        classGrade: s?.classGrade || s?.class || null,
        rollNumber: s?.rollNumber ?? null,
        guardianName: s?.guardianName || s?.fatherName || null,
        guardianEmail: email || null,
        guardianPhone: phone || null,
        issues,
      });
    }
  }

  return {
    totalStudents: (students || []).length,
    reachableByEmail,
    reachableByMobile,
    fullyReachable,
    counts,
    rows,
  };
}
