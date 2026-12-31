// app/(protected)/providers/ConfigurationProvider.tsx
"use client";

import React, { createContext, useContext, ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import apiClient from "@/lib/api/client";
import { SchoolConfigurationViewModel } from "@/types/viewmodels/school-configuration.viewmodel";
import { useAuth } from "@/context/AuthContext";

interface ConfigContextType {
  config: SchoolConfigurationViewModel | null; // 🚀 FIX: Changed Type to ViewModel
  history: any[];
  isLoading: boolean;
  error: Error | null;
}

const ConfigurationContext = createContext<ConfigContextType>({
  config: null,
  history: [],
  isLoading: true,
  error: null,
});

export function ConfigurationProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const { data, isLoading, error } = useQuery({
    // Item D: scope the cache to the signed-in identity — an unscoped
    // key let one account's configuration (or 403) serve the next
    // account signed in on the same browser.
    queryKey: ["enterprise-runtime-config", user?.uid ?? null, user?.tenantId ?? null],
    queryFn: async () => {
      const res = await apiClient.get("/settings/school-configuration");
      const payload = res.data?.data ?? res.data;
      return {
        configuration: payload?.configuration as SchoolConfigurationViewModel | undefined,
        history: payload?.history || []
      };
    },
    staleTime: 0, // totals must reflect the latest mutation (30 Dec audit)
    retry: 1,
  });

  return (
    <ConfigurationContext.Provider value={{ 
      config: data?.configuration || null, 
      history: data?.history || [], 
      isLoading, 
      error: error as Error | null
    }}>
      {children}
    </ConfigurationContext.Provider>
  );
}

export const useConfiguration = () => useContext(ConfigurationContext);
