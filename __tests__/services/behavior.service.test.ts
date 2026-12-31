// B14 (N15) — BehaviorService idempotency: one click must create exactly one
// behavior log, one points update and one audit entry, even if the submit is
// retried with the same idempotency key.
import { BehaviorService } from '@/services/behavior.service';
import { EVENTS } from '@/lib/events/event-types';

const mockStudentRepo = {
  findById: jest.fn(),
  update: jest.fn(),
};
const mockAuditLog = jest.fn();

jest.mock('@/lib/firebase-admin', () => {
  const { createFirestoreTestFactory } = require('@/__tests__/utils/firestore-mock');
  return createFirestoreTestFactory();
});
jest.mock('@/repositories/student.repository', () => ({
  StudentRepository: jest.fn(() => mockStudentRepo),
}));
jest.mock('@/services/AuditService', () => ({
  AuditService: jest.fn(() => ({ log: mockAuditLog })),
}));
// NOTE: the factories below must not reference the mock fns directly —
// jest.mock factories run while this file's imports load (before the consts
// above are initialised), so the fns are created inside the factory and
// grabbed via require() after imports instead.
jest.mock('@/lib/cache', () => ({ invalidateCache: jest.fn() }));
jest.mock('@/lib/events', () => ({ eventBus: { publish: jest.fn() } }));

const mockPublish = (require('@/lib/events') as any).eventBus.publish as jest.Mock;
const mockInvalidateCache = (require('@/lib/cache') as any).invalidateCache as jest.Mock;

describe('BehaviorService.recordBehavior — B14 (N15) idempotency', () => {
  const tenantId = 'test-tenant';
  const userId = 'teacher-1';
  let repo: any;
  let service: BehaviorService;

  beforeEach(() => {
    jest.clearAllMocks();
    mockStudentRepo.findById.mockResolvedValue({ id: 'student-1', behaviorPoints: 2 });
    mockStudentRepo.update.mockResolvedValue(undefined);
    mockAuditLog.mockResolvedValue(undefined);
    mockPublish.mockResolvedValue(undefined);
    mockInvalidateCache.mockResolvedValue(undefined);
    repo = {
      create: jest.fn().mockResolvedValue('log-1'),
      findByIdempotencyKey: jest.fn().mockResolvedValue(null),
      findById: jest.fn(),
      delete: jest.fn().mockResolvedValue(undefined),
    };
    service = new BehaviorService(repo);
  });

  test('records once on the first submit with a new key', async () => {
    const result = await service.recordBehavior(
      { studentId: 'student-1', points: 1, reason: 'Helped a classmate', idempotencyKey: 'key-1' },
      tenantId,
      userId,
    );

    expect(result.success).toBe(true);
    expect(result.log).toMatchObject({ studentId: 'student-1', points: 1, reason: 'Helped a classmate' });
    expect(repo.create).toHaveBeenCalledTimes(1);
    expect(repo.create).toHaveBeenCalledWith(
      expect.objectContaining({ studentId: 'student-1', points: 1, idempotencyKey: 'key-1' }),
      tenantId,
    );
    expect(mockStudentRepo.update).toHaveBeenCalledWith('student-1', { behaviorPoints: 3 }, tenantId);
    expect(mockAuditLog).toHaveBeenCalledTimes(1);
    expect(mockPublish).toHaveBeenCalledTimes(1);
  });

  test('a retry with the same key creates nothing and touches nothing', async () => {
    repo.findByIdempotencyKey.mockResolvedValue({
      id: 'log-1',
      studentId: 'student-1',
      idempotencyKey: 'key-1',
    });

    const result = await service.recordBehavior(
      { studentId: 'student-1', points: 1, reason: 'Helped a classmate', idempotencyKey: 'key-1' },
      tenantId,
      userId,
    );

    expect(result).toMatchObject({ success: true, duplicate: true, log: { id: 'log-1' } });
    expect(repo.create).not.toHaveBeenCalled();
    expect(mockStudentRepo.update).not.toHaveBeenCalled();
    expect(mockAuditLog).not.toHaveBeenCalled();
    expect(mockPublish).not.toHaveBeenCalled();
  });

  test('a submit without a key still records (backwards compatible)', async () => {
    const result = await service.recordBehavior(
      { studentId: 'student-1', points: -1, reason: 'Late' },
      tenantId,
      userId,
    );

    expect(result.success).toBe(true);
    expect(result.log).toMatchObject({ studentId: 'student-1', points: -1, reason: 'Late' });
    expect(repo.findByIdempotencyKey).not.toHaveBeenCalled();
    expect(repo.create).toHaveBeenCalledTimes(1);
  });

  test('throws when the student does not belong to the tenant', async () => {
    mockStudentRepo.findById.mockResolvedValue(null);

    await expect(
      service.recordBehavior({ studentId: 'student-1', points: 1, reason: 'x' }, tenantId, userId),
    ).rejects.toThrow('not found');
    expect(repo.create).not.toHaveBeenCalled();
  });
});

describe('BehaviorService.deleteBehaviorLog — delete-buttons fix (Dec 2026)', () => {
  const tenantId = 'test-tenant';
  const userId = 'teacher-1';
  let repo: any;
  let service: BehaviorService;

  beforeEach(() => {
    jest.clearAllMocks();
    mockStudentRepo.findById.mockResolvedValue({ id: 'student-1', behaviorPoints: 2 });
    mockStudentRepo.update.mockResolvedValue(undefined);
    mockAuditLog.mockResolvedValue(undefined);
    mockPublish.mockResolvedValue(undefined);
    mockInvalidateCache.mockResolvedValue(undefined);
    repo = {
      findById: jest.fn().mockResolvedValue({
        id: 'log-1', studentId: 'student-1', points: 1, reason: 'Helped a classmate',
      }),
      delete: jest.fn().mockResolvedValue(undefined),
    };
    service = new BehaviorService(repo);
  });

  test('deletes the log and reverses its points from the student total', async () => {
    await service.deleteBehaviorLog('log-1', tenantId, userId);

    expect(repo.findById).toHaveBeenCalledWith('log-1', tenantId);
    expect(repo.delete).toHaveBeenCalledWith('log-1', tenantId);
    expect(mockStudentRepo.update).toHaveBeenCalledWith('student-1', { behaviorPoints: 1 }, tenantId);
    expect(mockAuditLog).toHaveBeenCalledTimes(1);
    expect(mockAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'behavior.deleted', entityId: 'log-1', entityType: 'behavior_log' }),
    );
    expect(mockPublish).toHaveBeenCalledTimes(1);
    expect(mockPublish).toHaveBeenCalledWith(
      EVENTS.BEHAVIOR_DELETED,
      expect.objectContaining({ logId: 'log-1', studentId: 'student-1' }),
      tenantId,
    );
    expect(mockInvalidateCache).toHaveBeenCalledWith(`behavior:${tenantId}:student-1`);
  });

  test('a negative-point log restores the deducted point', async () => {
    repo.findById.mockResolvedValue({
      id: 'log-2', studentId: 'student-1', points: -1, reason: 'Late',
    });

    await service.deleteBehaviorLog('log-2', tenantId, userId);

    // Subtracting -1 adds the point back: 2 - (-1) = 3.
    expect(mockStudentRepo.update).toHaveBeenCalledWith('student-1', { behaviorPoints: 3 }, tenantId);
    expect(repo.delete).toHaveBeenCalledWith('log-2', tenantId);
  });

  test('throws when the log does not exist and deletes nothing', async () => {
    repo.findById.mockResolvedValue(null);

    await expect(service.deleteBehaviorLog('missing', tenantId, userId)).rejects.toThrow('not found');
    expect(repo.delete).not.toHaveBeenCalled();
    expect(mockStudentRepo.update).not.toHaveBeenCalled();
    expect(mockAuditLog).not.toHaveBeenCalled();
    expect(mockPublish).not.toHaveBeenCalled();
  });

  test('still deletes the log when the student record is gone', async () => {
    mockStudentRepo.findById.mockResolvedValue(null);

    await service.deleteBehaviorLog('log-1', tenantId, userId);

    expect(repo.delete).toHaveBeenCalledWith('log-1', tenantId);
    expect(mockStudentRepo.update).not.toHaveBeenCalled();
    expect(mockAuditLog).toHaveBeenCalledTimes(1);
    expect(mockPublish).toHaveBeenCalledTimes(1);
  });
});
