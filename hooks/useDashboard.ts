// hooks/useDashboard.ts
import { useQuery } from "@tanstack/react-query";
import apiClient from "@/lib/api/client";
import { safeObject, safeArray } from "@/lib/api/safeResponse";
import { QueryKeys } from "@/lib/api/queryKeys";
import { useAuth } from "@/context/AuthContext";

// 🔄 Fetch Dashboard Metrics
// N34: dashboard counts are live operational data — never paint a stale
// snapshot. The global QueryClient defaults (staleTime 5 min, gcTime
// 30 min, refetchOnMount: false) let the Dashboard show a minutes-old
// roster on first load and the current roster only on a later load, which
// is exactly the 3 Dec audit's "first load A 15 / C 14, later loads
// A 14 / C 15" flip while the roster was being mutated that morning.
// This query always refetches on mount and keeps no cache.
export const useDashboardMetrics = () => {
  const { user } = useAuth();
  const tenantId = user?.tenantId || "unknown";
  // Tenant-timezone today (Asia/Karachi), not the UTC date: between
  // 00:00–05:00 PKT the UTC date is still yesterday, which shifted
  // "today" attendance and the On Leave count a day back.
  const clientDate = typeof window !== "undefined"
    ? new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Karachi", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date())
    : "";

  return useQuery({
    queryKey: [...QueryKeys.dashboard(tenantId), clientDate],
    queryFn: async () => {
      const url = clientDate ? `/dashboard?date=${clientDate}` : "/dashboard";
      const res = await apiClient.get(url);
      return safeObject(res);
    },
    enabled: !!tenantId && tenantId !== "unknown",
    staleTime: 0,
    gcTime: 0,
    refetchOnMount: "always",
  });
};

// ⚠️ Fetch At-Risk Students
export const useRiskStudents = () => {
  const { user } = useAuth();
  const tenantId = user?.tenantId || "unknown";

  return useQuery({
    queryKey: ["students", tenantId, "risk"],
    queryFn: async () => {
      const res = await apiClient.get("/students/risk");
      return safeArray(res);
    },
    enabled: !!tenantId && tenantId !== "unknown",
  });
};
