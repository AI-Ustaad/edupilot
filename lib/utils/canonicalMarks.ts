import { normalizeTerm, canonicalizeSubject } from "@/lib/utils/formatClassLabel";
import { normalizeAcademicYearName } from "@/lib/utils/academic-year";
export interface CanonicalMarkInput { id?:string; studentId?:string; subject?:string; term?:string; examType?:string; academicYear?:string; marksObtained?:number|string; obtainedMarks?:number|string; theoryObtained?:number|string; practicalObtained?:number|string; totalMarks?:number|string; maxMarks?:number|string; updatedAt?:string|Date; createdAt?:string|Date; deleted?:boolean; [k:string]:any }
const ts=(v:any)=>{const t=v instanceof Date?v.getTime():Date.parse(v||"");return Number.isNaN(t)?0:t};
export function canonicalMarkKey(m:CanonicalMarkInput, includeStudent=false){
 const year=m.academicYear?normalizeAcademicYearName(m.academicYear):"";
 return `${includeStudent?(m.studentId||"")+"|":""}${year}|${normalizeTerm(m.term||m.examType||"Final Exams")}|${canonicalizeSubject(m.subject||"Subject").toLowerCase()}`;
}
/** One canonical mark per student/year/term/subject: real mark beats 0/0 placeholder, then latest updated/created. Shared by parent results, transcript, BISE award list. */
export function dedupeCanonicalMarks<T extends CanonicalMarkInput>(marks:T[]|undefined|null, includeStudent=false):T[]{
 const map=new Map<string,T>();
 for(const m of marks||[]){ if(!m||m.deleted) continue; const k=canonicalMarkKey(m,includeStudent); const prev=map.get(k);
  if(!prev){map.set(k,m);continue}
  const real=(x:T)=>Number(x.totalMarks??x.maxMarks??0)>0?1:0;
  const score=(x:T)=>[real(x),ts(x.updatedAt),ts(x.createdAt)];
  const a=score(m),b=score(prev);
  if(a.some((v,i)=>v!==b[i]&&a.slice(0,i).every((u,j)=>u===b[j])&&v>b[i])) map.set(k,m);
 }
 return [...map.values()];
}
