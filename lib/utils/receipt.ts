/** Canonical receipt: modern RCP-YYYYMM-XXXXXX beats legacy RCP-000001; same source admin+parent. */
export function receiptRank(r?:string|null){ if(!r) return 0; if(/^RCP-\d{6}-[A-Z0-9]{6}$/i.test(r)) return 3; if(/^RCP-/i.test(r)) return 2; return 1; }
export function canonicalReceiptNumber(...vals:(string|null|undefined)[]){ return vals.filter(Boolean).sort((a,b)=>receiptRank(b)-receiptRank(a))[0]||undefined; }
export function dedupeParentFees(fees:any[]){
 const map=new Map<string,any>();
 for(const f of fees||[]){ const k=`${f.studentId||""}|${String(f.feeMonth||"").toLowerCase()}`; const prev=map.get(k);
  if(!prev){map.set(k,f);continue}
  const score=(x:any)=>[String(x.status||"").toLowerCase()==="paid"?1:0,receiptRank(x.receiptNumber),Number(x.amountPaid||0)];
  const a=score(f),b=score(prev); const winner=a.some((v,i)=>v!==b[i]&&a.slice(0,i).every((u,j)=>u===b[j])&&v>b[i])?f:prev;
  map.set(k,{...winner,receiptNumber:canonicalReceiptNumber(f.receiptNumber,prev.receiptNumber)});
 }
 return [...map.values()];
}
