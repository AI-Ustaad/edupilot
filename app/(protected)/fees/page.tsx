"use client";
import React, { useState, useMemo } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/context/AuthContext";
import {
  Wallet, Loader2, AlertCircle, CheckCircle,
  Save, DollarSign, Calendar, Users, Trash2, Sliders, Filter, Download, Printer, X,
} from "lucide-react";
import RequirePermission from "@/components/RequirePermission";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { useToast } from "@/components/ToastProvider";
import { resolveFeeAmount, firstFeeAmount } from "@/lib/fees/amount";

// 🚀 Layered Architecture Hooks
import { useClasses } from "@/hooks/useClasses";
import { useSettings } from "@/hooks/useSettings";
import { useStudents } from "@/hooks/useStudents";
import { useFees, useSaveFee, useDeleteFee } from "@/hooks/useFees";
import ConfirmDeleteModal from "@/components/ui/ConfirmDeleteModal";
import { ColourTabs, PageHeader } from "@/components/ui/design-system";
import CollectFeeModal, { type CollectFeeTarget } from "@/components/fees/CollectFeeModal";
import StatCard from "@/components/dashboard/StatCard";
import CountUp from "@/components/dashboard/CountUp";
import { isArchivableFeeRecord } from "@/lib/fees/archive";
import { formatClassLabel, cleanSectionName } from "@/lib/utils/formatClassLabel";
import { computeFeeSummary } from "@/lib/aggregations/shared-metrics";
import { compareLedgerRecords } from "@/lib/students/rollNumbers";
import { currentMonthLabel, monthOptions } from "@/lib/utils/billingMonth";

// 12 Dec 2026 audit: was a fixed 2026 list with a hardcoded
// "November 2026" default — the page opened a month behind the
// dashboard. Options/default now derive from the current tenant month.
const MONTHS = monthOptions();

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

export default function FeesPage() {
  const { user } = useAuth();
  const { showToast } = useToast();
  // T6: the receipt header shows the tenant's own configured school
  // name from settings (neutral "Your School" when unconfigured).
  const { data: settings } = useSettings();
  const schoolName = settings?.schoolName || settings?.school?.name || "Your School";

  const [selectedMonth, setSelectedMonth] = useState(() => currentMonthLabel());
  const [selectedClass, setSelectedClass] = useState("");
  const [selectedSection, setSelectedSection] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [feeEntries, setFeeEntries] = useState<Record<string, { amount: string; status: string }>>({});
  const [saving, setSaving] = useState(false);
  const [success, setSuccess] = useState("");
  const [receiptModalFee, setReceiptModalFee] = useState<any | null>(null);
  const [feeToDelete, setFeeToDelete] = useState<any | null>(null);
  const [collectTarget, setCollectTarget] = useState<CollectFeeTarget | null>(null);
  // Phase 2 (2027) colourful tabs: Fee Entry / Fee Ledger switch between
  // the two existing stacked sections below (all state — filters, fee
  // entries, totals — lives above and is untouched by switching). Fee
  // Structure is its own route, so its tab navigates to the same
  // /fees/structure destination the old header link pointed to.
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<"entry" | "ledger">("entry");

  // 1. Fetch Live Classes
  const { data: classesData = [] } = useClasses();
  const availableClasses = useMemo(() => Array.from(new Set(classesData.map((c: any) => formatClassLabel(c.classGrade)).filter(Boolean))), [classesData]);
  const availableSections = useMemo(() => {
    if (!selectedClass) return [];
    return Array.from(new Set(
      classesData
        .filter((c: any) => formatClassLabel(c.classGrade) === formatClassLabel(selectedClass))
        .map((c: any) => cleanSectionName(c.sectionName || c.section))
        .filter(Boolean)
    ));
  }, [classesData, selectedClass]);

  // 2. Fetch Live Students
  const { data: students = [], isLoading: studentsLoading } = useStudents(
    selectedClass && selectedSection ? { classGrade: selectedClass, section: selectedSection } : undefined
  );

  // Student lookup map to resolve canonical names & roll numbers
  const studentLookup = useMemo(() => {
    const map = new Map<string, any>();
    for (const s of students) {
      map.set(s.id, s);
    }
    return map;
  }, [students]);

  // 3. Fetch Fee Records
  const { data: feeRecords = [], isLoading: feesLoading } = useFees(selectedMonth, selectedClass, selectedSection);

  // 4. Mutations
  const saveMutation = useSaveFee();
  const deleteMutation = useDeleteFee();

  const filteredStudents = useMemo(() => {
    return students
      .filter((s: any) => {
        const matchClass = !selectedClass || formatClassLabel(s.classGrade) === formatClassLabel(selectedClass);
        const matchSection = !selectedSection || cleanSectionName(s.section) === cleanSectionName(selectedSection);
        if (!matchClass || !matchSection) return false;

        if (statusFilter !== "all") {
          const existing = feeRecords.find((f: any) =>
            f.studentId === s.id &&
            (f.feeMonth?.toLowerCase().includes(selectedMonth.toLowerCase().slice(0, 3)) || f.feeMonth === selectedMonth)
          );
          const st = (feeEntries[s.id]?.status ?? existing?.status ?? "pending").toLowerCase();
          if (st !== statusFilter) return false;
        }

        return true;
      })
      // B29 follow-up — the Fee Entry list uses the same shared ledger
      // order as the Fee Ledger table and the CSV export (strict roll
      // number, roll-less records last). The old local sorter ordered by
      // class, then section, then roll, so a roll-less student in an early
      // section landed mid-list: "TEST — Add Student" (Class 1-A, no roll)
      // sat between rolls #14 and #15.
      .sort(compareLedgerRecords);
  }, [students, selectedClass, selectedSection, statusFilter, feeRecords, feeEntries, selectedMonth]);

  const filteredLedgerRecords = useMemo(() => {
    const records = feeRecords.filter((fee: any) => {
      if (selectedClass && formatClassLabel(fee.classGrade) !== formatClassLabel(selectedClass)) return false;
      if (selectedSection && cleanSectionName(fee.section) !== cleanSectionName(selectedSection)) return false;
      if (statusFilter !== "all") {
        const st = (fee.status || "pending").toLowerCase().trim();
        if (st !== statusFilter) return false;
      }
      return true;
    });

    // B29 — the Fee Ledger sorts strictly by roll number (same shared rule
    // as the API); records without a roll number go last, never interleaved.
    return records.sort((a: any, b: any) => {
      const stA = studentLookup.get(a.studentId);
      const stB = studentLookup.get(b.studentId);
      return compareLedgerRecords(
        {
          classGrade: stA?.classGrade || a.classGrade,
          section: stA?.section || a.section,
          rollNumber: stA?.rollNumber ?? a.rollNumber,
          fullName: a.studentName || stA?.fullName,
        },
        {
          classGrade: stB?.classGrade || b.classGrade,
          section: stB?.section || b.section,
          rollNumber: stB?.rollNumber ?? b.rollNumber,
          fullName: b.studentName || stB?.fullName,
        }
      );
    });
  }, [feeRecords, selectedClass, selectedSection, statusFilter, studentLookup]);

  const handleExportCSV = () => {
    const rows: string[] = [
      "Roll No,Student Name,Class,Section,Fee Month,Amount,Amount Paid,Status,Receipt Number,Date"
    ];

    const studentMap = new Map<string, any>();
    students.forEach((s: any) => studentMap.set(s.id, s));
    const processedStudentIds = new Set<string>();

    // B29 — export rows follow the same strict roll-number order as the
    // ledger table (API order is already sorted, this keeps the file
    // correct even if it ever regresses); roll-less records go last.
    [...feeRecords].sort(compareLedgerRecords).forEach((f: any) => {
      const student = studentMap.get(f.studentId);
      const roll = f.rollNumber || student?.rollNumber || "—";
      const name = (f.studentName || student?.fullName || student?.name || "Student").replace(/,/g, " ");
      const cls = formatClassLabel(f.classGrade || student?.classGrade || "");
      const sec = cleanSectionName(f.section || student?.section || "A");
      const month = f.feeMonth || selectedMonth;
      const amount = resolveFeeAmount(f.amount);
      const amountPaid = f.amountPaid ?? (f.status?.toLowerCase() === "paid" ? amount : 0);
      const status = (f.status || "pending").toUpperCase();
      const receipt = f.receiptNumber || "";
      const date = f.paidAt || f.createdAt || "";

      if (f.studentId) processedStudentIds.add(f.studentId);
      rows.push(`"${roll}","${name}","${cls}","${sec}","${month}",${amount},${amountPaid},"${status}","${receipt}","${date}"`);
    });

    const studentsWithoutRecords = students
      .filter((s: any) => !processedStudentIds.has(s.id))
      .sort(compareLedgerRecords);
    studentsWithoutRecords.forEach((s: any) => {
      const roll = s.rollNumber || "—";
      const name = (s.fullName || s.name || "Student").replace(/,/g, " ");
      const cls = formatClassLabel(s.classGrade || "");
      const sec = cleanSectionName(s.section || "A");
      const month = selectedMonth;
      const amount = s.monthlyFee === undefined || s.monthlyFee === null || s.monthlyFee === "" ? 5000 : Number(s.monthlyFee) || 0;
      const amountPaid = 0;
      const status = "PENDING";
      const receipt = "";
      const date = "";
      rows.push(`"${roll}","${name}","${cls}","${sec}","${month}",${amount},${amountPaid},"${status}","${receipt}","${date}"`);
    });

    const csvContent = rows.join("\n");
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.setAttribute("href", url);
    link.setAttribute("download", `fees-${selectedMonth.toLowerCase().replace(/\s+/g, "-")}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    showToast(`Exported ${rows.length - 1} fee records as CSV.`, "success");
  };

  const handleSaveSingle = async (student: any) => {
    const existing = feeRecords.find((f: any) => 
      f.studentId === student.id && 
      (f.feeMonth?.toLowerCase().includes(selectedMonth.toLowerCase().slice(0, 3)) || f.feeMonth === selectedMonth)
    );
    const isPaidExisting = (existing?.status || "").toLowerCase() === "paid";
    const defaultAmount = isPaidExisting
      ? firstFeeAmount(existing?.amountPaid, existing?.amount).toString()
      : firstFeeAmount(existing?.amountDue, existing?.amount, student.monthlyFee).toString();
    const currentAmount = feeEntries[student.id]?.amount ?? defaultAmount;
    const currentStatus = feeEntries[student.id]?.status ?? existing?.status ?? (isPaidExisting ? "paid" : "pending");
    const isPaid = currentStatus.toLowerCase() === "paid";
    const amt = resolveFeeAmount(currentAmount);

    setSaving(true);
    try {
      await saveMutation.mutateAsync({
        studentId: student.id,
        studentName: student.fullName || student.name,
        rollNumber: student.rollNumber,
        classGrade: student.classGrade,
        section: student.section,
        feeMonth: selectedMonth,
        amount: amt,
        amountPaid: isPaid ? amt : 0,
        status: currentStatus,
      });
      showToast(`Fee record saved for ${student.fullName || student.name}!`, "success");
      setSuccess(`Fee record saved for ${student.fullName || student.name}!`);
      setTimeout(() => setSuccess(""), 4000);
      setFeeEntries((prev) => {
        const next = { ...prev };
        delete next[student.id];
        return next;
      });
    } catch {
      showToast("Failed to save fee record.", "error");
    } finally {
      setSaving(false);
    }
  };

  const handleSaveAll = async () => {
    const studentsToSave = filteredStudents.filter((student: any) => {
      const entry = feeEntries[student.id];
      return entry && entry.amount !== undefined && entry.amount !== "" && Number(entry.amount) >= 0;
    });

    if (studentsToSave.length === 0) {
      showToast("Please adjust fee amounts or status for students before saving.", "error");
      return;
    }

    setSaving(true);
    try {
      await Promise.all(studentsToSave.map((student: any) => {
        const entry = feeEntries[student.id];
        const isPaid = (entry.status || "paid").toLowerCase() === "paid";
        const amt = resolveFeeAmount(entry.amount);
        return saveMutation.mutateAsync({
          studentId: student.id,
          studentName: student.fullName || student.name,
          rollNumber: student.rollNumber,
          classGrade: student.classGrade,
          section: student.section,
          feeMonth: selectedMonth,
          amount: amt,
          amountPaid: isPaid ? amt : 0,
          status: entry.status || (isPaid ? "paid" : "pending"),
        });
      }));
      showToast(`Saved ${studentsToSave.length} fee records successfully!`, "success");
      setSuccess(`Saved ${studentsToSave.length} fee records successfully!`);
      setTimeout(() => setSuccess(""), 4000);
      setFeeEntries({});
    } catch {
      showToast("Failed to save fees.", "error");
    } finally {
      setSaving(false);
    }
  };

  // Archive flow (staff-page ConfirmDeleteModal pattern): the Trash2 button
  // only opens the modal; the record is deleted on confirm. Native
  // confirm() is not used — it is blocked in some embedded browsers and
  // does not match the app's delete dialogs.
  const handleDelete = (fee: any) => {
    setFeeToDelete(fee);
  };

  const handleConfirmDelete = () => {
    if (!feeToDelete) return;
    deleteMutation.mutate(feeToDelete.id, {
      onSettled: () => setFeeToDelete(null),
    });
  };

  // F2-residual: NO synthetic rows. The old fallback synthesised one
  // Rs 5,000-pending row per filtered student whenever the fetch
  // returned empty — any non-current month with no records yet, or a
  // class/section filter with no records for that month (reconcile only
  // auto-seeds the CURRENT billing month) — and fed those invented rows
  // into the summary cards above, so the page showed "Total Pending =
  // Rs 5,000 × students" and "Total Records = students" for a month
  // with zero real records. A month with no fee records has no fees:
  // the cards show 0s (same rule as the T1-followup in
  // StudentService — never fabricate a fee record). The Fee Entry list
  // below still renders from the student roster, so fees can still be
  // entered and saved.
  const feeSummary = useMemo(() => computeFeeSummary(feeRecords), [feeRecords]);

  const isSummaryLoading = feesLoading || (Boolean(selectedClass && selectedSection) && studentsLoading);

  if (!user?.tenantId) return <div className="p-8 text-center">Loading...</div>;

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6 animate-fade-in">
      <PageHeader
        title="Fee Management"
        subtitle="Track and manage student fee collections securely."
        icon={<Wallet />}
        actions={
          <>
          <button
            onClick={handleExportCSV}
            className="border border-gray-300 hover:bg-gray-50 text-gray-700 px-4 py-2.5 rounded-xl font-bold flex items-center gap-2 shadow-sm transition"
            title="Export fee records as CSV"
          >
            <Download size={18} /> Export CSV
          </button>
          <RequirePermission permissions={[PERMISSIONS.fees.create]}>
            <button
              onClick={handleSaveAll}
              disabled={saving || saveMutation.isPending || filteredStudents.length === 0}
              className="bg-green-600 hover:bg-green-700 text-white px-5 py-2.5 rounded-xl font-bold flex items-center gap-2 shadow-md disabled:opacity-50 transition"
            >
              {saving || saveMutation.isPending ? <Loader2 className="animate-spin" size={18} /> : <Save size={18} />}
              Save All Fees
            </button>
          </RequirePermission>
          </>
        }
      />

      {success && (
        <div className="bg-green-50 text-green-700 p-3 rounded-lg flex items-center gap-2 font-bold border border-green-100">
          <CheckCircle size={18} /> {success}
        </div>
      )}

      {/* 🎨 Summary Cards with Hover Effects — shared StatCard (same
          gradients/figures as before; CountUp animates the totals).
          Figures come from computeFeeSummary unchanged. */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <StatCard
          title="Total Collected"
          tone="green"
          icon={<CheckCircle size={40} />}
          value={isSummaryLoading ? (
            <span className="flex items-center gap-2 text-xl font-bold animate-pulse"><Loader2 className="animate-spin" size={22} />Loading...</span>
          ) : (
            <CountUp value={feeSummary.totalCollected} format="currency" className="dash-count-up whitespace-nowrap" />
          )}
        />
        <StatCard
          title="Total Pending"
          tone="orange"
          icon={<AlertCircle size={40} />}
          value={isSummaryLoading ? (
            <span className="flex items-center gap-2 text-xl font-bold animate-pulse"><Loader2 className="animate-spin" size={22} />Loading...</span>
          ) : (
            <CountUp value={feeSummary.totalPending} format="currency" className="dash-count-up whitespace-nowrap" />
          )}
        />
        <StatCard
          title="Total Records"
          tone="blue"
          icon={<Users size={40} />}
          value={isSummaryLoading ? (
            <span className="flex items-center gap-2 text-xl font-bold animate-pulse"><Loader2 className="animate-spin" size={22} />Loading...</span>
          ) : (
            <CountUp value={feeSummary.totalRecords} format="int" className="dash-count-up" />
          )}
        />
      </div>

      <div className="bg-white p-5 rounded-2xl border border-gray-200 shadow-sm flex flex-wrap gap-4">
        <div className="flex-1 min-w-[180px]">
          <label className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-2 block">Billing Month</label>
          <select value={selectedMonth} onChange={(e) => setSelectedMonth(e.target.value)} className="w-full border border-gray-300 rounded-lg px-3 py-2 font-medium">
            {MONTHS.map((m) => <option key={m} value={m}>{m}</option>)}
          </select>
        </div>
        <div className="flex-1 min-w-[150px]">
          <label className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-2 block">Class</label>
          <select value={selectedClass} onChange={(e) => { setSelectedClass(e.target.value); setSelectedSection(""); }} className="w-full border border-gray-300 rounded-lg px-3 py-2 font-medium">
            <option value="">All Classes</option>
            {availableClasses.map((c: string) => <option key={c} value={c}>{formatClassLabel(c)}</option>)}
          </select>
        </div>
        <div className="flex-1 min-w-[150px]">
          <label className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-2 block">Section</label>
          <select value={selectedSection} onChange={(e) => setSelectedSection(e.target.value)} disabled={!selectedClass} className="w-full border border-gray-300 rounded-lg px-3 py-2 font-medium disabled:bg-gray-100">
            <option value="">All Sections</option>
            {availableSections.map((s) => <option key={s} value={s}>Section {s}</option>)}
          </select>
        </div>
        <div className="flex-1 min-w-[150px]">
          <label className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-2 block">Status Filter</label>
          <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="w-full border border-gray-300 rounded-lg px-3 py-2 font-medium">
            <option value="all">All Statuses</option>
            <option value="paid">Paid</option>
            <option value="pending">Pending</option>
            <option value="partial">Partial</option>
          </select>
        </div>
      </div>

      <ColourTabs
        ariaLabel="Fee sections"
        tabs={[
          { id: "entry", label: "Fee Entry", icon: <DollarSign size={16} /> },
          { id: "ledger", label: "Fee Ledger", icon: <Calendar size={16} /> },
          { id: "structure", label: "Fee Structure", icon: <Sliders size={16} /> },
        ]}
        value={activeTab}
        onChange={(id) => {
          if (id === "structure") router.push("/fees/structure");
          else setActiveTab(id);
        }}
      />

      {activeTab === "entry" && (
      <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
        <div className="px-6 py-4 bg-gray-50 border-b border-gray-200 font-bold text-gray-700 flex items-center justify-between">
          <span className="flex items-center gap-2">
            <DollarSign size={18} /> Fee Entry — {selectedMonth} ({filteredStudents.length} Students)
          </span>
        </div>
        {studentsLoading || feesLoading ? (
          <div className="p-8 flex justify-center"><Loader2 className="animate-spin text-green-500" size={32} /></div>
        ) : filteredStudents.length === 0 ? (
          <div className="p-8 text-center text-gray-400 font-bold">No students found for selected filters.</div>
        ) : (
          <div className="divide-y divide-gray-100">
            {filteredStudents.map((student: any) => {
              const existing = feeRecords.find((f: any) => 
                f.studentId === student.id && 
                (f.feeMonth?.toLowerCase().includes(selectedMonth.toLowerCase().slice(0, 3)) || f.feeMonth === selectedMonth)
              );
              const isPaid = (existing?.status || "").toLowerCase() === "paid";
              const defaultAmount = isPaid ? firstFeeAmount(existing?.amountPaid, existing?.amount).toString() : firstFeeAmount(existing?.amountDue, existing?.amount, student.monthlyFee).toString();
              const currentAmount = feeEntries[student.id]?.amount ?? defaultAmount;
              const currentStatus = feeEntries[student.id]?.status ?? existing?.status ?? (isPaid ? "paid" : "pending");
              return (
                <div key={student.id} className="px-6 py-4 flex flex-wrap items-center justify-between gap-3 hover:bg-gray-50 transition">
                  <div className="flex items-center gap-4 flex-1 min-w-[200px]">
                    <div className="w-10 h-10 bg-gray-200 rounded-full flex items-center justify-center font-bold text-gray-600 text-sm">
                      {student.rollNumber || "—"}
                    </div>
                    <div className="flex-1">
                      <p className="font-bold text-gray-900 flex items-center">
                        {student.fullName || student.name}
                        {((student.fullName || student.name) === "Test Student Alpha" || student.isTestData) && (
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-800 ml-1.5 border border-amber-200">TEST</span>
                        )}
                      </p>
                      <p className="text-xs text-gray-500 uppercase">{formatClassSection(student.classGrade, student.section)}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <input
                      type="number"
                      placeholder="Amount"
                      value={currentAmount}
                      onChange={(e) => setFeeEntries((prev) => ({
                        ...prev,
                        [student.id]: { amount: e.target.value, status: prev[student.id]?.status ?? currentStatus }
                      }))}
                      className="w-28 border border-gray-300 rounded-lg px-3 py-2 text-center font-bold"
                    />
                    <select
                      value={currentStatus}
                      onChange={(e) => setFeeEntries((prev) => ({
                        ...prev,
                        [student.id]: { amount: prev[student.id]?.amount ?? currentAmount, status: e.target.value }
                      }))}
                      className={`border rounded-lg px-3 py-2 font-bold ${
                        currentStatus === "paid"
                          ? "bg-green-100 border-green-300 text-green-700"
                          : currentStatus === "partial"
                          ? "bg-blue-100 border-blue-300 text-blue-700"
                          : "bg-orange-100 border-orange-300 text-orange-700"
                      }`}
                    >
                      <option value="pending">Pending</option>
                      <option value="paid">Paid</option>
                      <option value="partial">Partial</option>
                    </select>
                    <button
                      type="button"
                      onClick={() => handleSaveSingle(student)}
                      disabled={saving || saveMutation.isPending}
                      className="px-3 py-2 bg-green-50 hover:bg-green-100 text-green-700 rounded-lg text-xs font-bold transition flex items-center gap-1 disabled:opacity-50"
                      title="Save this student's fee"
                    >
                      <Save size={14} /> Save
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
      )}

      {activeTab === "ledger" && (filteredLedgerRecords.length > 0 ? (
        <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
          <div className="px-6 py-4 bg-gray-50 border-b border-gray-200 font-bold text-gray-700 flex items-center justify-between">
            <span className="flex items-center gap-2">
              <Calendar size={18} /> Fee Ledger — {selectedMonth} ({filteredLedgerRecords.length} Records)
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-gray-50 border-b border-gray-200">
                <tr>
                  <th className="px-6 py-3 font-bold text-gray-600">Student</th>
                  <th className="px-6 py-3 font-bold text-gray-600">Class & Section</th>
                  <th className="px-6 py-3 font-bold text-gray-600">Amount</th>
                  <th className="px-6 py-3 font-bold text-gray-600">Status</th>
                  <th className="px-6 py-3 font-bold text-gray-600">Receipt Ref</th>
                  <th className="px-6 py-3 font-bold text-gray-600 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {filteredLedgerRecords.map((fee: any) => {
                  const resolvedStudent = studentLookup.get(fee.studentId);
                  const studentName = resolvedStudent?.fullName || resolvedStudent?.name || fee.studentName || "Student";
                  const studentClass = formatClassLabel(resolvedStudent?.classGrade || fee.classGrade);
                  const studentSection = cleanSectionName(resolvedStudent?.section || fee.section);
                  const rollNumber = resolvedStudent?.rollNumber ?? fee.rollNumber ?? "—";

                  const isPaid = (fee.status || "").toLowerCase() === "paid";
                  const displayAmount = isPaid ? firstFeeAmount(fee.amountPaid, fee.amount) : firstFeeAmount(fee.amountDue, fee.amount);

                  return (
                    <tr key={fee.id} className="hover:bg-gray-50 transition">
                      <td className="px-6 py-3">
                        <div className="font-bold text-gray-900 flex items-center">
                          {studentName}
                          {(studentName === "Test Student Alpha" || resolvedStudent?.isTestData) && (
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-800 ml-1.5 border border-amber-200">TEST</span>
                          )}
                        </div>
                        <div className="text-xs text-gray-400">Roll #{rollNumber}</div>
                      </td>
                      <td className="px-6 py-3 text-gray-600 font-medium">{formatClassSection(studentClass, studentSection)}</td>
                      <td className="px-6 py-3 font-black text-gray-900 whitespace-nowrap">Rs. {Number(displayAmount).toLocaleString()}</td>
                      <td className="px-6 py-3">
                        <span className={`px-3 py-1 rounded-full text-xs font-bold border ${
                          isPaid
                            ? "bg-green-100 text-green-700 border-green-300"
                            : fee.status?.toLowerCase() === "partial"
                            ? "bg-blue-100 text-blue-700 border-blue-200"
                            : "bg-orange-100 text-orange-700 border-orange-200"
                        }`}>
                          {fee.status?.toUpperCase() || "PENDING"}
                        </span>
                      </td>
                      <td className="px-6 py-3">
                        {/* N33: a receipt is proof of money collected — never
                            show one on a fee with no payment, even if the
                            stored record still carries a stale receipt
                            number from before it was reverted to Pending. */}
                        {fee.receiptNumber && (isPaid || fee.status?.toLowerCase() === "partial") ? (
                          <span className="text-xs font-mono bg-gray-100 text-gray-700 px-2 py-1 rounded border border-gray-200">
                            {fee.receiptNumber}
                          </span>
                        ) : (
                          <span className="text-xs text-gray-400">—</span>
                        )}
                      </td>
                      <td className="px-6 py-3 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          {isPaid && (
                            <button
                              onClick={() => setReceiptModalFee({
                                fee,
                                studentName,
                                studentClass,
                                studentSection,
                                rollNumber,
                                displayAmount,
                                receiptNumber: fee.receiptNumber || fee.paymentDetails?.receiptNumber || fee.financial?.receiptNumber || "—",
                                date: fee.paidAt || fee.createdAt || "2026-11-20",
                              })}
                              className="text-blue-600 hover:text-blue-800 bg-blue-50 hover:bg-blue-100 px-2.5 py-1.5 rounded-lg transition flex items-center gap-1 text-xs font-bold"
                              title="View & Print Official Receipt"
                            >
                              <Printer size={14} /> Receipt
                            </button>
                          )}
                          {/* Row 13 — Collect Fee: pending (and partial) rows
                              had no way to record a payment except the Fee
                              Entry form's status dropdown + Save. */}
                          {!isPaid && (
                            <RequirePermission permissions={[PERMISSIONS.fees.create]}>
                              <button
                                onClick={() => setCollectTarget({
                                  fee,
                                  studentName,
                                  studentClass,
                                  studentSection,
                                  rollNumber,
                                })}
                                className="text-green-700 hover:text-green-800 bg-green-50 hover:bg-green-100 px-2.5 py-1.5 rounded-lg transition flex items-center gap-1 text-xs font-bold whitespace-nowrap"
                                title="Collect fee payment"
                              >
                                <DollarSign size={14} /> Collect Fee
                              </button>
                            </RequirePermission>
                          )}
                          {/* Archive is only offered on pending rows: a paid
                              (or partial) row is proof of money collected
                              (N33) and must never be deletable here. */}
                          {isArchivableFeeRecord(fee) && (
                            <RequirePermission permissions={[PERMISSIONS.fees.manage]}>
                              <button
                                onClick={() => handleDelete(fee)}
                                disabled={deleteMutation.isPending}
                                className="text-red-400 hover:text-red-600 bg-red-50 p-2 rounded-lg transition disabled:opacity-50"
                                title="Archive fee record"
                              >
                                {deleteMutation.isPending ? <Loader2 size={16} className="animate-spin" /> : <Trash2 size={16} />}
                              </button>
                            </RequirePermission>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
          {feesLoading ? (
            <div className="p-8 flex justify-center"><Loader2 className="animate-spin text-green-500" size={32} /></div>
          ) : (
            <div className="p-8 text-center text-gray-400 font-bold">No fee records found for selected filters.</div>
          )}
        </div>
      ))}

      {/* Archive Fee Record confirmation (staff-page pattern) */}
      <ConfirmDeleteModal
        isOpen={!!feeToDelete}
        title="Archive Fee Record"
        description="Are you sure you want to archive this fee record? This pending record will be removed from the ledger. This action cannot be undone."
        itemName={feeToDelete ? `${feeToDelete.studentName || "Fee record"} — ${feeToDelete.feeMonth || selectedMonth}` : undefined}
        isDeleting={deleteMutation.isPending}
        onConfirm={handleConfirmDelete}
        onCancel={() => setFeeToDelete(null)}
        confirmLabel="Archive"
      />

      {/* Row 13 — Collect Fee modal (shared with Student 360) */}
      <CollectFeeModal
        target={collectTarget}
        isOpen={!!collectTarget}
        onClose={() => setCollectTarget(null)}
      />

      {/* Official Printable Fee Receipt Modal */}
      {receiptModalFee && (
        <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-2xl space-y-5 animate-scale-in border border-gray-200">
            <div className="flex items-start justify-between border-b pb-4">
              <div>
                <h3 className="text-lg font-black text-gray-900">{schoolName}</h3>
                <p className="text-xs text-gray-500 font-medium">Official Student Fee Payment Receipt</p>
              </div>
              <button
                onClick={() => setReceiptModalFee(null)}
                className="text-gray-400 hover:text-gray-600 p-1.5 rounded-lg hover:bg-gray-100 transition"
              >
                <X size={18} />
              </button>
            </div>

            <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-3">
              <div className="flex justify-between items-center text-xs">
                <span className="text-gray-500 font-bold uppercase tracking-wider">Receipt No</span>
                <span className="font-mono font-black text-gray-800 bg-white px-2 py-0.5 rounded border border-gray-200">
                  {receiptModalFee.receiptNumber}
                </span>
              </div>
              <div className="flex justify-between items-center text-xs">
                <span className="text-gray-500 font-bold uppercase tracking-wider">Payment Date</span>
                <span className="font-bold text-gray-800">
                  {new Date(receiptModalFee.date).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })}
                </span>
              </div>
              <div className="flex justify-between items-center text-xs">
                <span className="text-gray-500 font-bold uppercase tracking-wider">Billing Month</span>
                <span className="font-bold text-gray-800">{receiptModalFee.fee?.feeMonth || selectedMonth}</span>
              </div>
            </div>

            <div className="border border-gray-200 rounded-xl overflow-hidden divide-y divide-gray-100 text-sm">
              <div className="p-3 flex justify-between">
                <span className="text-gray-500 font-medium">Student Name:</span>
                <span className="font-bold text-gray-900">{receiptModalFee.studentName}</span>
              </div>
              <div className="p-3 flex justify-between">
                <span className="text-gray-500 font-medium">Class & Section:</span>
                <span className="font-bold text-gray-900">{formatClassSection(receiptModalFee.studentClass, receiptModalFee.studentSection)}</span>
              </div>
              <div className="p-3 flex justify-between">
                <span className="text-gray-500 font-medium">Roll Number:</span>
                <span className="font-bold text-gray-900">#{receiptModalFee.rollNumber}</span>
              </div>
              <div className="p-3 flex justify-between items-center bg-green-50/50">
                <span className="text-green-800 font-bold">Amount Paid:</span>
                <span className="text-lg font-black text-green-700">Rs. {Number(receiptModalFee.displayAmount).toLocaleString()}</span>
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
                onClick={() => setReceiptModalFee(null)}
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
          </div>
        </div>
      )}
    </div>
  );
}
