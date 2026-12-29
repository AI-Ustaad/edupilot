"use client";
import React, { useState, useEffect, useMemo } from "react";
import Link from "next/link";
import { useAuth } from "@/context/AuthContext";
import apiClient from "@/lib/api/client";
import { extractErrorMessage } from "@/lib/api/errorMessage";
import { safeObject } from "@/lib/api/safeResponse";
import { buildFeeStructurePayload, validateFeeAmountInput } from "@/lib/validation/fee-structure";
import {
  Sliders, ArrowLeft, Save, Loader2, CheckCircle,
  DollarSign, Shield, Layers, Tag, Percent, RefreshCw, Plus, Trash2,
} from "lucide-react";
import RequirePermission from "@/components/RequirePermission";
import { PERMISSIONS } from "@/lib/auth/permissions";

interface ClassFee {
  classGrade: string;
  // Raw typed string, NOT a number: a `type="number"` input sanitises a
  // lone "-" to "" before the handler ever sees it, and mapping "" to 0
  // let "-100" accumulate into a valid-looking 100 (3 Dec 2026 live
  // regression of the #56 fix). The string is parsed only at save time
  // by buildFeeStructurePayload(), so "-100" reaches validation as -100.
  amount: string;
}

interface FeeCategory {
  name: string;
  feeType: string;
  amount: string;
  frequency: string;
}

interface DiscountPolicy {
  name: string;
  percentage: number;
  type: string;
}

export default function FeeStructurePage() {
  const { user } = useAuth();

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [success, setSuccess] = useState("");
  const [error, setError] = useState("");

  const [classFees, setClassFees] = useState<ClassFee[]>([
    { classGrade: "Class 1", amount: "5000" },
    { classGrade: "Class 2", amount: "5000" },
    { classGrade: "Class 3", amount: "5000" },
    { classGrade: "Class 4", amount: "5000" },
    { classGrade: "Class 5", amount: "5000" },
    { classGrade: "Class 6", amount: "5000" },
    { classGrade: "Class 7", amount: "5000" },
    { classGrade: "Class 8", amount: "5000" },
    { classGrade: "Class 9", amount: "5000" },
    { classGrade: "Class 10", amount: "5000" },
  ]);

  const [categories, setCategories] = useState<FeeCategory[]>([
    { name: "Monthly Tuition Fee", feeType: "Tuition", amount: "5000", frequency: "Monthly" },
    { name: "Admission Fee", feeType: "Admission", amount: "10000", frequency: "One-Time" },
    { name: "Examination Fee", feeType: "Other", amount: "1500", frequency: "Termly" },
    { name: "Transport Fee", feeType: "Transport", amount: "3000", frequency: "Monthly" },
  ]);

  const [deletedCategories, setDeletedCategories] = useState<string[]>([]);
  const [discounts, setDiscounts] = useState<DiscountPolicy[]>([
    { name: "Sibling Discount", percentage: 20, type: "percentage" },
    { name: "Need-Based Scholarship", percentage: 50, type: "percentage" },
    { name: "Staff Ward Discount", percentage: 100, type: "percentage" },
  ]);

  // #56 follow-up (live-verified 6 Dec 2026): save-time validation
  // already rejected a typed "-100" at Save, but the field showed NO
  // inline error and Save stayed enabled. These errors are DERIVED from
  // the typed strings (not stored state), so they appear on the keystroke
  // that makes a field invalid, stay visible on blur, clear the moment
  // the field is valid again, and also cover values loaded from the
  // server. Save is disabled while any error exists (see the button
  // below); handleSave's buildFeeStructurePayload check stays as the
  // backstop.
  const fieldErrors = useMemo(() => {
    const errors: Record<string, string> = {};
    for (const cf of classFees) {
      const err = validateFeeAmountInput(cf.amount, "class", cf.classGrade);
      if (err) errors[`class:${cf.classGrade}`] = err;
    }
    categories.forEach((cat, idx) => {
      const err = validateFeeAmountInput(cat.amount, "category", cat.name);
      if (err) errors[`cat:${idx}`] = err;
    });
    return errors;
  }, [classFees, categories]);
  const hasFieldErrors = Object.keys(fieldErrors).length > 0;

  useEffect(() => {
    async function loadStructure() {
      if (!user?.tenantId) return;
      try {
        setLoading(true);
        const res: any = await apiClient.get("/fees/structure");
        // Audit 29 Dec 2026 (round 2): res.data is the API envelope
        // {success,message,data:{...}} — reading res.data.categories was
        // always undefined, so the page forever showed the hardcoded 4
        // defaults and a saved category "vanished" on reload.
        const data: any = safeObject(res);
        if (data?.classFees && data.classFees.length > 0) {
          setClassFees(
            data.classFees.map((cf: any) => ({
              classGrade: cf.classGrade,
              amount: String(cf.amount ?? 5000),
            }))
          );
        }
        if (Array.isArray(data?.categories)) {
          setCategories(
            data.categories.map((cat: any) => ({
              name: cat.name,
              feeType: cat.feeType,
              amount: String(cat.amount ?? 0),
              frequency: cat.frequency,
            }))
          );
        }
        if (data?.discounts && data.discounts.length > 0) {
          setDiscounts(data.discounts);
        }
      } catch (err: any) {
        console.error("Failed to load fee structure:", err);
      } finally {
        setLoading(false);
      }
    }
    loadStructure();
  }, [user?.tenantId]);

  // Fee-structure validation hole (live-verified 29 Nov 2026, REGRESSED
  // 3 Dec 2026): the v1 handlers parsed the input with `Number(val)` and
  // mapped "" to 0 — but a `type="number"` input never delivers "-" to
  // the handler at all, the browser sanitises it to "", so typing "-100"
  // became 0 then "01" = 1, "10", "100" and saved as Rs 100. The fix is
  // to NOT parse here at all: store the typed string verbatim (the inputs
  // below are type="text" with inputMode="decimal" for exactly this
  // reason) and parse + validate only in handleSave via
  // buildFeeStructurePayload(). A negative or empty amount that lands in
  // state (typed or pasted "-100") is rejected there with a clear error —
  // never silently coerced, never saved.
  const handleClassFeeChange = (classGrade: string, val: string) => {
    setClassFees((prev) =>
      prev.map((cf) =>
        cf.classGrade === classGrade ? { ...cf, amount: val } : cf
      )
    );
  };

  const handleApplyAllTuition = (amount: number) => {
    setClassFees((prev) => prev.map((cf) => ({ ...cf, amount: String(amount) })));
  };

  const handleCategoryAmountChange = (index: number, val: string) => {
    setCategories((prev) => {
      const updated = [...prev];
      updated[index] = { ...updated[index], amount: val };
      return updated;
    });
  };

  const handleAddCategory = () => {
    setCategories((prev) => {
      let n = prev.length + 1;
      while (prev.some((c) => c.name === `New Category ${n}`)) n += 1;
      return [...prev, { name: `New Category ${n}`, feeType: "Other", amount: "1000", frequency: "Monthly" }];
    });
  };

  const handleDeleteCategory = (index: number) => {
    setCategories((prev) => {
      const removed = prev[index];
      if (removed) setDeletedCategories((d) => [...d, removed.name]);
      return prev.filter((_, i) => i !== index);
    });
  };

  const handleCategoryNameChange = (index: number, val: string) => {
    setCategories((prev) => prev.map((c, i) => (i === index ? { ...c, name: val } : c)));
  };

  const handleDiscountChange = (index: number, val: string) => {
    const num = Math.min(100, Math.max(0, Number(val) || 0));
    setDiscounts((prev) => {
      const updated = [...prev];
      updated[index] = { ...updated[index], percentage: num };
      return updated;
    });
  };

  const handleSave = async () => {
    setSaving(true);
    setError("");
    setSuccess("");
    // Parse the raw typed strings and reject non-positive fee amounts
    // before anything is posted — a typed "-100" parses to -100 here and
    // fails with a clear error, never silently coerced to 100 and never
    // saved. The server validates the same rule, so a direct API call
    // cannot bypass this either.
    const payload = buildFeeStructurePayload({ classFees, categories });
    if ("error" in payload) {
      setError(payload.error);
      setSaving(false);
      return;
    }
    try {
      await apiClient.post("/fees/structure", {
        classFees: payload.classFees,
        categories: payload.categories,
        deletedCategories,
        discounts,
      });
      setDeletedCategories([]);
      // Reload from server so what is shown is what persisted (#137);
      // same single safeObject envelope unwrap as the initial load.
      const res: any = await apiClient.get("/fees/structure");
      const data: any = safeObject(res);
      if (Array.isArray(data?.categories)) {
        setCategories(data.categories.map((cat: any) => ({
          name: cat.name, feeType: cat.feeType,
          amount: String(cat.amount ?? 0), frequency: cat.frequency,
        })));
      }
      setSuccess("Fee structure saved successfully! Active student fees updated.");
      setTimeout(() => setSuccess(""), 4000);
    } catch (err: any) {
      // B12 follow-up: route through extractErrorMessage() so a platform
      // error object can never reach setError() and crash the page.
      setError(extractErrorMessage(err, "Failed to save fee structure."));
    } finally {
      setSaving(false);
    }
  };

  if (!user?.tenantId) return <div className="p-8 text-center font-bold">Loading...</div>;

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6 animate-fade-in">
      {/* Top Header */}
      <div className="flex flex-wrap justify-between items-center gap-4">
        <div>
          <div className="flex items-center gap-2 text-sm text-gray-500 mb-1">
            <Link href="/fees" className="hover:text-green-600 transition flex items-center gap-1 font-medium">
              <ArrowLeft size={16} /> Fees
            </Link>
            <span>/</span>
            <span className="text-gray-900 font-bold">Fee Structure</span>
          </div>
          <h1 className="text-2xl font-black text-gray-900 flex items-center gap-3">
            <Sliders className="text-green-600" /> Fee Structure & Settings
          </h1>
          <p className="text-sm text-gray-500 mt-1">
            Define canonical tuition fees for Class 1–10, institutional fee categories, and concession policies.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <Link
            href="/fees"
            className="border border-gray-300 hover:bg-gray-50 text-gray-700 px-4 py-2.5 rounded-xl font-bold flex items-center gap-2 shadow-sm transition"
          >
            <ArrowLeft size={18} /> Back to Fees
          </Link>
          <RequirePermission permissions={[PERMISSIONS.fees.create]}>
            <button
              onClick={handleSave}
              disabled={saving || loading || hasFieldErrors}
              className="bg-green-600 hover:bg-green-700 text-white px-5 py-2.5 rounded-xl font-bold flex items-center gap-2 shadow-md disabled:opacity-50 transition"
            >
              {saving ? <Loader2 className="animate-spin" size={18} /> : <Save size={18} />}
              Save Fee Structure
            </button>
          </RequirePermission>
        </div>
      </div>

      {success && (
        <div className="bg-green-50 text-green-700 p-4 rounded-xl flex items-center gap-2 font-bold border border-green-200 shadow-sm">
          <CheckCircle size={20} /> {success}
        </div>
      )}

      {error && (
        <div className="bg-red-50 text-red-700 p-4 rounded-xl flex items-center gap-2 font-bold border border-red-200 shadow-sm">
          {error}
        </div>
      )}

      {loading ? (
        <div className="p-16 flex flex-col items-center justify-center gap-3">
          <Loader2 className="animate-spin text-green-600" size={36} />
          <p className="text-gray-500 font-medium">Loading institutional fee structure...</p>
        </div>
      ) : (
        <div className="space-y-6">
          {/* Card 1: Class-Wise Monthly Tuition Fees */}
          <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-100 pb-4">
              <div>
                <h2 className="text-lg font-bold text-gray-900 flex items-center gap-2">
                  <Layers className="text-blue-600" size={20} /> Class Tuition Fees (Monthly)
                </h2>
                <p className="text-xs text-gray-500 mt-0.5">
                  Standard recurring fee assessed to every active student per billing cycle.
                </p>
              </div>
              <button
                type="button"
                onClick={() => handleApplyAllTuition(5000)}
                className="text-xs font-bold text-blue-600 bg-blue-50 hover:bg-blue-100 px-3 py-1.5 rounded-lg border border-blue-200 transition"
              >
                Set All Classes to Rs. 5,000
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-4 pt-2">
              {classFees.map((cf) => (
                <div key={cf.classGrade} className="border border-gray-200 rounded-xl p-4 bg-gray-50/50 hover:bg-white hover:border-blue-300 hover:shadow-sm transition">
                  <span className="text-xs font-black text-gray-600 uppercase tracking-wider block mb-1">
                    {cf.classGrade}
                  </span>
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-bold text-gray-400">Rs.</span>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={cf.amount}
                      onChange={(e) => handleClassFeeChange(cf.classGrade, e.target.value)}
                      aria-invalid={Boolean(fieldErrors[`class:${cf.classGrade}`])}
                      className={`w-full border rounded-lg px-3 py-1.5 font-black text-gray-900 bg-white text-right ${fieldErrors[`class:${cf.classGrade}`] ? "border-red-400 focus:outline-red-500" : "border-gray-300 focus:outline-blue-500"}`}
                    />
                  </div>
                  {fieldErrors[`class:${cf.classGrade}`] && (
                    <span className="text-[11px] text-red-600 font-bold mt-1 block text-right">
                      {fieldErrors[`class:${cf.classGrade}`]}
                    </span>
                  )}
                  <span className="text-[10px] text-gray-400 mt-1 block text-right">/ student / month</span>
                </div>
              ))}
            </div>
          </div>

          {/* Card 2: Core Fee Categories */}
          <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-6 space-y-4">
            <div className="border-b border-gray-100 pb-4">
              <h2 className="text-lg font-bold text-gray-900 flex items-center gap-2">
                <Tag className="text-green-600" size={20} /> Institutional Fee Categories
              </h2>
              <p className="text-xs text-gray-500 mt-0.5">
                Standard charge heads and collection intervals.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 pt-2">
              {/* key must NOT be cat.name: renaming remounted the card on every
                  keystroke, dropping focus and truncating typing (29 Dec). */}
              {categories.map((cat, idx) => (
                  <div key={idx} className="border border-gray-200 rounded-xl p-4 bg-gray-50/50 hover:bg-white transition space-y-2">
                  <div className="flex justify-between items-start gap-2">
                    <input
                      value={cat.name}
                      onChange={(e) => handleCategoryNameChange(idx, e.target.value)}
                      aria-label="Category name"
                      className="font-bold text-gray-900 text-sm bg-transparent border-b border-transparent hover:border-gray-300 focus:border-green-500 outline-none w-full"
                    />
                    <span className="text-[10px] bg-green-100 text-green-700 px-2 py-0.5 rounded-full font-bold shrink-0">
                      {cat.frequency}
                    </span>
                    <button type="button" onClick={() => handleDeleteCategory(idx)} aria-label={`Delete ${cat.name}`} className="text-red-500 hover:text-red-700 shrink-0">
                      <Trash2 size={16} />
                    </button>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-bold text-gray-400">Rs.</span>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={cat.amount}
                      onChange={(e) => handleCategoryAmountChange(idx, e.target.value)}
                      aria-invalid={Boolean(fieldErrors[`cat:${idx}`])}
                      className={`w-full border rounded-lg px-3 py-1.5 font-black text-gray-900 bg-white text-right ${fieldErrors[`cat:${idx}`] ? "border-red-400 focus:outline-red-500" : "border-gray-300 focus:outline-green-500"}`}
                    />
                  </div>
                  {fieldErrors[`cat:${idx}`] && (
                    <span className="text-[11px] text-red-600 font-bold mt-1 block text-right">
                      {fieldErrors[`cat:${idx}`]}
                    </span>
                  )}
                  <span className="text-[10px] text-gray-400 block text-right">Type: {cat.feeType}</span>
                </div>
              ))}
            </div>
            <button type="button" onClick={handleAddCategory} className="flex items-center gap-2 text-sm font-bold text-green-700 bg-green-50 hover:bg-green-100 border border-green-200 rounded-xl px-4 py-2">
              <Plus size={16} /> Add Category
            </button>
          </div>

          {/* Card 3: Concessions & Discounts */}
          <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-6 space-y-4">
            <div className="border-b border-gray-100 pb-4">
              <h2 className="text-lg font-bold text-gray-900 flex items-center gap-2">
                <Percent className="text-purple-600" size={20} /> Discounts & Concession Policies
              </h2>
              <p className="text-xs text-gray-500 mt-0.5">
                Approved standard waivers applied to eligible enrolled students.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2">
              {discounts.map((d, idx) => (
                <div key={d.name} className="border border-gray-200 rounded-xl p-4 bg-gray-50/50 hover:bg-white transition space-y-2">
                  <div className="flex justify-between items-center">
                    <span className="font-bold text-gray-900 text-sm">{d.name}</span>
                    <span className="text-xs font-mono font-bold text-purple-700 bg-purple-100 px-2 py-0.5 rounded">
                      {d.percentage}% Off
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={d.percentage}
                      onChange={(e) => handleDiscountChange(idx, e.target.value)}
                      className="w-full border border-gray-300 rounded-lg px-3 py-1.5 font-black text-gray-900 bg-white text-right focus:outline-purple-500"
                    />
                    <span className="text-sm font-bold text-gray-500">%</span>
                  </div>
                  <span className="text-[10px] text-gray-400 block text-right">Applied on monthly tuition</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
