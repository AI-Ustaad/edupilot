import { ROLE_PERMISSIONS } from '@/lib/auth/roles';
import { hasAnyPermission } from '@/lib/auth/client-rbac';

describe('ROLE_PERMISSIONS', () => {
  // B11 rework (27 Nov): PR #20 gated POST /api/v1/syllabus on
  // PERMISSIONS.syllabus.create, but no role held any syllabus.* permission,
  // so even ADMIN got 403 "Forbidden: Insufficient permissions" on save.
  // The permission check must pass for the admin role (and its aliases).
  test.each(['admin', 'schoolAdmin', 'superAdmin', 'super_admin'])(
    '%s can create syllabus material (B11 rework)',
    (role) => {
      expect(ROLE_PERMISSIONS[role]).toContain('syllabus.view');
      expect(ROLE_PERMISSIONS[role]).toContain('syllabus.create');
      expect(ROLE_PERMISSIONS[role]).toContain('syllabus.update');
      expect(ROLE_PERMISSIONS[role]).toContain('syllabus.delete');
      expect(hasAnyPermission(role, ['syllabus.create'])).toBe(true);
      // 6 Dec audit: the syllabus delete button "did nothing" live. The
      // DELETE route's syllabus.delete gate must pass for admin — a
      // regression here would silently 403 every delete.
      expect(hasAnyPermission(role, ['syllabus.delete'])).toBe(true);
    }
  );
  test.each(['schoolAdmin', 'superAdmin', 'super_admin'])('%s receives the canonical administrator permissions', (role) => {
    expect(ROLE_PERMISSIONS[role]).toEqual(ROLE_PERMISSIONS.admin);
    expect(ROLE_PERMISSIONS[role]).toContain('settings.manage');
    expect(ROLE_PERMISSIONS[role]).toContain('settings.update');
    expect(ROLE_PERMISSIONS[role]).toContain('settings.view');
    expect(ROLE_PERMISSIONS[role]).toContain('students.delete');
  });

  test.each(['teacher', 'student', 'parent', 'accountant'])('%s does NOT receive school configuration update permissions', (role) => {
    expect(ROLE_PERMISSIONS[role]).not.toContain('settings.update');
    expect(ROLE_PERMISSIONS[role]).not.toContain('settings.manage');
  });

  // Fee-ledger archive button (Dec 2026): the ledger gates its Trash2 action
  // on PERMISSIONS.fees.manage, but no role held fees.manage, so the button
  // never rendered for anyone — not even Super Admin — and pending rows
  // could not be archived (same bug class as B11/syllabus above). The
  // permission must be held by the admin role (and its aliases).
  test.each(['admin', 'schoolAdmin', 'superAdmin', 'super_admin'])(
    '%s can archive fee records (fees.manage)',
    (role) => {
      expect(ROLE_PERMISSIONS[role]).toContain('fees.manage');
      expect(ROLE_PERMISSIONS[role]).toContain('fees.delete');
      expect(hasAnyPermission(role, ['fees.manage'])).toBe(true);
    }
  );

  test.each(['teacher', 'student', 'parent', 'accountant'])('%s does NOT receive fee archive permission', (role) => {
    expect(ROLE_PERMISSIONS[role]).not.toContain('fees.manage');
  });

  // Delete-buttons fix (Dec 2026): the Parents page's useDeleteParent hook
  // called DELETE /api/v1/admin/parents/[id], but no route existed and no
  // role held parents.delete, so portal accounts could never be removed.
  // The permission must be held by the admin role (and its aliases).
  test.each(['admin', 'schoolAdmin', 'superAdmin', 'super_admin'])(
    '%s can delete parent portal accounts (parents.delete)',
    (role) => {
      expect(ROLE_PERMISSIONS[role]).toContain('parents.delete');
      expect(hasAnyPermission(role, ['parents.delete'])).toBe(true);
    }
  );

  test.each(['teacher', 'student', 'parent', 'accountant'])('%s does NOT receive parent delete permission', (role) => {
    expect(ROLE_PERMISSIONS[role]).not.toContain('parents.delete');
  });

  // Delete-buttons fix (Dec 2026): behavior logs had no delete path at all
  // — no service method, no route, no button — and no role held
  // behavior.delete. Admin and teacher (who record behavior) must hold it.
  test.each(['admin', 'schoolAdmin', 'superAdmin', 'super_admin', 'teacher'])(
    '%s can delete behavior entries (behavior.delete)',
    (role) => {
      expect(ROLE_PERMISSIONS[role]).toContain('behavior.delete');
      expect(hasAnyPermission(role, ['behavior.delete'])).toBe(true);
    }
  );

  test.each(['student', 'parent', 'accountant'])('%s does NOT receive behavior delete permission', (role) => {
    expect(ROLE_PERMISSIONS[role]).not.toContain('behavior.delete');
  });

  // Adjustment Periods (Dec 2026): the Adjustments page and its API routes
  // gate on adjustments.view / adjustments.manage. Admin (and its aliases)
  // must hold them, or the feature 403s for everyone (same bug class as
  // B11/syllabus and parents.delete).
  test.each(['admin', 'schoolAdmin', 'superAdmin', 'super_admin'])(
    '%s can view and manage adjustment periods (adjustments.view / adjustments.manage)',
    (role) => {
      expect(ROLE_PERMISSIONS[role]).toContain('adjustments.view');
      expect(ROLE_PERMISSIONS[role]).toContain('adjustments.manage');
      expect(hasAnyPermission(role, ['adjustments.view'])).toBe(true);
    }
  );

  test.each(['teacher', 'student', 'parent', 'accountant'])('%s does NOT receive adjustment permissions', (role) => {
    expect(ROLE_PERMISSIONS[role]).not.toContain('adjustments.view');
    expect(ROLE_PERMISSIONS[role]).not.toContain('adjustments.manage');
  });
});
