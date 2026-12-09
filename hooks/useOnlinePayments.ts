// hooks/useOnlinePayments.ts
// Online fee payments (feature #3): parent pay initiation + receipts,
// admin payment config / transactions / instalment plans.
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import apiClient from "@/lib/api/client";
import { safeArray, safeObject } from "@/lib/api/safeResponse";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/components/ToastProvider";

// ---- Parent ----

export const usePaymentGatewayConfig = () => {
  const { user } = useAuth();
  const tenantId = user?.tenantId || "unknown";
  return useQuery({
    queryKey: ["payments", tenantId, "gateway-config"],
    queryFn: async () => safeObject(await apiClient.get("/parents/payments/config")),
    enabled: !!tenantId && tenantId !== "unknown" && user?.role === "parent",
  });
};

export const useParentPayments = (studentId?: string) => {
  const { user } = useAuth();
  const tenantId = user?.tenantId || "unknown";
  return useQuery({
    queryKey: ["parents", tenantId, "payments", studentId || "all"],
    queryFn: async () => {
      const qs = studentId ? `?studentId=${studentId}` : "";
      return safeArray(await apiClient.get(`/parents/fees/payments${qs}`));
    },
    enabled: !!tenantId && tenantId !== "unknown" && user?.role === "parent",
  });
};

export const useParentPlans = (feeId?: string) => {
  const { user } = useAuth();
  const tenantId = user?.tenantId || "unknown";
  return useQuery({
    queryKey: ["parents", tenantId, "plans", feeId || "all"],
    queryFn: async () => {
      const qs = feeId ? `?feeId=${feeId}` : "";
      return safeArray(await apiClient.get(`/parents/fees/plans${qs}`));
    },
    enabled: !!tenantId && tenantId !== "unknown" && user?.role === "parent",
  });
};

export const useInitiateFeePayment = () => {
  const { showToast } = useToast();
  return useMutation({
    mutationFn: async (body: { feeId: string; gateway: "jazzcash" | "easypaisa"; instalmentId?: string }) =>
      (await apiClient.post("/parents/fees/pay", body)).data?.data,
    onError: (err: any) => {
      const message = err?.response?.data?.message || err?.response?.data?.error || "Could not start the payment.";
      showToast(message, "error");
    },
  });
};

// ---- Admin ----

export const useAdminPaymentConfig = () => {
  const { user } = useAuth();
  const tenantId = user?.tenantId || "unknown";
  return useQuery({
    queryKey: ["admin", tenantId, "payment-config"],
    queryFn: async () => safeObject(await apiClient.get("/admin/payments/config")),
    enabled: !!tenantId && tenantId !== "unknown",
  });
};

export const useUpdatePaymentConfig = () => {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const tenantId = user?.tenantId || "unknown";
  const { showToast } = useToast();
  return useMutation({
    mutationFn: async (patch: Record<string, boolean>) =>
      (await apiClient.put("/admin/payments/config", patch)).data?.data,
    onSuccess: async () => {
      showToast("Payment settings saved.", "success");
      await queryClient.invalidateQueries({ queryKey: ["admin", tenantId, "payment-config"] });
    },
    onError: (err: any) => {
      showToast(err?.response?.data?.message || "Failed to save payment settings.", "error");
    },
  });
};

export const useAdminTransactions = () => {
  const { user } = useAuth();
  const tenantId = user?.tenantId || "unknown";
  return useQuery({
    queryKey: ["admin", tenantId, "payment-transactions"],
    queryFn: async () => safeArray(safeObject(await apiClient.get("/admin/payments/transactions"))?.transactions),
    enabled: !!tenantId && tenantId !== "unknown",
  });
};

export const useAdminPlans = () => {
  const { user } = useAuth();
  const tenantId = user?.tenantId || "unknown";
  return useQuery({
    queryKey: ["admin", tenantId, "payment-plans"],
    queryFn: async () => safeArray(safeObject(await apiClient.get("/admin/payments/plans"))?.plans),
    enabled: !!tenantId && tenantId !== "unknown",
  });
};

export const useCreatePlan = () => {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const tenantId = user?.tenantId || "unknown";
  const { showToast } = useToast();
  return useMutation({
    mutationFn: async (body: { feeId: string; instalmentCount: number; firstDueDate: string }) =>
      (await apiClient.post("/admin/payments/plans", body)).data?.data,
    onSuccess: async () => {
      showToast("Instalment plan created.", "success");
      await queryClient.invalidateQueries({ queryKey: ["admin", tenantId, "payment-plans"] });
    },
    onError: (err: any) => {
      showToast(err?.response?.data?.message || "Failed to create the plan.", "error");
    },
  });
};
