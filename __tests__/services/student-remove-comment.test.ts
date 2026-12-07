// Delete-buttons fix (Dec 2026): StudentService.removeComment must drop
// exactly the named report comment from student.comments and write the
// rest back whole, and must write nothing when the student or the comment
// does not exist.
import { StudentService } from '@/services/StudentService';

const tenantId = 'test-tenant';
const userId = 'teacher-1';

const keepComment = {
  id: 'c-keep',
  comment: 'Good progress this term.',
  commentedBy: 'teacher-1',
  commentedAt: '2026-12-03T10:00:00.000Z',
  type: 'comment',
};
const dropComment = {
  id: 'c-drop',
  comment: 'TEST — Report comment audit 3 Dec',
  commentedBy: 'teacher-1',
  commentedAt: '2026-12-03T11:00:00.000Z',
  type: 'comment',
};

function studentDoc(comments: any[]) {
  return {
    id: 'student-1',
    fullName: 'Ahmed Shah',
    classGrade: 'Class 1',
    section: 'A',
    rollNumber: 1,
    gender: 'Male',
    status: 'Active',
    comments,
  };
}

describe('StudentService.removeComment — delete-buttons fix (Dec 2026)', () => {
  let repo: any;
  let service: StudentService;

  beforeEach(() => {
    jest.clearAllMocks();
    repo = {
      findById: jest.fn(),
      update: jest.fn().mockResolvedValue(undefined),
    };
    service = new StudentService(repo as any);
  });

  test('removes only the named comment and writes the rest back', async () => {
    repo.findById.mockResolvedValue(studentDoc([keepComment, dropComment]));

    await service.removeComment(tenantId, 'student-1', 'c-drop', userId);

    expect(repo.findById).toHaveBeenCalledWith('student-1', tenantId);
    expect(repo.update).toHaveBeenCalledTimes(1);
    const [id, patch, t] = repo.update.mock.calls[0];
    expect(id).toBe('student-1');
    expect(t).toBe(tenantId);
    expect(patch.comments).toEqual([keepComment]);
    expect(patch.updatedBy).toBe(userId);
    expect(patch.updatedAt).toBeInstanceOf(Date);
  });

  test('throws and writes nothing when the comment id is not on the student', async () => {
    repo.findById.mockResolvedValue(studentDoc([keepComment]));

    await expect(service.removeComment(tenantId, 'student-1', 'c-nope', userId)).rejects.toThrow(
      'not found',
    );
    expect(repo.update).not.toHaveBeenCalled();
  });

  test('throws and writes nothing when the student does not exist', async () => {
    repo.findById.mockResolvedValue(null);

    await expect(service.removeComment(tenantId, 'student-1', 'c-drop', userId)).rejects.toThrow(
      'not found',
    );
    expect(repo.update).not.toHaveBeenCalled();
  });
});
