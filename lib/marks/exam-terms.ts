// lib/marks/exam-terms.ts
// Pure grouping for the Teacher Exam Center "Active Examination Terms"
// list: one row per term + class + section that has recorded marks.
//
// A stored mark is NEVER dropped from this list just because a legacy
// document is missing classGrade/section — the old inline grouping
// `continue`d past any mark without term+class+section, so a tenant
// whose marks were stored without a section saw "No examination terms
// with recorded marks yet" while /exams and Marks Entry showed marks.
// Missing class/section stay empty strings here; the page renders the
// row without inventing a class or section label.
import {
  formatClassLabel,
  normalizeSectionName,
  normalizeTerm,
} from "@/lib/utils/formatClassLabel";

export type ExamTermMarkRow = {
  term?: string;
  examType?: string;
  classGrade?: string;
  className?: string;
  section?: string;
  sectionName?: string;
  subject?: string;
  studentId?: string;
  rollNumber?: string | number;
  studentName?: string;
};

export type ExamTermGroup = {
  term: string;
  classGrade: string;
  section: string;
  subjectCount: number;
  studentCount: number;
  count: string;
};

export function groupExamTerms(
  marks: ExamTermMarkRow[] | undefined | null
): ExamTermGroup[] {
  const rows = Array.isArray(marks) ? marks : [];
  const groups = new Map<
    string,
    {
      term: string;
      classGrade: string;
      section: string;
      subjects: Set<string>;
      students: Set<string>;
    }
  >();

  for (const m of rows) {
    if (!m || typeof m !== "object") continue;
    // normalizeTerm never returns "": legacy term-less marks count as
    // "Final Exams", exactly as the /exams ledger treats them.
    const term = normalizeTerm(m.term || m.examType);
    const classGrade = formatClassLabel(m.classGrade || m.className || "");
    const section = normalizeSectionName(m.section || m.sectionName || "");
    const key = `${term}||${classGrade}||${section}`;
    let group = groups.get(key);
    if (!group) {
      group = { term, classGrade, section, subjects: new Set(), students: new Set() };
      groups.set(key, group);
    }
    if (m.subject) group.subjects.add(String(m.subject));
    const studentKey = m.studentId || m.rollNumber || m.studentName;
    if (studentKey) group.students.add(String(studentKey));
  }

  return [...groups.values()].map((g) => ({
    term: g.term,
    classGrade: g.classGrade,
    section: g.section,
    subjectCount: g.subjects.size,
    studentCount: g.students.size,
    count: `${g.subjects.size} Subject${g.subjects.size === 1 ? "" : "s"} • ${g.students.size} Student${g.students.size === 1 ? "" : "s"} Recorded`,
  }));
}
