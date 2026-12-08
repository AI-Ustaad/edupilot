"use client";
import React, { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Mail, Send, Loader2, AlertCircle } from "lucide-react";
import RequirePermission from "@/components/RequirePermission";
import { PERMISSIONS } from "@/lib/auth/permissions";
import apiClient from "@/lib/api/client";
import { safeArray, safeObject } from "@/lib/api/safeResponse";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/components/ToastProvider";
import { TableSkeleton } from "@/components/Skeletons";

// Parent email alerts (feature #2): delivery log + admin test action.
// Absence, fee-due and results alerts are sent by email to the parent's
// address (portal parent doc first, then the student record's guardian
// email). Every attempt lands in the log below — sent, failed or no-email
// — so a failed send is never silent. The test action sends ONLY to the
// address typed here, never to real parents.
const TYPE_LABELS: Record<string, string> = {
  absence: "Absence",
  "fee-due": "Fee Due",
  results: "Results",
  test: "Test",
};

const STATUS_STYLES: Record<string, string> = {
  sent: "bg-green-100 text-green-800",
  failed: "bg-red-100 text-red-800",
  "no-email": "bg-amber-100 text-amber-800",
};

export default function EmailAlertsPage() {
  const { user } = useAuth();
  const tenantId = user?.tenantId || "unknown";
  const queryClient = useQueryClient();
  const { showToast } = useToast();
  const [testEmail, setTestEmail] = useState("");
  const [testError, setTestError] = useState("");

  const { data, isLoading, isError } = useQuery({
    queryKey: ["alert-deliveries", tenantId],
    queryFn: async () => safeObject(await apiClient.get("/admin/alerts")),
  });
  const deliveries: any[] = safeArray((data as any)?.deliveries);

  const testMutation = useMutation({
    mutationFn: async (to: string) => apiClient.post("/admin/alerts/test", { to }),
    onSuccess: async () => {
      setTestError("");
      showToast("Test alert sent. Check the inbox and the log below.", "success");
      await queryClient.invalidateQueries({ queryKey: ["alert-deliveries", tenantId] });
    },
    onError: (err: any) => {
      const message =
        err?.response?.data?.message || err?.response?.data?.error || "Failed to send the test alert.";
      setTestError(message);
      showToast(message, "error");
    },
  });

  return (
    <RequirePermission permissions={[PERMISSIONS.alerts.view]}>
      <div className="p-6 space-y-6">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <Mail size={24} /> Email Alerts
          </h1>
          <p className="text-sm text-gray-600 mt-1">
            Absence, fee-due and results alerts sent to parents by email. Every attempt is logged below —
            sent, failed, or no email on file. WhatsApp and SMS are not part of this feature.
          </p>
        </div>

        <div className="bg-white rounded-lg shadow p-4 space-y-3">
          <h2 className="font-semibold">Send test alert</h2>
          <p className="text-sm text-gray-600">
            Sends a test email only to the address you type — never to real parents. Use it to confirm
            delivery to a real inbox. If it fails with “Email service not configured”, the Resend key
            (RESEND_API_KEY) is missing in the production environment.
          </p>
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="email"
              value={testEmail}
              onChange={(e) => setTestEmail(e.target.value)}
              placeholder="you@example.com"
              className="flex-1 border rounded px-3 py-2 text-sm"
            />
            <button
              onClick={() => testMutation.mutate(testEmail.trim())}
              disabled={testMutation.isPending || !testEmail.trim()}
              className="bg-blue-600 text-white px-4 py-2 rounded text-sm font-semibold disabled:opacity-50 flex items-center gap-2"
            >
              {testMutation.isPending ? <Loader2 size={15} className="animate-spin" /> : <Send size={15} />}
              Send test alert
            </button>
          </div>
          {testError && (
            <p className="text-sm text-red-700 flex items-center gap-1">
              <AlertCircle size={14} /> {testError}
            </p>
          )}
        </div>

        <div className="bg-white rounded-lg shadow p-4">
          <h2 className="font-semibold mb-3">Delivery log</h2>
          {isLoading ? (
            <TableSkeleton />
          ) : isError ? (
            <p className="text-sm text-red-700">Failed to load the delivery log.</p>
          ) : deliveries.length === 0 ? (
            <p className="text-sm text-gray-600">
              No alerts sent yet. Mark a student absent, publish results, or send a test alert above.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left border-b">
                    <th className="py-2 pr-2">Date</th>
                    <th className="py-2 pr-2">Type</th>
                    <th className="py-2 pr-2">Student</th>
                    <th className="py-2 pr-2">Parent email</th>
                    <th className="py-2 pr-2">Status</th>
                    <th className="py-2">Detail</th>
                  </tr>
                </thead>
                <tbody>
                  {deliveries.map((d: any) => (
                    <tr key={d.id} className="border-b last:border-0">
                      <td className="py-2 pr-2 whitespace-nowrap">
                        {d.createdAt ? new Date(d.createdAt).toLocaleString() : "—"}
                      </td>
                      <td className="py-2 pr-2">{TYPE_LABELS[d.type] || d.type || "—"}</td>
                      <td className="py-2 pr-2">{d.studentName || "—"}</td>
                      <td className="py-2 pr-2">{d.parentEmail || "—"}</td>
                      <td className="py-2 pr-2">
                        <span className={`px-2 py-0.5 rounded-full text-xs font-semibold ${STATUS_STYLES[d.status] || "bg-gray-100 text-gray-800"}`}>
                          {d.status || "—"}
                        </span>
                      </td>
                      <td className="py-2 text-xs text-gray-600 break-all">
                        {d.status === "failed" ? d.error || "Send failed" : d.providerMessageId || "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </RequirePermission>
  );
}
