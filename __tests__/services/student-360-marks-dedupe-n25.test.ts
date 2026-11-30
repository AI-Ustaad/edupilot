import { StudentService } from '@/services/StudentService';
import { dedupeMarksBySubjectAndTerm, dedupeMarksBySubject } from '@/lib/aggregations/shared-metrics';

// N25 rework — Student 360 "Recent Marks" STILL showed English 88 and
// Mathematics 92 each twice after PR #38 merged (live 28 Nov 23:54 PKT).
// Root cause: PR #38 deduped per (normalized term + subject), but Ahmed Shah
// holds the same scores in TWO different terms — "1st Term" (Class 1-A
// reconciliation seed) and "Final Exams" (the Exams/Marks ledger, whose term
// dropdown defaults to "Final Exams"). Per-term dedupe keeps both rows, and
// the strip shows NO term at all, so the user reads them as duplicates.
// The 360 strip therefore dedupes by canonical subject only (latest mark
// wins). Per-exam detail stays on the Marks/Exams pages, which filter by term.

function buildService(marksFixture: any[]) {
  const studentRepository = {
    findById: jest.fn().mockResolvedValue({
      id: 'ahmed-shah-1',
      tenantId: 'tenant-a',
      fullName: 'Ahmed Shah',
      classGrade: '1',
      section: 'A',
      metadata: {},
    }),
    timeline: jest.fn().mockResolvedValue([]),
  } as any;
  const sources = {
    attendance: { findByStudentId: jest.fn().mockResolvedValue([]) },
    fees: { findByStudent: jest.fn().mockResolvedValue([]) },
    marks: { findByStudent: jest.fn().mockResolvedValue(marksFixture) },
    behavior: { findByStudent: jest.fn().mockResolvedValue([]) },
  };
  return new StudentService(studentRepository, sources as any);
}

describe('N25 rework — student360 Recent Marks, live Ahmed Shah scenario', () => {
  test('English 88 and Mathematics 92 each appear exactly once across two terms', async () => {
    const service = buildService([
      { id: 'ahmed-shah-1_1stTerm_English', subject: 'English', term: '1st Term', marksObtained: 88, totalMarks: 100, percentage: 88, updatedAt: '2026-11-26T10:00:00.000Z' },
      { id: 'ahmed-shah-1_FinalExams_English', subject: 'English', term: 'Final Exams', marksObtained: 88, totalMarks: 100, percentage: 88, updatedAt: '2026-11-26T11:00:00.000Z' },
      { id: 'ahmed-shah-1_1stTerm_Mathematics', subject: 'Mathematics', term: '1st Term', marksObtained: 92, totalMarks: 100, percentage: 92, updatedAt: '2026-11-26T10:00:00.000Z' },
      { id: 'ahmed-shah-1_FinalExams_Mathematics', subject: 'Mathematics', term: 'Final Exams', marksObtained: 92, totalMarks: 100, percentage: 92, updatedAt: '2026-11-26T11:00:00.000Z' },
    ]);

    const aggregate = await service.student360('tenant-a', 'ahmed-shah-1');

    expect(aggregate?.marks.exams).toHaveLength(2);
    expect(aggregate?.marks.exams.map((m: any) => `${m.subject} ${m.marksObtained}`).sort()).toEqual([
      'English 88',
      'Mathematics 92',
    ]);
    // The average must be computed from the deduped list, not the doubled one.
    expect(aggregate?.marks.average).toBe(90);
    expect(aggregate?.marks.records).toHaveLength(2);
  });

  test('same-term duplicates still collapse (the original N25 fixture)', async () => {
    const service = buildService([
      { id: 'ahmed-shah-1_1stTerm_English', subject: 'English', term: '1st Term', marksObtained: 88, totalMarks: 100, percentage: 88, updatedAt: '2026-11-26T10:00:00.000Z' },
      { id: 'random-doc-1', subject: 'English', term: '1st Term', marksObtained: 88, totalMarks: 100, percentage: 88, updatedAt: '2026-11-25T09:00:00.000Z' },
      { id: 'ahmed-shah-1_1stTerm_Mathematics', subject: 'Mathematics', term: '1st Term', marksObtained: 92, totalMarks: 100, percentage: 92, updatedAt: '2026-11-26T10:00:00.000Z' },
      { id: 'random-doc-2', subject: 'Mathematics', term: '1st Term', marksObtained: 92, totalMarks: 100, percentage: 92, updatedAt: '2026-11-25T09:00:00.000Z' },
    ]);

    const aggregate = await service.student360('tenant-a', 'ahmed-shah-1');

    expect(aggregate?.marks.exams).toHaveLength(2);
    expect(aggregate?.marks.average).toBe(90);
  });

  test('when the same subject differs across terms, the most recently updated row wins', async () => {
    const service = buildService([
      { id: 'old-doc', subject: 'English', term: '1st Term', marksObtained: 80, totalMarks: 100, percentage: 80, updatedAt: '2026-11-20T09:00:00.000Z' },
      { id: 'new-doc', subject: 'English', term: 'Final Exams', marksObtained: 88, totalMarks: 100, percentage: 88, updatedAt: '2026-11-26T10:00:00.000Z' },
    ]);

    const aggregate = await service.student360('tenant-a', 'ahmed-shah-1');

    expect(aggregate?.marks.exams).toHaveLength(1);
    expect(aggregate?.marks.exams[0]).toEqual(expect.objectContaining({ id: 'new-doc', marksObtained: 88 }));
  });

  test('rows without a subject are never collapsed into each other', async () => {
    const service = buildService([
      { id: 'mark-1', marksObtained: 80, totalMarks: 100 },
      { id: 'mark-2', percentage: 60, marksObtained: 30, totalMarks: 50 },
    ]);

    const aggregate = await service.student360('tenant-a', 'ahmed-shah-1');

    expect(aggregate?.marks.exams).toHaveLength(2);
    expect(aggregate?.marks.average).toBe(70);
  });
});

describe('N25 rework — dedupeMarksBySubject', () => {
  test('returns [] for empty or non-array input', () => {
    expect(dedupeMarksBySubject([])).toEqual([]);
    expect(dedupeMarksBySubject(undefined as any)).toEqual([]);
  });

  test('collapses the same subject across different terms', () => {
    const rows = dedupeMarksBySubject([
      { id: 'a', subject: 'English', term: '1st Term', marksObtained: 88, totalMarks: 100 },
      { id: 'b', subject: 'English', term: 'Final Exams', marksObtained: 88, totalMarks: 100 },
    ]);
    expect(rows).toHaveLength(1);
  });

  test('collapses term-spelling variants the normalizer does NOT unify (Term 1 vs 1st Term)', () => {
    const rows = dedupeMarksBySubject([
      { id: 'a', subject: 'English', term: 'Term 1', marksObtained: 88, totalMarks: 100 },
      { id: 'b', subject: 'English', term: '1st Term', marksObtained: 88, totalMarks: 100 },
    ]);
    expect(rows).toHaveLength(1);
  });

  test('collapses subject variants the canonicalizer unifies', () => {
    const rows = dedupeMarksBySubject([
      { id: 'a', subject: 'Math', term: '1st Term', marksObtained: 92, totalMarks: 100 },
      { id: 'b', subject: 'Mathematics', term: 'Final Exams', marksObtained: 92, totalMarks: 100 },
    ]);
    expect(rows).toHaveLength(1);
    expect(rows[0].subject).toBe('Math');
  });

  test('when the same subject differs, the most recently updated row wins', () => {
    const rows = dedupeMarksBySubject([
      { id: 'old', subject: 'English', term: '1st Term', marksObtained: 80, totalMarks: 100, updatedAt: '2026-11-20T09:00:00.000Z' },
      { id: 'new', subject: 'English', term: 'Final Exams', marksObtained: 88, totalMarks: 100, updatedAt: '2026-11-26T10:00:00.000Z' },
    ]);
    expect(rows).toHaveLength(1);
    expect(rows[0].id).toBe('new');
  });

  test('keeps different subjects, preserving first-seen order', () => {
    const rows = dedupeMarksBySubject([
      { id: 'a', subject: 'English', term: '1st Term', marksObtained: 88, totalMarks: 100 },
      { id: 'b', subject: 'Mathematics', term: '1st Term', marksObtained: 92, totalMarks: 100 },
      { id: 'c', subject: 'English', term: 'Final Exams', marksObtained: 88, totalMarks: 100 },
    ]);
    expect(rows.map((r: any) => r.id)).toEqual(['a', 'b']);
  });

  test('rows without a subject are never collapsed into each other', () => {
    const rows = dedupeMarksBySubject([
      { id: 'a', marksObtained: 80, totalMarks: 100 },
      { id: 'b', marksObtained: 30, totalMarks: 50 },
    ]);
    expect(rows).toHaveLength(2);
  });

  test('skips null entries', () => {
    const rows = dedupeMarksBySubject([
      null as any,
      { id: 'a', subject: 'English', term: '1st Term', marksObtained: 88, totalMarks: 100 },
    ]);
    expect(rows).toHaveLength(1);
  });
});

describe('N25 — dedupeMarksBySubjectAndTerm (per-exam helper, unchanged)', () => {
  test('returns [] for empty or non-array input', () => {
    expect(dedupeMarksBySubjectAndTerm([])).toEqual([]);
    expect(dedupeMarksBySubjectAndTerm(undefined as any)).toEqual([]);
  });

  test('collapses term-spelling variants the normalizer unifies', () => {
    const rows = dedupeMarksBySubjectAndTerm([
      { id: 'a', subject: 'English', term: 'Final Exam', marksObtained: 85, totalMarks: 100 },
      { id: 'b', subject: 'English', term: 'Final Exams', marksObtained: 85, totalMarks: 100 },
    ]);
    expect(rows).toHaveLength(1);
  });

  test('collapses subject variants the canonicalizer unifies', () => {
    const rows = dedupeMarksBySubjectAndTerm([
      { id: 'a', subject: 'Math', term: '1st Term', marksObtained: 92, totalMarks: 100 },
      { id: 'b', subject: 'Mathematics', term: '1st Term', marksObtained: 92, totalMarks: 100 },
    ]);
    expect(rows).toHaveLength(1);
    expect(rows[0].subject).toBe('Math');
  });

  test('keeps different subjects and different exams, preserving first-seen order', () => {
    const rows = dedupeMarksBySubjectAndTerm([
      { id: 'a', subject: 'English', term: '1st Term', marksObtained: 88, totalMarks: 100 },
      { id: 'b', subject: 'Mathematics', term: '1st Term', marksObtained: 92, totalMarks: 100 },
      { id: 'c', subject: 'English', term: 'Final Exams', marksObtained: 85, totalMarks: 100 },
    ]);
    expect(rows.map((r: any) => r.id)).toEqual(['a', 'b', 'c']);
  });

  test('skips null entries', () => {
    const rows = dedupeMarksBySubjectAndTerm([
      null as any,
      { id: 'a', subject: 'English', term: '1st Term', marksObtained: 88, totalMarks: 100 },
    ]);
    expect(rows).toHaveLength(1);
  });
});
