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
import { formatDateTime } from "@/lib/utils/format-date-time";

// Parent email alerts (feature #2): per-type email toggles, delivery log
// + admin test action. Absence, fee-due, results and payment-receipt
// alerts are sent by email to the parent's address (portal parent doc
// first, then the student record's guardian email) unless that type's
// toggle below is off. Every attempt lands in the log below — sent,
// failed, no-email or disabled — so a suppressed/failed send is never
// silent. The test action sends ONLY to the address typed here, never to
// real parents, and is not affected by the toggles.
const TYPE_LABELS: Record<string, string> = {
  absence: "Absence",
  "fee-due": "Fee Due",
  results: "Results",
  "payment-receipt": "Payment Received",
  test: "Test",
};

const STATUS_STYLES: Record<string, string> = {
  sent: "bg-green-100 text-green-800",
  failed: "bg-red-100 text-red-800",
  "no-email": "bg-amber-100 text-amber-800",
  disabled: "bg-gray-200 text-gray-700",
};

// The toggleable types are exactly the parent alert types the codebase
// defines (the admin test alert is excluded on purpose).
const TOGGLE_TYPES: { type: string; label: string; description: string }[] = [
  { type: "absence", label: "Absence", description: "Email the parent when a student is marked absent." },
  { type: "fee-due", label: "Fee Due", description: "Fee-due and instalment-due reminder emails." },
  { type: "results", label: "Results Published", description: "Email the parent when exam results are published." },
  { type: "payment-receipt", label: "Payment Received", description: "Email receipt after an online fee payment." },
];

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
  const toggles: Record<string, boolean> = safeObject((data as any)?.emailAlertToggles);

  const toggleMutation = useMutation({
    mutationFn: async ({ type, enabled }: { type: string; enabled: boolean }) =>
      apiClient.put("/admin/alerts", { toggles: { [type]: enabled } }),
    onSuccess: async (_res, { type, enabled }) => {
      showToast(
        `${TYPE_LABELS[type] || type} email alerts ${enabled ? "enabled" : "disabled"}.`,
        "success"
      );
      await queryClient.invalidateQueries({ queryKey: ["alert-deliveries", tenantId] });
    },
    onError: (err: any) => {
      const message =
        err?.response?.data?.message || err?.response?.data?.error || "Failed to update the email alert setting.";
      showToast(message, "error");
    },
  });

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
            Absence, fee-due, results and payment-received alerts sent to parents by email. Every attempt
            is logged below — sent, failed, no email on file, or disabled. WhatsApp and SMS are not part
            of this feature.
          </p>
        </div>

        {/* Gap point 3: domain-verification checklist (owner step). */}
        <div className="bg-amber-50 border border-amber-200 rounded-lg p-4 space-y-2">
          <h2 className="font-semibold text-amber-900">Domain verification checklist (owner step)</h2>
          <ol className="list-decimal ml-6 text-sm text-amber-900 space-y-1">
            <li>Own a domain (e.g. yourschool.edu.pk) — a *.vercel.app address can never be verified.</li>
            <li>Resend → Domains → Add domain → add the DKIM/SPF DNS records shown.</li>
            <li>Wait until Resend shows the domain as Verified.</li>
            <li>Vercel env: RESEND_FROM_EMAIL=EduPilot &lt;noreply@yourdomain&gt; + RESEND_API_KEY from the same Resend account, then redeploy.</li>
            <li>Use the test send on this page — the delivery log must show &quot;sent&quot;.</li>
          </ol>
        </div>

        <div className="bg-white rounded-lg shadow p-4 space-y-3">
          <h2 className="font-semibold">Email alert types</h2>
          <p className="text-sm text-gray-600">
            Choose which alert types send email to parents. Turning a type off stops its emails only —
            parents still see the alert in the portal, and the attempt is logged as “disabled” below.
            The test alert below always works.
          </p>
          {isLoading ? (
            <TableSkeleton />
          ) : isError ? (
            <p className="text-sm text-red-700">Failed to load the email alert settings.</p>
          ) : (
            <ul className="divide-y">
              {TOGGLE_TYPES.map(({ type, label, description }) => {
                const enabled = toggles[type] !== false;
                return (
                  <li key={type} className="py-3 flex items-center justify-between gap-4">
                    <div>
                      <p className="text-sm font-medium">{label}</p>
                      <p className="text-sm text-gray-600">{description}</p>
                    </div>
                    <label className="flex items-center gap-2 text-sm shrink-0">
                      <span className={enabled ? "text-green-700 font-semibold" : "text-gray-500"}>
                        {enabled ? "On" : "Off"}
                      </span>
                      <input
                        type="checkbox"
                        role="switch"
                        aria-label={`${label} email alerts`}
                        checked={enabled}
                        disabled={toggleMutation.isPending}
                        onChange={(e) => toggleMutation.mutate({ type, enabled: e.target.checked })}
                        className="h-5 w-5 accent-blue-600 disabled:opacity-50"
                      />
                    </label>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="bg-white rounded-lg shadow p-4 space-y-3">
          <h2 className="font-semibold">Send test alert</h2>
          <p className="text-sm text-gray-600">
            Sends a test email only to the address you type — never to real parents. Use it to confirm
            delivery to a real inbox. If it fails with “Email service not configured”, the Resend key
            (RESEND_API_KEY) is missing in the production environment. If it fails with “domain is not
            verified”, verify the sender domain in Resend or set RESEND_FROM_EMAIL to an address on a
            verified domain.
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
                        {formatDateTime(d.createdAt)}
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
                        {d.status === "failed" || d.status === "disabled"
                          ? d.error || (d.status === "disabled" ? "Email disabled for this type" : "Send failed")
                          : d.providerMessageId || "—"}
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
