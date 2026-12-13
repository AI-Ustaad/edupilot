import { dedupeCanonicalMarks } from "@/lib/utils/canonicalMarks";
import { summarizeParentResults } from "@/lib/utils/parentResults";
import { buildTranscript } from "@/lib/utils/transcript";
import { awardListRows } from "@/lib/gap/core";
import { canonicalReceiptNumber, dedupeParentFees } from "@/lib/utils/receipt";
import { isOverdue } from "@/lib/utils/overdue";
const marks=[
 {studentId:"s1",subject:"English",term:"Final Exams",marksObtained:80,totalMarks:100,updatedAt:"2026-12-01"},
 {studentId:"s1",subject:"English",term:"Final",marksObtained:10,totalMarks:100,updatedAt:"2026-11-01"},
 {studentId:"s1",subject:"Maths",term:"Final Exams",marksObtained:75,totalMarks:100,updatedAt:"2026-12-01"},
];
test("canonical marks unify parent/transcript/BISE",()=>{
 expect(dedupeCanonicalMarks(marks as any)).toHaveLength(2);
 const p=summarizeParentResults(marks as any); expect(p.terms[0].totalObtained).toBe(155);
 const tr=buildTranscript({studentId:"s1",fullName:"A"},marks as any); expect(tr.totalObtained).toBe(155);
 const aw=awardListRows(marks as any); expect(aw[0].Obtained).toBe(155);
});
test("receipt canonical + dedupe",()=>{
 expect(canonicalReceiptNumber("RCP-000001","RCP-202612-8OGVNO")).toBe("RCP-202612-8OGVNO");
 const f=dedupeParentFees([{studentId:"s1",feeMonth:"December 2026",status:"paid",amountPaid:5000,receiptNumber:"RCP-000001"},{studentId:"s1",feeMonth:"December 2026",status:"paid",amountPaid:5000,receiptNumber:"RCP-202612-8OGVNO"}]);
 expect(f).toHaveLength(1); expect(f[0].receiptNumber).toBe("RCP-202612-8OGVNO");
});
test("overdue",()=>{ expect(isOverdue("2026-12-10",new Date("2026-12-13"))).toBe(true); expect(isOverdue("2026-12-20",new Date("2026-12-13"))).toBe(false); expect(isOverdue(null)).toBe(false); });
