/** Canonical receipt: modern RCP-YYYYMM-XXXXXX beats legacy RCP-000001; same source admin+parent. */
export function receiptRank(r?:string|null){ if(!r) return 0; if(/^RCP-\d{6}-[A-Z0-9]{6}$/i.test(r)) return 3; if(/^RCP-/i.test(r)) return 2; return 1; }
export function canonicalReceiptNumber(...vals:(string|null|undefined)[]){ return vals.filter(Boolean).sort((a,b)=>receiptRank(b)-receiptRank(a))[0]||undefined; }

const MONTHS=["January","February","March","April","May","June","July","August","September","October","November","December"];
const MONTH_INDEX:Record<string,number>={january:0,jan:0,february:1,feb:1,march:2,mar:2,april:3,apr:3,may:4,june:5,jun:5,july:6,jul:6,august:7,aug:7,september:8,sep:8,sept:8,october:9,oct:9,november:10,nov:10,december:11,dec:11};

/** Canonical "Month YYYY" for any stored feeMonth spelling ("December",
 * "Dec 2026", "2026-12", "12/2026"); bare month defaults to 2026, the
 * same rule as canonicalFeeMonthLabel in shared-metrics. Null if unknown. */
export function canonicalParentFeeMonth(value:unknown):string|null{
 const raw=String(value??"").trim(); if(!raw) return null;
 let m=/^(\d{4})[-/](\d{1,2})/.exec(raw);
 if(m){ const idx=Number(m[2])-1; return idx>=0&&idx<12?`${MONTHS[idx]} ${m[1]}`:null; }
 m=/^(\d{1,2})[-/](\d{4})$/.exec(raw);
 if(m){ const idx=Number(m[1])-1; return idx>=0&&idx<12?`${MONTHS[idx]} ${m[2]}`:null; }
 const parts=raw.replace(/[-,]/g," ").split(/\s+/).filter(Boolean);
 const idx=MONTH_INDEX[(parts[0]||"").toLowerCase()];
 if(idx===undefined) return null;
 const year=/^\d{4}$/.test(parts[1]||"")?parts[1]:"2026";
 return `${MONTHS[idx]} ${year}`;
}

/** One canonical record per student+month at the assessed amount.
 * Live defect: December showed Rs 20,000 Paid — duplicates under month
 * spellings survived raw-string dedupe and an inflated amountPaid was
 * preferred. Winner: paid > receipt rank > recency (never the larger
 * amountPaid); amountPaid capped at assessed so parent totals reconcile
 * with admin collected for the child. */
export function dedupeParentFees(fees:any[]){
 const map=new Map<string,any>();
 const recency=(x:any)=>{ const t=Date.parse(x?.updatedAt||x?.createdAt||x?.paidAt||""); return Number.isNaN(t)?0:t; };
 for(const f of fees||[]){
  const month=canonicalParentFeeMonth(f.feeMonth??f.financial?.feeMonth??f.month);
  const k=`${f.studentId||""}|${month||String(f.feeMonth||"").toLowerCase()}`;
  const prev=map.get(k);
  if(!prev){map.set(k,f);continue}
  const score=(x:any)=>[String(x.status||"").toLowerCase()==="paid"?1:0,receiptRank(x.receiptNumber),recency(x)];
  const a=score(f),b=score(prev);
  const winner=a.some((v,i)=>v!==b[i]&&a.slice(0,i).every((u,j)=>u===b[j])&&v>b[i])?f:prev;
  map.set(k,{...winner,receiptNumber:canonicalReceiptNumber(f.receiptNumber,prev.receiptNumber)});
 }
 return [...map.values()].map((f:any)=>{
  const month=canonicalParentFeeMonth(f.feeMonth??f.financial?.feeMonth??f.month);
  const assessed=Number(f.amount??f.financial?.amount??0)||0;
  const isPaid=String(f.status||"").toLowerCase()==="paid";
  let paid=Number(f.amountPaid??f.financial?.amountPaid??0)||0;
  if(assessed>0) paid=Math.min(paid,assessed);
  if(isPaid&&paid===0&&assessed>0) paid=assessed;
  return {...f,feeMonth:month||f.feeMonth,amountPaid:paid,amountDue:isPaid?0:Math.max(0,(assessed||paid)-paid)};
 });
}

export function parentFeeTotals(fees:any[]){
 const canonical=dedupeParentFees(fees);
 let paidTotal=0,dueTotal=0;
 for(const f of canonical){ paidTotal+=Number(f.amountPaid)||0; dueTotal+=Number(f.amountDue)||0; }
 return {paidTotal,dueTotal,fees:canonical};
}
