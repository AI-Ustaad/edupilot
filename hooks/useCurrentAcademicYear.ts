// hooks/useCurrentAcademicYear.ts
// T2: the single client-side source of truth for the tenant's current academic
// year. Pages must use this hook for display and for save payloads — never a
// hardcoded year string. While loading, pages show a skeleton / wait; they
// must not fall back to a literal year.
import { useQuery } from "@tanstack/react-query";
import apiClient from "@/lib/api/client";
import { safeObject } from "@/lib/api/safeResponse";
import { useAuth } from "@/context/AuthContext";

export interface CurrentAcademicYear {
  id: string | null;
  name: string;
  startDate: string;
  endDate: string;
  source: "record" | "derived";
}

export const useCurrentAcademicYear = () => {
  const { user } = useAuth();
  const tenantId = user?.tenantId || "unknown";
  const query = useQuery({
    queryKey: ["currentAcademicYear", tenantId],
    queryFn: async () => safeObject<CurrentAcademicYear>(await apiClient.get("/academic-year/current")),
    enabled: !!tenantId && tenantId !== "unknown",
    staleTime: 60_000,
  });
  return {
    academicYear: (query.data ?? null) as CurrentAcademicYear | null,
    isLoading: query.isLoading,
  };
};
