export const dynamic = 'force-dynamic';
import { withAuth, withTenant, withErrorHandler } from "@/route-helpers";
import { withPermission } from "@/lib/auth/rbac";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { createSuccessResponse } from "@/lib/api/response";
import { MenuService } from "@/services/menu.service";
import { flattenMenuGroups } from "@/lib/config/menu.config";
import type { TenantContext } from "@/types/api";

const menuService = new MenuService();

// F3: the fallback menu is derived from the canonical menu definition
// (ALL_MENU_GROUPS) so it can never drift from the live sidebar again.
// Previously this was a hand-maintained 16-item copy (duplicated again in
// the Menu Manager page) that disagreed with the sidebar.
export const DEFAULT_CANONICAL_MENU = flattenMenuGroups();

export const GET = withErrorHandler(
  withAuth(
    withTenant(async (req: Request, { tenantId }: TenantContext) => {
      const menu = await menuService.getMenu(tenantId);
      const items = (Array.isArray(menu) && menu.length > 0) ? menu : DEFAULT_CANONICAL_MENU;
      return createSuccessResponse({ items });
    })
  )
);

export const POST = withErrorHandler(
  withAuth(
    withTenant(
      withPermission(PERMISSIONS.settings.manage)(async (req: Request, { tenantId }: TenantContext) => {
        const body = await req.json();
        const items = Array.isArray(body) ? body : (body.items || []);
        await menuService.saveMenu(tenantId, items);
        return createSuccessResponse(null, { message: "Menu saved successfully" });
      })
    )
  )
);
