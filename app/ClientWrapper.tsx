"use client";

import { useState } from "react";
import { QueryClient, QueryClientProvider, MutationCache } from "@tanstack/react-query";
import { AuthProvider } from "@/context/AuthContext";
import { ToastProvider } from "@/components/ToastProvider"; // 🚀 Toast Provider Import

export default function ClientWrapper({ children }: { children: React.ReactNode }) {
  // 🚀 FIX: TanStack Query کے کلائنٹ کو انیشلائز (Initialize) کیا گیا ہے
  const [queryClient] = useState(() => {
    const client = new QueryClient({
      // Audit 30 Dec 2026: mutations invalidated only their own query
      // key, so totals/lists derived from other keys stayed stale
      // (deleted items remained, dashboard/config totals lagged).
      // Every successful mutation now invalidates all active queries;
      // inactive ones refetch on next mount.
      mutationCache: new MutationCache({
        onSuccess: () => {
          void client.invalidateQueries();
        },
      }),
      defaultOptions: {
        queries: {
          staleTime: 10 * 1000,
          refetchOnWindowFocus: true,
        },
      },
    });
    return client;
  });

  return (
    // 🚀 FIX: پوری ایپ کو QueryClientProvider میں لپیٹ دیا گیا ہے
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        {/* 🚀 Toast Provider لپیٹ دیا گیا ہے */}
        <ToastProvider>
          {children}
        </ToastProvider>
      </AuthProvider>
    </QueryClientProvider>
  );
}
