// services/menu.service.ts
import { normalizeMenuRole, resolveMenuForUser } from "@/lib/config/menu.config"; 
import type { Permission } from "@/lib/auth/permissions";
import { MenuRepository } from "@/repositories/menu.repository";
import type { IMenuService } from "@/interfaces/IMenuService";

export class MenuService implements IMenuService {
  private menuRepo: MenuRepository;

  constructor(menuRepo = new MenuRepository()) {
    this.menuRepo = menuRepo;
  }

  async getMenuForUser(
    role: string,
    permissions?: Permission[],
    disabledFeatures?: string[]
  ): Promise<any[]> {
    // F3: an absent/unknown role must NEVER be silently coerced — the old
    // code defaulted a missing role to superAdmin (full menu), while the
    // protected layout defaulted the same identity to "teacher"
    // (restricted menu). Both paths now share resolveMenuForUser:
    // unresolved identity yields no menu at all.
    const normalizedRole = normalizeMenuRole(role);
    if (!normalizedRole) {
      return [];
    }

    const featureFlags: Record<string, boolean> = {};
    if (disabledFeatures && disabledFeatures.length > 0) {
      disabledFeatures.forEach(f => featureFlags[f] = false);
    }

    // disabledFeatures is an explicit, caller-supplied list, so the flags
    // are fully resolved here (featureFlagsLoaded: true by construction).
    const resolved = resolveMenuForUser({
      role: normalizedRole,
      permissions: permissions as string[] | undefined,
      featureFlags,
      featureFlagsLoaded: true,
    });
    return resolved.status === "ready" ? resolved.groups : [];
  }

  async getMenu(tenantId: string): Promise<any[]> {
    const raw = await this.menuRepo.getMenu(tenantId);
    let items = (Array.isArray(raw) && raw.length > 0) ? [...raw] : [];
    if (items.length > 0 && !items.some((i: any) => i.id === "payroll" || i.path === "/payroll")) {
      const staffIdx = items.findIndex((i: any) => i.id === "staff" || i.path === "/staff");
      const payrollItem = { id: "payroll", label: "Payroll", path: "/payroll" };
      if (staffIdx >= 0) {
        items.splice(staffIdx + 1, 0, payrollItem);
      } else {
        items.push(payrollItem);
      }
    }
    return items;
  }

  async saveMenu(tenantId: string, menuItems: any[]): Promise<void> {
    return this.menuRepo.saveMenu(tenantId, menuItems);
  }
}

export const menuService = new MenuService();
