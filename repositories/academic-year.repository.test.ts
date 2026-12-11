import { AcademicYearRepository } from '@/repositories/academic-year.repository';
import { createFirestoreTestFactory } from '@/__tests__/utils/firestore-mock';

jest.mock('@/lib/firebase-admin', () => {
  const { createFirestoreTestFactory } = require('@/__tests__/utils/firestore-mock');
  return createFirestoreTestFactory();
});

describe('AcademicYearRepository', () => {
  let repo: AcademicYearRepository;
  const tenantId = 'test-tenant';

  beforeEach(() => {
    jest.clearAllMocks();
    repo = new AcademicYearRepository();
  });

  test('should create a current academic year in one atomic batch and return id', async () => {
    const { mockCollection, mockBatch, mockDocRef, mockQuery } = require('@/lib/firebase-admin');
    mockCollection.where.mockReturnValue(mockQuery);
    mockQuery.get.mockResolvedValue({ docs: [], empty: true });

    const data = {
      name: '2024-2025',
      startDate: '2024-06-01',
      endDate: '2025-05-31',
      isCurrent: true,
    };
    const id = await repo.create(data as any, tenantId);
    expect(id).toBe(mockDocRef.id);
    expect(mockBatch.set).toHaveBeenCalledWith(
      mockDocRef,
      expect.objectContaining({ name: '2024-2025', isCurrent: true, tenantId })
    );
    expect(mockBatch.commit).toHaveBeenCalledTimes(1);
    expect(mockCollection.add).not.toHaveBeenCalled();
  });

  test('should find academic year by id', async () => {
    const { mockDocRef } = require('@/lib/firebase-admin');
    mockDocRef.get.mockResolvedValue({
      exists: true,
      id: 'ay-456',
      data: () => ({
        name: '2024-2025',
        startDate: '2024-06-01',
        endDate: '2025-05-31',
        isCurrent: true,
        tenantId,
      }),
    });

    const ay = await repo.findById('ay-456', tenantId);
    expect(ay).not.toBeNull();
    expect(ay!.name).toBe('2024-2025');
  });

  test('should return null for non-existent academic year', async () => {
    const { mockDocRef } = require('@/lib/firebase-admin');
    mockDocRef.get.mockResolvedValue({ exists: false, data: () => null });

    const ay = await repo.findById('nonexistent', tenantId);
    expect(ay).toBeNull();
  });

  test('should update an academic year', async () => {
    const { mockDocRef } = require('@/lib/firebase-admin');
    mockDocRef.get.mockResolvedValue({
      exists: true,
      id: 'ay-789',
      data: () => ({ name: 'Old Name', tenantId }),
    });

    await repo.update('ay-789', { name: 'Updated Name' }, tenantId);
    expect(mockDocRef.update).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'Updated Name' })
    );
  });

  test('should delete an academic year', async () => {
    const { mockDocRef } = require('@/lib/firebase-admin');
    mockDocRef.get.mockResolvedValue({
      exists: true,
      id: 'ay-999',
      data: () => ({ tenantId }),
    });

    await repo.delete('ay-999', tenantId);
    expect(mockDocRef.delete).toHaveBeenCalled();
  });

  test('should throw when updating unauthorized tenant', async () => {
    const { mockDocRef } = require('@/lib/firebase-admin');
    mockDocRef.get.mockResolvedValue({
      exists: true,
      id: 'ay-789',
      data: () => ({ tenantId: 'other-tenant' }),
    });

    await expect(
      repo.update('ay-789', { name: 'Updated' }, tenantId)
    ).rejects.toThrow('Document not found or unauthorized');
  });

  test('should find all academic years for a tenant', async () => {
    const { mockQuery } = require('@/lib/firebase-admin');
    mockQuery.get.mockResolvedValue({
      docs: [
        { id: 'ay1', data: () => ({ name: '2024-2025', tenantId }) },
        { id: 'ay2', data: () => ({ name: '2023-2024', tenantId }) },
      ],
    });

    const years = await repo.findAll(tenantId);
    expect(years).toHaveLength(2);
    expect(years[0].name).toBe('2024-2025');
  });

  test('should paginate academic years', async () => {
    const { mockQuery } = require('@/lib/firebase-admin');
    const mockCountSnap = { data: () => ({ count: 5 }) };
    mockQuery.count.mockReturnValue({
      get: jest.fn().mockResolvedValue(mockCountSnap),
    });
    mockQuery.get.mockResolvedValue({
      docs: [
        { id: 'ay1', data: () => ({ name: 'AY 1', tenantId }) },
        { id: 'ay2', data: () => ({ name: 'AY 2', tenantId }) },
      ],
    });

    const result = await repo.paginate(tenantId, 1, 2);
    expect(result.data).toHaveLength(2);
    expect(result.total).toBe(5);
    expect(result.totalPages).toBe(3);
  });

  test('should count academic years', async () => {
    const { mockQuery } = require('@/lib/firebase-admin');
    mockQuery.count.mockReturnValue({
      get: jest.fn().mockResolvedValue({ data: () => ({ count: 42 }) }),
    });

    const count = await repo.count(tenantId);
    expect(count).toBe(42);
  });

  test('should check existence', async () => {
    const { mockDocRef } = require('@/lib/firebase-admin');
    mockDocRef.get.mockResolvedValue({
      exists: true,
      data: () => ({ tenantId }),
    });

    const exists = await repo.exists('ay-1', tenantId);
    expect(exists).toBe(true);
  });

  test('should findAllByTenant', async () => {
    const { adminDb, mockCollection } = require('@/lib/firebase-admin');
    const mockOrderBy = jest.fn().mockReturnThis();
    mockCollection.where.mockReturnValue({
      orderBy: mockOrderBy,
      get: jest.fn().mockResolvedValue({
        docs: [
          { id: 'ay1', data: () => ({ name: '2024-2025', startDate: '2024-06-01', endDate: '2025-05-31', isCurrent: true, tenantId }) },
        ],
      }),
    });

    const years = await repo.findAllByTenant(tenantId);
    expect(years).toHaveLength(1);
    expect(years[0].name).toBe('2024-2025');
    expect(mockOrderBy).toHaveBeenCalledWith('startDate', 'desc');
  });

  test('should set current academic year', async () => {
    const { adminDb, mockCollection, mockBatch, mockDocRef } = require('@/lib/firebase-admin');
    mockDocRef.get.mockResolvedValue({
      exists: true,
      data: () => ({ tenantId }),
    });
    mockCollection.where.mockReturnValue({
      get: jest.fn().mockResolvedValue({
        docs: [
          { id: 'ay1', ref: {} },
        ],
      }),
    });
    mockDocRef.update.mockResolvedValue(undefined);

    await repo.setCurrent('ay-1', tenantId);
    // One atomic batch: the other year is unset and the target is set in
    // the same commit — no separate follow-up write.
    expect(mockBatch.update).toHaveBeenCalledWith({}, { isCurrent: false });
    expect(mockBatch.update).toHaveBeenCalledWith(mockDocRef, { isCurrent: true });
    expect(mockBatch.commit).toHaveBeenCalledTimes(1);
    expect(mockDocRef.update).not.toHaveBeenCalled();
  });

  test('should throw error when setting current academic year of another tenant or not found', async () => {
    const { mockDocRef } = require('@/lib/firebase-admin');
    mockDocRef.get.mockResolvedValue({
      exists: true,
      data: () => ({ tenantId: 'other-tenant' }),
    });

    await expect(repo.setCurrent('ay-1', tenantId)).rejects.toThrow(
      'Academic year not found or access denied for this tenant'
    );
  });

  test('should create if absent by name when AY does not exist', async () => {
    const { adminDb } = require('@/lib/firebase-admin');
    const ayCollection = adminDb.collection('academicYears');
    ayCollection.where.mockReturnValue({
      orderBy: jest.fn().mockReturnThis(),
      get: jest.fn().mockResolvedValue({ docs: [] }),
    });

    const id = await repo.createIfAbsentByName('2024-2025', {
      startDate: '2024-04-01',
      endDate: '2025-03-31',
      isCurrent: true,
      tenantId,
    }, tenantId);

    const { mockBatch, mockDocRef } = require('@/lib/firebase-admin');
    expect(id).toBe(mockDocRef.id);
    expect(mockBatch.set).toHaveBeenCalledWith(
      mockDocRef,
      expect.objectContaining({
        name: '2024-2025',
        startDate: '2024-04-01',
        endDate: '2025-03-31',
        isCurrent: true,
        tenantId,
      })
    );
    expect(mockBatch.commit).toHaveBeenCalledTimes(1);
    expect(ayCollection.add).not.toHaveBeenCalled();
  });

  test('should return existing id when AY with same name exists', async () => {
    const { adminDb } = require('@/lib/firebase-admin');
    const ayCollection = adminDb.collection('academicYears');
    ayCollection.where.mockReturnValue({
      orderBy: jest.fn().mockReturnThis(),
      get: jest.fn().mockResolvedValue({
        docs: [
          { id: 'ay-existing', data: () => ({ name: '2024-2025', tenantId }) },
        ],
      }),
    });

    const id = await repo.createIfAbsentByName('2024-2025', {
      startDate: '2024-04-01',
      endDate: '2025-03-31',
      isCurrent: true,
      tenantId,
    }, tenantId);

    expect(id).toBe('ay-existing');
    expect(ayCollection.add).not.toHaveBeenCalled();
  });

  // Item 1 (dual-current): both 2025-2026 and 2026-2027 stored with
  // isCurrent=true — findCurrent must deterministically return the
  // latest startDate, whatever order Firestore returns them in.
  test('findCurrent returns the latest-startDate year when two years are current', async () => {
    const { mockCollection } = require('@/lib/firebase-admin');
    const older = { id: 'ay-2025', data: () => ({ name: '2025-2026', startDate: '2025-04-01', endDate: '2026-03-31', isCurrent: true, tenantId }) };
    const newer = { id: 'ay-2026', data: () => ({ name: '2026-2027', startDate: '2026-04-01', endDate: '2027-03-31', isCurrent: true, tenantId }) };
    for (const docs of [[older, newer], [newer, older]]) {
      const query: any = { where: jest.fn(() => query), get: jest.fn().mockResolvedValue({ docs, empty: false }) };
      mockCollection.where.mockReturnValue(query);
      const current = await repo.findCurrent(tenantId);
      expect(current?.id).toBe('ay-2026');
      expect(current?.name).toBe('2026-2027');
    }
  });

  test('findCurrent returns null when no year is current', async () => {
    const { mockCollection } = require('@/lib/firebase-admin');
    const query: any = { where: jest.fn(() => query), get: jest.fn().mockResolvedValue({ docs: [], empty: true }) };
    mockCollection.where.mockReturnValue(query);
    expect(await repo.findCurrent(tenantId)).toBeNull();
  });

  test('setCurrent atomically unsets every other year in the same commit', async () => {
    const { mockCollection, mockBatch, mockDocRef } = require('@/lib/firebase-admin');
    mockDocRef.get.mockResolvedValue({ exists: true, data: () => ({ tenantId }) });
    const oldRef = { id: 'ay-2025' };
    const newRef = { id: 'ay-2026' };
    const otherRef = { id: 'ay-2024' };
    mockCollection.where.mockReturnValue({
      get: jest.fn().mockResolvedValue({
        docs: [
          { id: 'ay-2025', ref: oldRef },
          { id: 'ay-2026', ref: newRef },
          { id: 'ay-2024', ref: otherRef },
        ],
      }),
    });

    await repo.setCurrent('ay-2026', tenantId);

    expect(mockBatch.update).toHaveBeenCalledWith(oldRef, { isCurrent: false });
    expect(mockBatch.update).toHaveBeenCalledWith(otherRef, { isCurrent: false });
    expect(mockBatch.update).toHaveBeenCalledWith(newRef, { isCurrent: true });
    expect(mockBatch.update).toHaveBeenCalledTimes(3);
    expect(mockBatch.commit).toHaveBeenCalledTimes(1);
    expect(mockDocRef.update).not.toHaveBeenCalled();
  });

  test('creating a year with isCurrent=true unsets the previous current year atomically', async () => {
    const { mockCollection, mockBatch, mockDocRef } = require('@/lib/firebase-admin');
    const prevRef = { id: 'ay-2025' };
    mockCollection.where.mockReturnValue({
      get: jest.fn().mockResolvedValue({ docs: [{ id: 'ay-2025', ref: prevRef }] }),
    });

    const id = await repo.create(
      { name: '2026-2027', startDate: '2026-04-01', endDate: '2027-03-31', isCurrent: true, tenantId } as any,
      tenantId
    );

    expect(id).toBe(mockDocRef.id);
    expect(mockBatch.set).toHaveBeenCalledWith(
      mockDocRef,
      expect.objectContaining({ name: '2026-2027', isCurrent: true, tenantId })
    );
    expect(mockBatch.update).toHaveBeenCalledWith(prevRef, { isCurrent: false });
    expect(mockBatch.commit).toHaveBeenCalledTimes(1);
    expect(mockCollection.add).not.toHaveBeenCalled();
  });

  test('creating a non-current year does not touch other years', async () => {
    const { mockCollection, mockBatch } = require('@/lib/firebase-admin');
    mockCollection.add.mockResolvedValue({ id: 'ay-plain' });

    const id = await repo.create(
      { name: '2027-2028', startDate: '2027-04-01', endDate: '2028-03-31', isCurrent: false, tenantId } as any,
      tenantId
    );

    expect(id).toBe('ay-plain');
    expect(mockCollection.add).toHaveBeenCalledWith(
      expect.objectContaining({ name: '2027-2028', isCurrent: false, tenantId })
    );
    expect(mockBatch.update).not.toHaveBeenCalled();
    expect(mockBatch.commit).not.toHaveBeenCalled();
  });
});
