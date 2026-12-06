// hooks/useAnalytics.ts
import { useQuery } from "@tanstack/react-query";
import apiClient from "@/lib/api/client";
import { safeObject, safeArray } from "@/lib/api/safeResponse";
import { QueryKeys } from "@/lib/api/queryKeys";
import { useAuth } from "@/context/AuthContext";

// 🔄 Fetch Super Admin Tenants List
export const useTenants = () => {
  return useQuery({
    queryKey: ["tenants"],
    queryFn: async () => {
      const res = await apiClient.get("/super-admin/tenants");
      return safeArray(res);
    },
  });
};

// 🔄 Fetch Analytics Data for a specific Tenant (or Global)
export const useAnalytics = (tenantId?: string, startDate?: string, endDate?: string, month?: string) => {
  const { user } = useAuth();
  const currentTenantId = tenantId || user?.tenantId || "unknown";

  return useQuery({
    queryKey: [QueryKeys.analytics(currentTenantId), { startDate, endDate, month }],
    queryFn: async () => {
      const params: any = {};
      if (startDate) params.startDate = startDate;
      if (endDate) params.endDate = endDate;
      // B28 follow-up — the raw selection ("" = Global) decides the
      // route's shape: a selected tenant returns that tenant's flat
      // month-scoped analytics, Global returns the all-schools
      // aggregate. Never substitute the user's own tenant here — that
      // would silently turn Global into one school.
      if (tenantId) params.tenantId = tenantId;
      if (month) params.month = month;
      
      const res = await apiClient.get("/super-admin/analytics", { params });
      return safeObject(res);
    },
    enabled: !!currentTenantId,
  });
};
