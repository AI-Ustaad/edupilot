import { dedupeParentFees, parentFeeTotals } from "@/lib/utils/receipt";
import { summarizeParentResults } from "@/lib/utils/parentResults";
import { parentSidebarLabel } from "@/lib/utils/parentSidebarLabels";

// Residual 1: December showed Rs 20,000 Paid. Duplicates across month
// spellings + an inflated amountPaid must collapse to ONE canonical
// record/student/month at the assessed amount: Dec 5,000, all-time 10,000.
test("parent fees canonical one record per student-month, totals reconcile", () => {
  const fees = [
    { studentId: "s1", feeMonth: "December 2026", status: "paid", amount: 5000, amountPaid: 20000, receiptNumber: "RCP-202612-8OGVNO" },
    { studentId: "s1", feeMonth: "December", status: "paid", amount: 5000, amountPaid: 5000, receiptNumber: "RCP-000001" },
    { studentId: "s1", feeMonth: "2026-12", status: "paid", amount: 5000, amountPaid: 5000 },
    { studentId: "s1", feeMonth: "Dec 2026", status: "pending", amount: 5000, amountPaid: 0 },
    { studentId: "s2", feeMonth: "December 2026", status: "paid", amount: 5000, amountPaid: 5000 },
    { studentId: "s1", feeMonth: "November 2026", status: "paid", amount: 5000, amountPaid: 5000, receiptNumber: "RCP-202611-7L1P4M" },
  ];
  const deduped = dedupeParentFees(fees as any);
  expect(deduped).toHaveLength(3);
  const dec = deduped.find((f: any) => f.studentId === "s1" && /December/.test(f.feeMonth));
  expect(dec.amountPaid).toBe(5000);
  expect(dec.receiptNumber).toBe("RCP-202612-8OGVNO");
  const totals = parentFeeTotals(fees.filter((f) => f.studentId === "s1") as any);
  expect(totals.paidTotal).toBe(10000);
  expect(totals.dueTotal).toBe(0);
});

// Residual 2: sidebar labels switch with Urdu toggle.
test("parent sidebar labels Urdu when toggle on, English otherwise", () => {
  expect(parentSidebarLabel("Parent Dashboard", true)).toBe("ڈیش بورڈ");
  expect(parentSidebarLabel("Fees", true)).toBe("فیس");
  expect(parentSidebarLabel("Parents", true)).toBe("والدین");
  expect(parentSidebarLabel("Secure Logout", true)).toBe("محفوظ لاگ آؤٹ");
  expect(parentSidebarLabel("Fees", false)).toBe("Fees");
  expect(parentSidebarLabel("Unknown Label", true)).toBe("Unknown Label");
});

// Residual 3: aggregate total derived from canonical marks alongside GPA.
test("parent results aggregate total from canonical marks", () => {
  const marks = [
    { id: "1", subject: "English", term: "Final Exams", marksObtained: 87, totalMarks: 100, updatedAt: "2026-12-01" },
    { id: "2", subject: "English", term: "Final", marksObtained: 10, totalMarks: 100, updatedAt: "2026-11-01" },
    { id: "3", subject: "Maths", term: "Final Exams", marksObtained: 90, totalMarks: 100, updatedAt: "2026-12-01" },
    { id: "4", subject: "Urdu", term: "Final Exams", marksObtained: 85, totalMarks: 100, updatedAt: "2026-12-01" },
    { id: "5", subject: "Science", term: "Final Exams", marksObtained: 88, totalMarks: 100, updatedAt: "2026-12-01" },
    { id: "6", subject: "Islamiyat", term: "Final Exams", marksObtained: 87, totalMarks: 100, updatedAt: "2026-12-01" },
  ];
  const s = summarizeParentResults(marks as any);
  expect(s.terms[0].totalObtained).toBe(437);
  expect(s.terms[0].totalMax).toBe(500);
  expect(s.totalObtained).toBe(437);
  expect(s.totalMax).toBe(500);
  expect(s.overallGpa).not.toBeNull();
});
