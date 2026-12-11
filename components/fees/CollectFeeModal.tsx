// components/fees/CollectFeeModal.tsx
//
// Row 13 — Collect Fee (Dec 2026). The ledger and Student 360 had no
// Collect action at all: the only way to mark a fee paid was the Fee
// Entry form (status dropdown + Save). This modal is the dedicated
// collect flow, shared by both surfaces.
//
// It uses the existing POST /api/v1/fees (useSaveFee) — NOT the PUT.
// createFee mints the receipt number + paidAt on a paid record; the PUT
// path (updateFee) does not mint a receipt, so a PUT collect would leave
// a paid row with no receipt number. Full collection only: createFee
// computes amountPaid = 0 for any non-"paid" status, so a partial collect
// through POST would lose the payment; a partial row therefore collects
// its remaining due and lands as paid with amountPaid = prior paid +
// remaining due.
"use client";
import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useQueryClient } from "@tanstack/react-query";
import { DollarSign, Loader2, Printer, X } from "lucide-react";
import { useSaveFee } from "@/hooks/useFees";
import { useToast } from "@/components/ToastProvider";
import { formatClassLabel, cleanSectionName } from "@/lib/utils/formatClassLabel";

// Same helper as the /fees page (local there, not exported): "1 - A".
function formatClassSection(cls?: string, sec?: string): string {
  let c = (cls || "").trim();
  let s = (sec || "").trim();
  if (c.toUpperCase().includes("SECTION")) {
    const parts = c.split(/-\s*SECTION/i);
    if (parts.length > 1) {
      c = parts[0].trim();
      if (!s) s = parts[1].trim();
    }
  }
  const finalClass = formatClassLabel(c);
  const cleanSec = cleanSectionName(s);
  return cleanSec ? `${finalClass} - Section ${cleanSec}` : finalClass;
}

export type CollectFeeTarget = {
  fee: any;
  studentName: string;
  studentClass?: string;
  studentSection?: string;
  rollNumber?: string | number;
};

type CollectFeeModalProps = {
  target: CollectFeeTarget | null;
  isOpen: boolean;
  onClose: () => void;
};

const PAYMENT_METHODS = ["Cash", "Bank Transfer", "Online / JazzCash"] as const;

function todayInputValue(): string {
  return new Date().toISOString().slice(0, 10);
}

export default function CollectFeeModal({ target, isOpen, onClose }: CollectFeeModalProps) {
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  const saveMutation = useSaveFee();

  const [paymentMethod, setPaymentMethod] = useState<string>("Cash");
  const [paymentDate, setPaymentDate] = useState<string>(todayInputValue());
  const [collecting, setCollecting] = useState(false);
  const [receipt, setReceipt] = useState<{
    receiptNumber: string;
    paidAt: string;
    amountPaid: number;
  } | null>(null);

  // Reset the form whenever a new fee is opened.
  useEffect(() => {
    if (isOpen) {
      setPaymentMethod("Cash");
      setPaymentDate(todayInputValue());
      setReceipt(null);
      setCollecting(false);
    }
  }, [isOpen, target?.fee?.id]);

  if (!isOpen || !target) return null;

  const fee = target.fee;
  const amountDue = Number(fee.amountDue ?? fee.amount ?? 5000);
  const priorPaid = Number(fee.amountPaid || 0);
  const totalPaid = priorPaid + amountDue;
  const assessed = Number(fee.amount || totalPaid);
  const canCollect = Number.isFinite(amountDue) && amountDue > 0;

  const handleClose = () => {
    setReceipt(null);
    onClose();
  };

  const handleConfirm = async () => {
    if (!canCollect || collecting) return;
    setCollecting(true);
    try {
      // Noon local time so the chosen date survives the UTC conversion.
      const paidAt = new Date(`${paymentDate}T12:00:00`).toISOString();
      const res: any = await saveMutation.mutateAsync({
        studentId: fee.studentId,
        studentName: target.studentName,
        rollNumber: target.rollNumber,
        classGrade: target.studentClass,
        section: target.studentSection,
        feeMonth: fee.feeMonth,
        amount: assessed,
        amountPaid: totalPaid,
        status: "paid",
        paymentMethod,
        paidAt,
      });
      const saved = res?.data?.data ?? res?.data ?? null;
      setReceipt({
        receiptNumber: saved?.receiptNumber || "",
        paidAt: saved?.paidAt || paidAt,
        amountPaid: totalPaid,
      });
      // useSaveFee already invalidates ["fees"]/["dashboard"]/["analytics"];
      // the Student 360 query key (["students", tenant, id, "360"]) needs
      // the students prefix too, or its Fee History stays stale.
      queryClient.invalidateQueries({ queryKey: ["students"] });
      showToast(`Fee collected for ${target.studentName}!`, "success");
    } catch {
      showToast("Failed to collect fee. Please try again.", "error");
    } finally {
      setCollecting(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-2xl space-y-5 animate-scale-in border border-gray-200">
        <div className="flex items-start justify-between border-b pb-4">
          <div>
            <h3 className="text-lg font-black text-gray-900 flex items-center gap-2">
              <DollarSign className="text-green-600" size={20} />
              {receipt ? "Fee Collected" : "Collect Fee"}
            </h3>
            <p className="text-xs text-gray-500 font-medium">
              {receipt ? "Official receipt for this payment" : "Record a full fee payment and issue a receipt"}
            </p>
          </div>
          <button
            onClick={handleClose}
            className="text-gray-400 hover:text-gray-600 p-1.5 rounded-lg hover:bg-gray-100 transition"
            aria-label="Close"
          >
            <X size={18} />
          </button>
        </div>

        {receipt ? (
          <>
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-3">
              <div className="flex justify-between items-center text-xs">
                <span className="text-gray-500 font-bold uppercase tracking-wider">Receipt No</span>
                <span className="font-mono font-black text-gray-800 bg-white px-2 py-0.5 rounded border border-gray-200">
                  {receipt.receiptNumber || "—"}
                </span>
              </div>
              <div className="flex justify-between items-center text-xs">
                <span className="text-gray-500 font-bold uppercase tracking-wider">Payment Date</span>
                <span className="font-bold text-gray-800">
                  {new Date(receipt.paidAt).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })}
                </span>
              </div>
              <div className="flex justify-between items-center text-xs">
                <span className="text-gray-500 font-bold uppercase tracking-wider">Billing Month</span>
                <span className="font-bold text-gray-800">{fee.feeMonth || ""}</span>
              </div>
            </div>

            <div className="border border-gray-200 rounded-xl overflow-hidden divide-y divide-gray-100 text-sm">
              <div className="p-3 flex justify-between">
                <span className="text-gray-500 font-medium">Student Name:</span>
                <span className="font-bold text-gray-900">{target.studentName}</span>
              </div>
              <div className="p-3 flex justify-between">
                <span className="text-gray-500 font-medium">Class &amp; Section:</span>
                <span className="font-bold text-gray-900">
                  {formatClassSection(target.studentClass, target.studentSection)}
                </span>
              </div>
              <div className="p-3 flex justify-between">
                <span className="text-gray-500 font-medium">Roll Number:</span>
                <span className="font-bold text-gray-900">#{target.rollNumber ?? "—"}</span>
              </div>
              <div className="p-3 flex justify-between items-center bg-green-50/50">
                <span className="text-green-800 font-bold">Amount Paid:</span>
                <span className="text-lg font-black text-green-700">Rs. {Number(receipt.amountPaid).toLocaleString()}</span>
              </div>
              <div className="p-3 flex justify-between items-center">
                <span className="text-gray-500 font-medium">Status:</span>
                <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-green-100 text-green-800 border border-green-200">
                  PAID IN FULL
                </span>
              </div>
            </div>

            <div className="flex justify-end gap-3 pt-2 border-t border-gray-100">
              <button
                type="button"
                onClick={handleClose}
                className="px-4 py-2 rounded-xl border border-gray-300 text-gray-700 font-bold hover:bg-gray-50 transition text-sm"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="bg-blue-600 hover:bg-blue-700 text-white px-5 py-2 rounded-xl font-bold flex items-center gap-2 transition text-sm shadow-sm"
              >
                <Printer size={16} /> Print Receipt
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="border border-gray-200 rounded-xl overflow-hidden divide-y divide-gray-100 text-sm">
              <div className="p-3 flex justify-between">
                <span className="text-gray-500 font-medium">Student Name:</span>
                <span className="font-bold text-gray-900">{target.studentName}</span>
              </div>
              <div className="p-3 flex justify-between">
                <span className="text-gray-500 font-medium">Class &amp; Section:</span>
                <span className="font-bold text-gray-900">
                  {formatClassSection(target.studentClass, target.studentSection)}
                </span>
              </div>
              <div className="p-3 flex justify-between">
                <span className="text-gray-500 font-medium">Billing Month:</span>
                <span className="font-bold text-gray-900">{fee.feeMonth || ""}</span>
              </div>
              {priorPaid > 0 && (
                <div className="p-3 flex justify-between">
                  <span className="text-gray-500 font-medium">Already Paid:</span>
                  <span className="font-bold text-gray-900">Rs. {priorPaid.toLocaleString()}</span>
                </div>
              )}
              <div className="p-3 flex justify-between items-center bg-green-50/50">
                <span className="text-green-800 font-bold">Amount Due:</span>
                <span className="text-lg font-black text-green-700">Rs. {amountDue.toLocaleString()}</span>
              </div>
            </div>

            <div className="space-y-3">
              <div>
                <label className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-1.5 block">
                  Payment Method
                </label>
                <select
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value)}
                  className="w-full border border-gray-300 rounded-lg px-3 py-2 font-medium"
                >
                  {PAYMENT_METHODS.map((m) => (
                    <option key={m} value={m}>{m}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-1.5 block">
                  Payment Date
                </label>
                <input
                  type="date"
                  value={paymentDate}
                  onChange={(e) => setPaymentDate(e.target.value)}
                  className="w-full border border-gray-300 rounded-lg px-3 py-2 font-medium"
                />
              </div>
            </div>

            <div className="flex justify-end gap-3 pt-2 border-t border-gray-100">
              <button
                type="button"
                onClick={handleClose}
                className="px-4 py-2 rounded-xl border border-gray-300 text-gray-700 font-bold hover:bg-gray-50 transition text-sm"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirm}
                disabled={!canCollect || collecting || saveMutation.isPending}
                className="bg-green-600 hover:bg-green-700 text-white px-5 py-2 rounded-xl font-bold flex items-center gap-2 transition text-sm shadow-sm disabled:opacity-50"
              >
                {collecting || saveMutation.isPending ? (
                  <Loader2 size={16} className="animate-spin" />
                ) : (
                  <DollarSign size={16} />
                )}
                Collect Rs. {amountDue.toLocaleString()}
              </button>
            </div>

            {/* 10 Dec 2026 re-audit #13: this modal is full-payment only.
                Instalment plans (2–12) and fee reminders live on the
                Online Payments page — link it from the fee flow so the
                admin can split this fee instead of collecting it in full. */}
            <p className="text-xs text-gray-500 text-center">
              Need to split this fee?{" "}
              <Link href="/admin/payments" onClick={handleClose} className="text-blue-600 font-bold hover:underline">
                Create an instalment plan or manage reminders in Online Payments
              </Link>
            </p>
          </>
        )}
      </div>
    </div>
  );
}
