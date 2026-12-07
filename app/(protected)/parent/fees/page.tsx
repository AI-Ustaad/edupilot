"use client";
import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Loader2, AlertCircle, Users, Receipt } from "lucide-react";
import RequirePermission from "@/components/RequirePermission";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { useParentDashboard, useParentFees } from "@/hooks/useParents";

function formatDate(raw: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(raw || "");
  return m ? `${m[3]}-${m[2]}-${m[1]}` : raw || "—";
}

function FeesContent() {
  const searchParams = useSearchParams();
  const { data: children = [] } = useParentDashboard();
  const [selectedId, setSelectedId] = useState<string>(searchParams.get("studentId") || "");
  const effectiveId = selectedId || (children[0] as any)?.student?.id || "";
  const { data: fees = [], isLoading, error } = useParentFees(effectiveId || undefined);

  const paid = fees.filter((f: any) => String(f.status || "").toLowerCase() === "paid");
  const due = fees.filter((f: any) => String(f.status || "").toLowerCase() !== "paid");
  const paidTotal = paid.reduce((s: number, f: any) => s + (Number(f.amountPaid) || Number(f.amount) || 0), 0);
  const dueTotal = due.reduce((s: number, f: any) => s + (Number(f.amountDue) || Number(f.amount) || 0), 0);

  if (isLoading) {
    return (
      <div className="flex h-96 items-center justify-center">
        <Loader2 className="animate-spin text-blue-600" size={32} />
      </div>
    );
  }

  if (error) {
    return (
      <div className="p-6 text-center text-red-500 flex flex-col items-center gap-2">
        <AlertCircle size={32} />
        <p>Failed to load fees.</p>
      </div>
    );
  }

  return (
    <div className="p-6 max-w-6xl mx-auto space-y-6">
      <h1 className="text-2xl font-black text-gray-900">Fee History & Receipts</h1>

      {children.length === 0 ? (
        <div className="bg-white border border-gray-200 rounded-2xl p-12 text-center text-gray-400 shadow-sm flex flex-col items-center gap-3">
          <Users size={48} className="text-gray-300" />
          <p className="font-medium">No children linked to your account yet. Please contact school administration.</p>
        </div>
      ) : (
        <>
          {children.length > 1 && (
            <div className="flex flex-wrap gap-2">
              {(children as any[]).map((c) => (
                <button
                  key={c.student?.id}
                  onClick={() => setSelectedId(c.student?.id)}
                  className={`px-4 py-2 rounded-xl font-bold text-sm border ${effectiveId === c.student?.id ? "bg-blue-600 text-white border-blue-600" : "bg-white text-gray-700 border-gray-200"}`}
                >
                  {c.student?.fullName} ({c.student?.classGrade})
                </button>
              ))}
            </div>
          )}

          <div className="grid grid-cols-2 gap-4">
            <div className="bg-white border rounded-2xl p-4 text-center shadow-sm">
              <p className="text-xs font-bold uppercase text-gray-500">Paid</p>
              <p className="text-2xl font-black text-green-600">Rs. {paidTotal.toLocaleString()}</p>
            </div>
            <div className="bg-white border rounded-2xl p-4 text-center shadow-sm">
              <p className="text-xs font-bold uppercase text-gray-500">Due</p>
              <p className="text-2xl font-black text-red-600">Rs. {dueTotal.toLocaleString()}</p>
            </div>
          </div>

          {fees.length === 0 ? (
            <div className="bg-white border border-gray-200 rounded-2xl p-12 text-center text-gray-400 shadow-sm flex flex-col items-center gap-3">
              <Receipt size={48} className="text-gray-300" />
              <p className="font-medium">No fee records yet.</p>
            </div>
          ) : (
            <div className="bg-white border rounded-2xl shadow-sm overflow-hidden">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-gray-50 text-left text-gray-500 uppercase text-xs">
                    <th className="p-4">Month</th>
                    <th className="p-4">Amount</th>
                    <th className="p-4">Status</th>
                    <th className="p-4">Receipt</th>
                    <th className="p-4">Paid Date</th>
                  </tr>
                </thead>
                <tbody>
                  {[...fees].sort((a: any, b: any) => String(b.feeMonth || "").localeCompare(String(a.feeMonth || ""))).map((f: any, i: number) => {
                    const isPaid = String(f.status || "").toLowerCase() === "paid";
                    return (
                      <tr key={f.id || i} className="border-t">
                        <td className="p-4 font-medium">{f.feeMonth || "—"}</td>
                        <td className="p-4 font-bold">Rs. {(isPaid ? (f.amountPaid ?? f.amount) : (f.amountDue ?? f.amount) ?? 0).toLocaleString()}</td>
                        <td className="p-4">
                          <span className={`px-3 py-1 rounded-full text-xs font-bold ${isPaid ? "bg-green-100 text-green-700" : "bg-red-100 text-red-700"}`}>
                            {f.status || "—"}
                          </span>
                        </td>
                        <td className="p-4">{f.receiptNumber || "—"}</td>
                        <td className="p-4">{f.paidAt ? formatDate(String(f.paidAt).slice(0, 10)) : "—"}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </div>
  );
}

export default function ParentFeesPage() {
  return (
    <RequirePermission permissions={[PERMISSIONS.parents.view]}>
      <Suspense fallback={<div className="flex h-96 items-center justify-center"><Loader2 className="animate-spin text-blue-600" size={32} /></div>}>
        <FeesContent />
      </Suspense>
    </RequirePermission>
  );
}
