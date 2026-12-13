"use client";
import { useParentLang } from "@/hooks/useParentLang";
import { Fragment, Suspense, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Loader2, AlertCircle, Users, Receipt, CreditCard, CheckCircle2, XCircle } from "lucide-react";
import RequirePermission from "@/components/RequirePermission";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { useParentDashboard, useParentFees } from "@/hooks/useParents";
import {
  usePaymentGatewayConfig,
  useParentPayments,
  useParentPlans,
  useInitiateFeePayment,
} from "@/hooks/useOnlinePayments";
import { formatClassSectionLabel } from "@/lib/utils/formatClassLabel";

function formatDate(raw: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(raw || "");
  return m ? `${m[3]}-${m[2]}-${m[1]}` : raw || "—";
}

// Online payment (feature #3): the signed gateway form returned by
// POST /parents/fees/pay is auto-submitted to the gateway checkout URL.
// No secret ever reaches this page — only the signed public fields.
function GatewayRedirectForm({ checkout }: { checkout: { checkoutUrl: string; formFields: Record<string, string> } }) {
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    formRef.current?.submit();
  }, []);
  return (
    <div className="bg-white border rounded-2xl p-6 text-center shadow-sm">
      <Loader2 className="animate-spin text-blue-600 mx-auto" size={32} />
      <p className="font-bold mt-3">Redirecting to the payment gateway…</p>
      <p className="text-sm text-gray-500">Do not close this page. If nothing happens, press the button below.</p>
      <form ref={formRef} action={checkout.checkoutUrl} method="POST">
        {Object.entries(checkout.formFields).map(([k, v]) => (
          <input key={k} type="hidden" name={k} value={v} />
        ))}
        <button type="submit" className="mt-4 px-4 py-2 rounded-xl bg-blue-600 text-white font-bold text-sm">
          Continue to payment
        </button>
      </form>
    </div>
  );
}

function FeesContent() {
  const { t: tr } = useParentLang();
  const searchParams = useSearchParams();
  const { data: children = [] } = useParentDashboard();
  const [selectedId, setSelectedId] = useState<string>(searchParams.get("studentId") || "");
  const effectiveId = selectedId || (children[0] as any)?.student?.id || "";
  const { data: fees = [], isLoading, error } = useParentFees(effectiveId || undefined);
  const { data: gatewayConfig } = usePaymentGatewayConfig();
  const { data: payments = [] } = useParentPayments(effectiveId || undefined);
  const { data: plans = [] } = useParentPlans();
  const initiatePayment = useInitiateFeePayment();
  const [payFeeId, setPayFeeId] = useState<string | null>(null);
  const [payGateway, setPayGateway] = useState<"jazzcash" | "easypaisa">("jazzcash");
  const [payInstalmentId, setPayInstalmentId] = useState<string | null>(null);
  const [receiptFee, setReceiptFee] = useState<any>(null);
  const [checkout, setCheckout] = useState<{ checkoutUrl: string; formFields: Record<string, string> } | null>(null);
  const paymentOutcome = searchParams.get("payment");

  const paid = fees.filter((f: any) => String(f.status || "").toLowerCase() === "paid");
  const due = fees.filter((f: any) => String(f.status || "").toLowerCase() !== "paid");
  const paidTotal = paid.reduce((s: number, f: any) => s + (Number(f.amountPaid) || Number(f.amount) || 0), 0);
  const dueTotal = due.reduce((s: number, f: any) => s + (Number(f.amountDue) || Number(f.amount) || 0), 0);

  const jazzcashAvailable = !!(gatewayConfig as any)?.jazzcash?.available;
  const easypaisaAvailable = !!(gatewayConfig as any)?.easypaisa?.available;
  const anyGateway = jazzcashAvailable || easypaisaAvailable;

  const startPayment = async (feeId: string, instalmentId?: string | null) => {
    setCheckout(null);
    // Use the selected gateway when available, otherwise the other one.
    const gateway =
      payGateway === "easypaisa"
        ? easypaisaAvailable ? "easypaisa" : "jazzcash"
        : jazzcashAvailable ? "jazzcash" : "easypaisa";
    const result = await initiatePayment.mutateAsync({ feeId, gateway, instalmentId: instalmentId || undefined });
    if (result?.checkoutUrl && result?.formFields) {
      setCheckout({ checkoutUrl: result.checkoutUrl, formFields: result.formFields });
    }
  };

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
      <h1 className="text-2xl font-black text-gray-900">{tr("Fee History & Receipts","فیس کی تاریخ اور رسیدیں")}</h1>
      {children.length > 0 && (() => {
        const selected = (children as any[]).find((c) => c.student?.id === effectiveId) || (children as any[])[0];
        const label = formatClassSectionLabel(selected?.student?.classGrade, selected?.student?.section);
        return (
          <p className="text-sm font-bold text-gray-500 -mt-4">
            {selected?.student?.fullName}{label ? ` — ${label}` : ""}
          </p>
        );
      })()}

      {paymentOutcome === "success" && (
        <div className="bg-green-50 border border-green-200 rounded-2xl p-4 flex items-center gap-3 text-green-800">
          <CheckCircle2 size={20} />
          <p className="font-medium">Payment received. Your receipt is listed below.</p>
        </div>
      )}
      {paymentOutcome === "failed" && (
        <div className="bg-red-50 border border-red-200 rounded-2xl p-4 flex items-center gap-3 text-red-800">
          <XCircle size={20} />
          <p className="font-medium">The payment did not go through. No money was taken — please try again or contact the school.</p>
        </div>
      )}
      {paymentOutcome === "unverified" && (
        <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 flex items-center gap-3 text-amber-800">
          <AlertCircle size={20} />
          <p className="font-medium">The payment result could not be verified. If money left your account, contact the school with your gateway reference — do not pay twice.</p>
        </div>
      )}

      {checkout && <GatewayRedirectForm checkout={checkout} />}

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
                  {c.student?.fullName} ({formatClassSectionLabel(c.student?.classGrade, c.student?.section) || "N/A"})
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
                    <th className="p-4">Pay Online</th>
                  </tr>
                </thead>
                <tbody>
                  {[...fees].sort((a: any, b: any) => String(b.feeMonth || "").localeCompare(String(a.feeMonth || ""))).map((f: any, i: number) => {
                    const isPaid = String(f.status || "").toLowerCase() === "paid";
                    const plan = (plans as any[]).find((p: any) => p.feeId === f.id);
                    const dueAmount = Number(f.amountDue ?? f.amount ?? 0);
                    return (
                      <Fragment key={f.id || i}>
                        <tr className="border-t">
                          <td className="p-4 font-medium">{f.feeMonth || "—"}</td>
                          <td className="p-4 font-bold">Rs. {(isPaid ? (f.amountPaid ?? f.amount) : (f.amountDue ?? f.amount) ?? 0).toLocaleString()}</td>
                          <td className="p-4">
                            <span className={`px-3 py-1 rounded-full text-xs font-bold ${isPaid ? "bg-green-100 text-green-700" : "bg-red-100 text-red-700"}`}>
                              {f.status || "—"}
                            </span>
                          </td>
                          <td className="p-4">{f.receiptNumber ? <span className="inline-flex items-center gap-2">{f.receiptNumber}<button onClick={() => setReceiptFee(f)} className="px-2 py-1 rounded-lg bg-blue-50 text-blue-700 text-xs font-bold">{tr("View / Print","دیکھیں / پرنٹ")}</button></span> : "—"}</td>
                          <td className="p-4">{f.paidAt ? formatDate(String(f.paidAt).slice(0, 10)) : "—"}</td>
                          <td className="p-4">
                            {!isPaid && dueAmount > 0 && (
                              <button
                                onClick={() => { setPayFeeId(f.id); setPayInstalmentId(null); setCheckout(null); }}
                                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-blue-600 text-white text-xs font-bold"
                              >
                                <CreditCard size={14} /> Pay Rs. {dueAmount.toLocaleString()}
                              </button>
                            )}
                          </td>
                        </tr>
                        {plan && (
                          <tr key={`${f.id}-plan`} className="border-t bg-blue-50/50">
                            <td colSpan={6} className="p-4">
                              <p className="text-xs font-bold text-gray-600 mb-2">
                                Instalment plan: {plan.instalmentCount} instalments, Rs. {Number(plan.paidAmount || 0).toLocaleString()} of Rs. {Number(plan.totalAmount || 0).toLocaleString()} paid
                              </p>
                              <div className="flex flex-wrap gap-2">
                                {(plan.instalments || []).map((inst: any) => (
                                  <span key={inst.id} className="inline-flex items-center gap-2 bg-white border rounded-xl px-3 py-1.5 text-xs">
                                    #{inst.number} · Rs. {Number(inst.amount).toLocaleString()} · due {inst.dueDate} · {inst.status}
                                    {inst.status !== "paid" && inst.status !== "cancelled" && (
                                      <button
                                        onClick={() => { setPayFeeId(f.id); setPayInstalmentId(inst.id); setCheckout(null); }}
                                        className="px-2 py-0.5 rounded-lg bg-blue-600 text-white font-bold"
                                      >
                                        Pay
                                      </button>
                                    )}
                                    {inst.status === "paid" && inst.receiptNumber && <span className="text-green-700 font-bold">{inst.receiptNumber}</span>}
                                  </span>
                                ))}
                              </div>
                            </td>
                          </tr>
                        )}
                        {payFeeId === f.id && !isPaid && (
                          <tr key={`${f.id}-pay`} className="border-t bg-gray-50">
                            <td colSpan={6} className="p-4">
                              <p className="font-bold text-sm mb-2">
                                Pay {payInstalmentId ? "instalment" : "fee"} — Rs. {(payInstalmentId ? (plan?.instalments || []).find((x: any) => x.id === payInstalmentId)?.amount : dueAmount)?.toLocaleString()}
                              </p>
                              {!anyGateway ? (
                                <p className="text-sm text-gray-500">Online payment is not available right now — the school has not enabled a payment gateway yet. Please pay at the school office.</p>
                              ) : (
                                <div className="flex flex-wrap items-center gap-3">
                                  <label className="flex items-center gap-1 text-sm font-medium">
                                    <input type="radio" name={`gw-${f.id}`} checked={payGateway === "jazzcash"} disabled={!jazzcashAvailable} onChange={() => setPayGateway("jazzcash")} />
                                    JazzCash {!jazzcashAvailable && "(unavailable)"}
                                  </label>
                                  <label className="flex items-center gap-1 text-sm font-medium">
                                    <input type="radio" name={`gw-${f.id}`} checked={payGateway === "easypaisa"} disabled={!easypaisaAvailable} onChange={() => setPayGateway("easypaisa")} />
                                    Easypaisa {!easypaisaAvailable && "(unavailable)"}
                                  </label>
                                  <button
                                    disabled={initiatePayment.isPending}
                                    onClick={() => startPayment(f.id, payInstalmentId)}
                                    className="px-4 py-2 rounded-xl bg-green-600 text-white text-sm font-bold disabled:opacity-50"
                                  >
                                    {initiatePayment.isPending ? <Loader2 className="animate-spin" size={16} /> : "Continue to payment"}
                                  </button>
                                  <button onClick={() => { setPayFeeId(null); setPayInstalmentId(null); }} className="px-3 py-2 rounded-xl border text-sm font-bold">
                                    Cancel
                                  </button>
                                </div>
                              )}
                              <p className="text-xs text-gray-500 mt-2">You will be sent to the gateway&apos;s secure page to complete the payment. The school never sees your wallet PIN or card details.</p>
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {payments.length > 0 && (
            <div className="bg-white border rounded-2xl shadow-sm overflow-hidden">
              <h2 className="p-4 font-bold text-gray-900">Online Payment Receipts</h2>
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-gray-50 text-left text-gray-500 uppercase text-xs">
                    <th className="p-4">Date</th>
                    <th className="p-4">Month</th>
                    <th className="p-4">Gateway</th>
                    <th className="p-4">Amount</th>
                    <th className="p-4">Status</th>
                    <th className="p-4">Receipt</th>
                  </tr>
                </thead>
                <tbody>
                  {payments.map((t: any) => (
                    <tr key={t.id} className="border-t">
                      <td className="p-4">{t.createdAt ? formatDate(String(t.createdAt).slice(0, 10)) : "—"}</td>
                      <td className="p-4">{t.feeMonth || "—"}</td>
                      <td className="p-4">{t.gateway === "jazzcash" ? "JazzCash" : "Easypaisa"}</td>
                      <td className="p-4 font-bold">Rs. {Number(t.amount || 0).toLocaleString()}</td>
                      <td className="p-4">
                        <span className={`px-3 py-1 rounded-full text-xs font-bold ${t.status === "success" ? "bg-green-100 text-green-700" : t.status === "failed" ? "bg-red-100 text-red-700" : "bg-amber-100 text-amber-700"}`}>
                          {t.status}
                        </span>
                      </td>
                      <td className="p-4">{t.receiptNumber || "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}

      {receiptFee && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50" role="dialog" aria-label="Fee receipt">
          <div className="bg-white rounded-2xl p-6 max-w-md w-full space-y-3" id="parent-receipt">
            <h2 className="text-xl font-black">{tr("Fee Receipt","فیس رسید")}</h2>
            <p><b>{tr("Receipt No.","رسید نمبر")}:</b> {receiptFee.receiptNumber}</p>
            <p><b>{tr("Month","مہینہ")}:</b> {receiptFee.feeMonth}</p>
            <p><b>{tr("Amount Paid","ادا شدہ رقم")}:</b> Rs. {Number(receiptFee.amountPaid ?? receiptFee.amount ?? 0).toLocaleString()}</p>
            <p><b>{tr("Paid Date","ادائیگی کی تاریخ")}:</b> {receiptFee.paidAt ? formatDate(String(receiptFee.paidAt).slice(0,10)) : "—"}</p>
            <p><b>{tr("Method","طریقہ")}:</b> {receiptFee.paymentMethod || "—"}</p>
            <div className="flex gap-2 pt-2">
              <button onClick={() => window.print()} className="px-4 py-2 rounded-xl bg-blue-600 text-white text-sm font-bold">{tr("Print","پرنٹ")}</button>
              <button onClick={() => { const blob = new Blob([document.getElementById("parent-receipt")?.outerHTML || ""], {type:"text/html"}); const a=document.createElement("a"); a.href=URL.createObjectURL(blob); a.download=`receipt-${receiptFee.receiptNumber}.html`; a.click(); URL.revokeObjectURL(a.href); }} className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-sm font-bold">{tr("Download","ڈاؤن لوڈ")}</button>
              <button onClick={() => setReceiptFee(null)} className="px-4 py-2 rounded-xl border text-sm font-bold">{tr("Close","بند کریں")}</button>
            </div>
          </div>
        </div>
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
