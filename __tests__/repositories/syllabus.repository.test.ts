// SyllabusRepository.findWithFilters — in-memory class/subject filter.
//
// Live failure (5 Dec audit): filtering the Course Syllabus page by
// Class 1 returned 0 rows even though the class's materials exist, while
// All Classes listed them. Root cause: the old code added
// `.where("classGrade", "==", ...)` to the Firestore query, which needs a
// composite index (tenantId, classGrade, createdAt) that
// firestore.indexes.json does not declare (only (tenantId, createdAt)).
// Firestore threw FAILED_PRECONDITION, the route answered 500, and the
// page rendered an empty list. The fix queries by tenant only (covered
// by the declared index) and filters in memory. These tests prove the
// filtering works AND that no Firestore-level class/subject `where` is
// issued, so the bug cannot come back silently.
import { SyllabusRepository } from '@/repositories/syllabus.repository';
import { createFirestoreTestFactory } from '@/__tests__/utils/firestore-mock';

jest.mock('@/lib/firebase-admin', () => {
  const { createFirestoreTestFactory } = require('@/__tests__/utils/firestore-mock');
  return createFirestoreTestFactory();
});

describe('SyllabusRepository.findWithFilters', () => {
  let repo: SyllabusRepository;
  const tenantId = 'test-tenant';

  // Mirror the live 5 Dec state: two Class 1 English materials, one of
  // them stored with the raw grade "1" instead of the formatted label
  // "Class 1" — the filter must match both.
  const docs = [
    { id: 's1', data: () => ({ tenantId, classGrade: 'Class 1', subject: 'English', title: 'TEST — Syllabus audit 3 Dec' }) },
    { id: 's2', data: () => ({ tenantId, classGrade: '1', subject: 'English', title: 'TEST — Syllabus Material' }) },
    { id: 's3', data: () => ({ tenantId, classGrade: 'Class 2', subject: 'English', title: 'Class 2 — English reader' }) },
    // Soft-deleted by the 6 Dec audit (delete button "did nothing"): the
    // record must never surface again, whatever the filter.
    { id: 's4', data: () => ({ tenantId, classGrade: 'Class 1', subject: 'English', title: 'TEST — Syllabus audit 6 Dec', deleted: true }) },
  ];

  beforeEach(() => {
    jest.clearAllMocks();
    repo = new SyllabusRepository();
    const { mockQuery } = require('@/lib/firebase-admin');
    mockQuery.get.mockResolvedValue({ docs });
  });

  test('classGrade filter returns that class only, including raw-grade values', async () => {
    const rows = await repo.findWithFilters(tenantId, { classGrade: 'Class 1' });
    expect(rows.map((r) => r.id)).toEqual(['s1', 's2']);
  });

  test('classGrade filter for another class returns only its rows', async () => {
    const rows = await repo.findWithFilters(tenantId, { classGrade: 'Class 2' });
    expect(rows.map((r) => r.id)).toEqual(['s3']);
  });

  test('subject filter returns only that subject', async () => {
    const rows = await repo.findWithFilters(tenantId, { subject: 'English' });
    expect(rows.map((r) => r.id)).toEqual(['s1', 's2', 's3']);
  });

  test('classGrade combines with the subject filter', async () => {
    const rows = await repo.findWithFilters(tenantId, { classGrade: 'Class 1', subject: 'English' });
    expect(rows.map((r) => r.id)).toEqual(['s1', 's2']);
  });

  test('no filter returns all materials', async () => {
    const rows = await repo.findWithFilters(tenantId, {});
    expect(rows.map((r) => r.id)).toEqual(['s1', 's2', 's3']);
  });

  test('soft-deleted records are never returned, with or without filters', async () => {
    const all = await repo.findWithFilters(tenantId, {});
    expect(all.map((r) => r.id)).not.toContain('s4');
    const class1 = await repo.findWithFilters(tenantId, { classGrade: 'Class 1' });
    expect(class1.map((r) => r.id)).toEqual(['s1', 's2']);
    const english = await repo.findWithFilters(tenantId, { subject: 'English' });
    expect(english.map((r) => r.id)).toEqual(['s1', 's2', 's3']);
  });

  test('no Firestore-level class/subject where is issued (no composite index needed)', async () => {
    const { mockQuery, mockCollection } = require('@/lib/firebase-admin');
    await repo.findWithFilters(tenantId, { classGrade: 'Class 1', subject: 'English' });
    // Only the tenant filter goes to Firestore; class/subject are applied
    // in memory, so the (tenantId, createdAt) index covers the query.
    expect(mockCollection.where).toHaveBeenCalledTimes(1);
    expect(mockCollection.where).toHaveBeenCalledWith('tenantId', '==', tenantId);
    expect(mockQuery.where).not.toHaveBeenCalled();
  });
});
