"use client";
import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { CreditCard, Loader2, AlertCircle, CheckCircle2, XCircle, Receipt, CalendarClock } from "lucide-react";
import RequirePermission from "@/components/RequirePermission";
import { PERMISSIONS } from "@/lib/auth/permissions";
import apiClient from "@/lib/api/client";
import { safeArray } from "@/lib/api/safeResponse";
import { useAuth } from "@/context/AuthContext";
import { TableSkeleton } from "@/components/Skeletons";
import {
  useAdminPaymentConfig,
  useUpdatePaymentConfig,
  useAdminTransactions,
  useAdminPlans,
  useCreatePlan,
} from "@/hooks/useOnlinePayments";

// Online fee payments (feature #3) — admin page.
// 1. Gateway toggles + env status: each gateway shows Configured / Missing
//    (missing env var NAMES only — secret values are never read or shown).
//    Credentials live in Vercel env vars; they cannot be set from here.
// 2. Instalment plan management: create a plan for an unpaid fee, list plans.
// 3. Transactions log: every online payment attempt with its status.

const STATUS_STYLES: Record<string, string> = {
  initiated: "bg-gray-100 text-gray-700",
  pending: "bg-amber-100 text-amber-800",
  success: "bg-green-100 text-green-800",
  failed: "bg-red-100 text-red-800",
  cancelled: "bg-gray-100 text-gray-500",
};

function GatewayCard({
  name,
  status,
  enabled,
  onToggle,
}: {
  name: string;
  status: any;
  enabled: boolean;
  onToggle: (v: boolean) => void;
}) {
  const configured = !!status?.configured;
  return (
    <div className="bg-white rounded-lg shadow p-4 space-y-3">
      <div className="flex items-center justify-between">
        <h3 className="font-semibold">{name}</h3>
        {configured ? (
          <span className="flex items-center gap-1 text-xs font-bold text-green-700 bg-green-100 px-2 py-1 rounded-full">
            <CheckCircle2 size={14} /> Configured ({status.env})
          </span>
        ) : (
          <span className="flex items-center gap-1 text-xs font-bold text-red-700 bg-red-100 px-2 py-1 rounded-full">
            <XCircle size={14} /> Missing credentials
          </span>
        )}
      </div>
      {!configured && (
        <p className="text-sm text-gray-600">
          Missing in Vercel env vars: <code className="bg-gray-100 px-1 rounded">{(status?.missingEnvVars || []).join(", ") || "—"}</code>.
          Set them in Vercel → Settings → Environment Variables, then redeploy. Values are never shown here.
        </p>
      )}
      <label className="flex items-center gap-2 text-sm font-medium cursor-pointer">
        <input
          type="checkbox"
          checked={enabled}
          disabled={!configured}
          onChange={(e) => onToggle(e.target.checked)}
          className="w-4 h-4"
        />
        Enable {name} payments for parents
        {!configured && <span className="text-gray-400 font-normal">(needs credentials first)</span>}
      </label>
    </div>
  );
}

export default function OnlinePaymentsAdminPage() {
  const { user } = useAuth();
  const tenantId = user?.tenantId || "unknown";
  const { data, isLoading, isError } = useAdminPaymentConfig();
  const updateMutation = useUpdatePaymentConfig();
  const { data: txns = [], isLoading: txnsLoading } = useAdminTransactions();
  const { data: plans = [], isLoading: plansLoading } = useAdminPlans();
  const createPlan = useCreatePlan();

  const config = (data as any)?.config || {};
  const gateways = (data as any)?.gateways || {};
  const channels = (data as any)?.channels || {};

  // Unpaid fees to attach a plan to. /fees returns the array as `data`.
  const { data: feesData } = useQuery({
    queryKey: ["fees", tenantId, "unpaid-for-plans"],
    queryFn: async () => safeArray(await apiClient.get("/fees?limit=100")),
    enabled: !!tenantId && tenantId !== "unknown",
  });
  const unpaidFees: any[] = ((feesData as any[]) || []).filter(
    (f: any) => String(f.status || "").toLowerCase() !== "paid" && Number(f.amountDue ?? f.amount ?? 0) > 0
  );

  const [planFeeId, setPlanFeeId] = useState("");
  const [planCount, setPlanCount] = useState(3);
  const [planFirstDue, setPlanFirstDue] = useState(new Date().toISOString().slice(0, 10));

  const toggle = (key: string, value: boolean) => updateMutation.mutate({ [key]: value });

  if (isLoading) {
    return (
      <div className="p-6">
        <TableSkeleton />
      </div>
    );
  }
  if (isError) {
    return (
      <div className="p-6 text-center text-red-500 flex flex-col items-center gap-2">
        <AlertCircle size={32} />
        <p>Failed to load payment settings.</p>
      </div>
    );
  }

  return (
    <RequirePermission permissions={[PERMISSIONS.payments.view]}>
      <div className="p-6 space-y-6">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <CreditCard size={24} /> Online Payments
          </h1>
          <p className="text-sm text-gray-600 mt-1">
            Parents pay fees online via JazzCash / Easypaisa. Credentials come from Vercel env vars only —
            this page never shows or stores a secret. Live payments are not possible until the school&apos;s
            JazzCash / Easypaisa merchant account credentials are set (see docs/online-fee-payments.md).
          </p>
        </div>

        <div className="grid md:grid-cols-2 gap-4">
          <GatewayCard
            name="JazzCash"
            status={gateways.jazzcash}
            enabled={!!config.jazzcashEnabled}
            onToggle={(v) => toggle("jazzcashEnabled", v)}
          />
          <GatewayCard
            name="Easypaisa"
            status={gateways.easypaisa}
            enabled={!!config.easypaisaEnabled}
            onToggle={(v) => toggle("easypaisaEnabled", v)}
          />
        </div>

        <div className="bg-white rounded-lg shadow p-4 space-y-3">
          <h2 className="font-semibold">Merchant setup checklist (owner steps — no credentials are entered here)</h2>
          <ol className="list-decimal ml-6 space-y-2 text-sm text-gray-700">
            <li><b>JazzCash:</b> apply for a JazzCash merchant account (business/school documents + settlement bank account). On approval the portal issues Merchant ID, API password and Integrity Salt.</li>
            <li><b>Easypaisa (Easypay):</b> apply for an Easypay merchant account. On approval you receive Store ID and Hash Key (16/24/32 characters).</li>
            <li>In each merchant portal, register these callback/return URLs (replace the domain if NEXT_PUBLIC_BASE_URL differs): <code className="bg-gray-100 px-1 rounded break-all">{typeof window !== "undefined" ? window.location.origin : ""}/api/v1/payments/callback/jazzcash</code> and <code className="bg-gray-100 px-1 rounded break-all">{typeof window !== "undefined" ? window.location.origin : ""}/api/v1/payments/callback/easypaisa</code>.</li>
            <li>In Vercel → Project → Settings → Environment Variables (Production) set <code className="bg-gray-100 px-1 rounded">JAZZCASH_MERCHANT_ID</code>, <code className="bg-gray-100 px-1 rounded">JAZZCASH_PASSWORD</code>, <code className="bg-gray-100 px-1 rounded">JAZZCASH_INTEGRITY_SALT</code>, <code className="bg-gray-100 px-1 rounded">EASYPAISA_STORE_ID</code>, <code className="bg-gray-100 px-1 rounded">EASYPAISA_HASH_KEY</code>. Keep <code className="bg-gray-100 px-1 rounded">JAZZCASH_ENV</code>/<code className="bg-gray-100 px-1 rounded">EASYPAISA_ENV</code> as <code className="bg-gray-100 px-1 rounded">sandbox</code> first. Never paste these values into chat, Firestore, or this page.</li>
            <li>Redeploy, confirm both cards above show <b>Configured (sandbox)</b>, enable the gateway, and pay one small test fee as a parent. Verify the fee flips to Paid and a receipt number is minted.</li>
            <li>Only after the sandbox test passes: switch both <code className="bg-gray-100 px-1 rounded">*_ENV</code> values to <code className="bg-gray-100 px-1 rounded">production</code> with the live credentials, redeploy, and repeat with one real small payment before announcing to parents.</li>
          </ol>
        </div>

        <div className="bg-white rounded-lg shadow p-4 space-y-2">
          <h2 className="font-semibold">Payment reminders</h2>
          <label className="flex items-center gap-2 text-sm font-medium cursor-pointer">
            <input
              type="checkbox"
              checked={!!config.remindersEnabled}
              onChange={(e) => toggle("remindersEnabled", e.target.checked)}
              className="w-4 h-4"
            />
            Send fee / instalment due + overdue reminders to parents
          </label>
          <p className="text-sm text-gray-600">
            Email: <span className="font-semibold text-green-700">{channels.email?.status || "live"}</span> (via the
            parent alert system). SMS:{" "}
            <span className="font-semibold text-amber-700">{channels.sms?.status || "not-connected"}</span> — stubbed,
            deferred until after sales. WhatsApp:{" "}
            <span className="font-semibold text-amber-700">{channels.whatsapp?.status || "not-connected"}</span> — stubbed.
          </p>
        </div>

        <div className="bg-white rounded-lg shadow p-4 space-y-3">
          <h2 className="font-semibold flex items-center gap-2">
            <CalendarClock size={18} /> Instalment plans
          </h2>
          <p className="text-sm text-gray-600">
            Split one unpaid fee into 2–12 monthly instalments. The amount is divided in whole rupees (the
            remainder goes on the last instalment). Parents pay per instalment from the Fees page.
          </p>
          <div className="flex flex-wrap gap-2 items-end">
            <label className="text-sm font-medium">
              Unpaid fee
              <select
                value={planFeeId}
                onChange={(e) => setPlanFeeId(e.target.value)}
                className="block mt-1 border rounded-lg px-3 py-2 text-sm"
              >
                <option value="">Select a fee…</option>
                {unpaidFees.map((f: any) => (
                  <option key={f.id} value={f.id}>
                    {f.studentName || f.studentId} — {f.feeMonth} — Rs. {Number(f.amountDue ?? f.amount ?? 0).toLocaleString()}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-sm font-medium">
              Instalments
              <input
                type="number"
                min={2}
                max={12}
                value={planCount}
                onChange={(e) => setPlanCount(Number(e.target.value))}
                className="block mt-1 border rounded-lg px-3 py-2 text-sm w-20"
              />
            </label>
            <label className="text-sm font-medium">
              First due date
              <input
                type="date"
                value={planFirstDue}
                onChange={(e) => setPlanFirstDue(e.target.value)}
                className="block mt-1 border rounded-lg px-3 py-2 text-sm"
              />
            </label>
            <button
              disabled={!planFeeId || createPlan.isPending}
              onClick={() => {
                if (!planFeeId) return;
                createPlan.mutate({ feeId: planFeeId, instalmentCount: planCount, firstDueDate: planFirstDue });
              }}
              className="px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-bold disabled:opacity-50"
            >
              {createPlan.isPending ? <Loader2 className="animate-spin" size={16} /> : "Create plan"}
            </button>
          </div>
          {plansLoading ? (
            <TableSkeleton />
          ) : plans.length === 0 ? (
            <p className="text-sm text-gray-400">No instalment plans yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-gray-50 text-left text-gray-500 uppercase text-xs">
                    <th className="p-3">Student</th>
                    <th className="p-3">Month</th>
                    <th className="p-3">Total</th>
                    <th className="p-3">Paid</th>
                    <th className="p-3">Status</th>
                    <th className="p-3">Instalments</th>
                  </tr>
                </thead>
                <tbody>
                  {plans.map((p: any) => (
                    <tr key={p.id} className="border-t">
                      <td className="p-3 font-medium">{p.studentName || p.studentId}</td>
                      <td className="p-3">{p.feeMonth || "—"}</td>
                      <td className="p-3">Rs. {Number(p.totalAmount || 0).toLocaleString()}</td>
                      <td className="p-3">Rs. {Number(p.paidAmount || 0).toLocaleString()}</td>
                      <td className="p-3">{p.status}</td>
                      <td className="p-3">
                        {(p.instalments || []).map((i: any) => `#${i.number} Rs.${Number(i.amount).toLocaleString()} ${i.status} (${i.dueDate})`).join(" · ")}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="bg-white rounded-lg shadow p-4 space-y-3">
          <h2 className="font-semibold flex items-center gap-2">
            <Receipt size={18} /> Transactions log
          </h2>
          {txnsLoading ? (
            <TableSkeleton />
          ) : txns.length === 0 ? (
            <p className="text-sm text-gray-400">No online payments yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-gray-50 text-left text-gray-500 uppercase text-xs">
                    <th className="p-3">Date</th>
                    <th className="p-3">Student</th>
                    <th className="p-3">Gateway</th>
                    <th className="p-3">Amount</th>
                    <th className="p-3">Status</th>
                    <th className="p-3">Receipt</th>
                    <th className="p-3">Reference</th>
                  </tr>
                </thead>
                <tbody>
                  {txns.map((t: any) => (
                    <tr key={t.id} className="border-t">
                      <td className="p-3">{t.createdAt ? String(t.createdAt).slice(0, 10) : "—"}</td>
                      <td className="p-3 font-medium">{t.studentName || t.studentId}</td>
                      <td className="p-3">{t.gateway}</td>
                      <td className="p-3 font-bold">Rs. {Number(t.amount || 0).toLocaleString()}</td>
                      <td className="p-3">
                        <span className={`px-2 py-1 rounded-full text-xs font-bold ${STATUS_STYLES[t.status] || "bg-gray-100"}`}>
                          {t.status}
                        </span>
                      </td>
                      <td className="p-3">{t.receiptNumber || "—"}</td>
                      <td className="p-3 text-xs">{t.gatewayTxnRefNo || "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="text-xs text-gray-500">
            A transaction stuck on “initiated” means the parent never completed the gateway checkout, or the
            callback could not be verified — check the gateway merchant portal before marking anything paid
            by hand. Never mark a fee paid from an unverified callback.
          </p>
        </div>
      </div>
    </RequirePermission>
  );
}
