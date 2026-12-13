import { awardListRows } from "@/lib/gap/core";
import { buildTranscript } from "@/lib/utils/transcript";
import { computeClassDistribution } from "@/lib/aggregations/shared-metrics";
import { computeEarlyWarnings } from "@/services/early-warning.service";
import { flattenMenuGroups } from "@/lib/config/menu.config";

describe("audit13 priority", () => {
  it("BISE obtained uses marksObtained and dedupes", () => {
    const rows = awardListRows([
      { studentId:"1", studentName:"Ahmed", classGrade:"Class 1", subject:"English", term:"1st Term", marksObtained:88, totalMarks:100 },
      { studentId:"1", studentName:"Ahmed", classGrade:"Class 1", subject:"English", term:"1st Term", marksObtained:0, totalMarks:100 },
      { studentId:"1", studentName:"Ahmed", classGrade:"Class 1", subject:"Maths", term:"1st Term", marksObtained:92, totalMarks:100 },
    ]);
    expect(rows[0].Obtained).toBe(180); expect(rows[0].Total).toBe(200);
  });
  it("transcript dedupes term+subject duplicates", () => {
    const t = buildTranscript({studentId:"1",fullName:"Ahmed"}, [
      {subject:"English",term:"1st Term",marksObtained:88,totalMarks:100},
      {subject:"English",term:"1st Term",marksObtained:88,totalMarks:100},
      {subject:"English",term:"Final Exams",marksObtained:90,totalMarks:100},
    ]);
    expect(t.totalObtained).toBe(178); expect(t.totalMax).toBe(200);
  });
  it("distribution canonical order A14 B15 C15", () => {
    const mk=(sec:string,n:number)=>Array.from({length:n},()=>({classGrade:"Class 1",section:sec}));
    const d=computeClassDistribution([...mk("C",15),...mk("A",14),...mk("B",15)]);
    expect(d.map(x=>x.value)).toEqual([14,15,15]);
  });
  it("early warning flags past-month unpaid fee without dueDate", () => {
    const flags=computeEarlyWarnings({students:[{id:"1",fullName:"A",classGrade:"Class 1"}],attendance:[],marks:[],
      fees:[{studentId:"1",status:"pending",amount:5000,amountPaid:0,feeMonth:"November 2026"}],today:"2026-12-13"});
    expect(flags).toHaveLength(1); expect(flags[0].reasons).toContain("fee-overdue");
  });
  it("menu flatten excludes parent/super-admin", () => {
    const items=flattenMenuGroups();
    expect(items.some(i=>i.path.startsWith("/parent/")||i.path.startsWith("/super-admin"))).toBe(false);
  });
});
