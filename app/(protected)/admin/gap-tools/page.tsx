"use client";
import React, { useEffect, useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Rocket, CreditCard, Mail, Users, Award, ShieldCheck, GraduationCap, MessageCircle, Printer, Download, Plus, Trash2 } from "lucide-react";
import RequirePermission from "@/components/RequirePermission";
import { PERMISSIONS } from "@/lib/auth/permissions";
import apiClient from "@/lib/api/client";
import { safeObject, safeArray } from "@/lib/api/safeResponse";
import { PageHeader, ColourTabs, KpiCard } from "@/components/ui/design-system";
import WhatsAppButton from "@/components/gap/WhatsAppButton";
import { WA_TEMPLATES, DEFAULT_COMPLIANCE_ITEMS } from "@/lib/gap/core";
import { useToast } from "@/components/ToastProvider";
import ConfirmDeleteModal from "@/components/ui/ConfirmDeleteModal";

// Gap points 2–10 (Dec 2026): fee rails, email checklist, defaulters +
// family billing + challan, BISE pack, compliance tracker, academy mode,
// free WhatsApp (wa.me) — all code-side, no paid service required.
type Tab = "rails" | "email" | "defaulters" | "bise" | "compliance" | "academy" | "whatsapp";
const money = (n: number) => `Rs ${Number(n || 0).toLocaleString()}`;

function downloadCsv(name: string, csv: string) {
  const url = URL.createObjectURL(new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a"); a.href = url; a.download = name; a.click();
  URL.revokeObjectURL(url);
}
function printChallan(s: any, settings: any) {
  const c = s.challan || {};
  const w = window.open("", "_blank");
  if (!w) return;
  const copy = (label: string) => `
    <div style="border:2px solid #111;padding:16px;width:48%;font-family:serif">
      <div style="text-align:center;font-family:'Noto Nastaliq Urdu',serif;font-size:20px">فیس چالان</div>
      <h3 style="text-align:center;margin:4px 0">${settings?.raastMerchantName || "School"} — Fee Challan (${label})</h3>
      <p>Student: <b>${s.name}</b> &nbsp; Class: ${s.classGrade || "—"} &nbsp; Roll: ${s.rollNumber ?? "—"}</p>
      <p>Guardian: ${s.guardianName || "—"} &nbsp; Month: ${s.latestFee?.feeMonth || "—"} &nbsp; Due: ${s.latestFee?.dueDate || "—"}</p>
      <p>Amount payable: <b>${money(c.outstanding || 0)}</b></p>
      ${c.consumerNumber ? `<p>1BILL Consumer No: <b style="font-size:18px;letter-spacing:1px">${c.consumerNumber}</b></p>` : "<p><i>1BILL consumer number not configured yet</i></p>"}
      ${c.raastPayload ? `<p style="word-break:break-all;font-size:11px">Raast QR payload: ${c.raastPayload}</p>` : ""}
      <p style="margin-top:32px">Bank stamp / signature: ______________________</p>
    </div>`;
  w.document.write(`<html><head><title>Fee Challan — ${s.name}</title><link href="https://fonts.googleapis.com/css2?family=Noto+Nastaliq+Urdu&display=swap" rel="stylesheet"></head>
    <body style="display:flex;gap:16px;padding:16px">${copy("Bank Copy")}${copy("Student Copy")}<script>window.print()</script></body></html>`);
  w.document.close();
}

export default function GapToolsPage() {
  const [tab, setTab] = useState<Tab>("rails");
  // Deep links: /admin/gap-tools?tab=academy | ?tab=defaulters (promise-to-pay)
  useEffect(() => {
    const t = new URLSearchParams(window.location.search).get("tab");
    if (t && ["rails","email","defaulters","bise","compliance","academy","whatsapp"].includes(t)) setTab(t as Tab);
  }, []);
  const qc = useQueryClient();
  const { showToast } = useToast();
  const { data, isLoading } = useQuery({
    queryKey: ["gap-insights"],
    queryFn: async () => safeObject(await apiClient.get("/gap/insights")),
  });
  const d: any = data || {};
  const settings = d.settings || {};
  const [form, setForm] = useState<any>({});
  const saveSettings = useMutation({
    mutationFn: async (patch: any) => apiClient.put("/gap/settings", patch),
    onSuccess: () => { showToast("Settings saved", "success"); qc.invalidateQueries({ queryKey: ["gap-insights"] }); },
    onError: () => showToast("Save failed", "error"),
  });
  const addItem = useMutation({
    mutationFn: async ({ name, body }: any) => apiClient.post(`/gap/collections/${name}`, body),
    onSuccess: () => { showToast("Added", "success"); qc.invalidateQueries({ queryKey: ["gap-insights"] }); },
    onError: () => showToast("Add failed", "error"),
  });
  const [newItem, setNewItem] = useState<any>({});
  const [itemToDelete, setItemToDelete] = useState<{ name: string; id: string; label: string } | null>(null);
  const deleteItem = useMutation({
    mutationFn: async ({ name, id }: any) => apiClient.delete(`/gap/collections/${name}?id=${encodeURIComponent(id)}`),
    onSuccess: () => { showToast("Deleted", "success"); qc.invalidateQueries({ queryKey: ["gap-insights"] }); },
    onError: () => showToast("Delete failed", "error"),
  });
  const [statement, setStatement] = useState("");
  const [recon, setRecon] = useState<any>(null);
  const ageing = d.ageing || {};
  const totalDefaulter = useMemo(() => ["current", "d30", "d60", "d90", "d90plus"].reduce((s, k) => s + (ageing[k]?.amount || 0), 0), [d]);

  const field = (label: string, key: string, hint: string) => (
    <label className="block text-sm font-semibold text-slate-700">{label}
      <input className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2" placeholder={hint}
        defaultValue={settings[key] || ""} onChange={(e) => setForm({ ...form, [key]: e.target.value })} />
      <span className="text-xs font-normal text-slate-400">{settings[key] ? "Configured" : "Not configured — owner step"}</span>
    </label>
  );

  return (
    <RequirePermission permissions={[PERMISSIONS.fees.view]}>
      <div className="p-4 md:p-6 max-w-7xl mx-auto">
        <PageHeader title="Growth Tools" subtitle="Fee rails · defaulters · BISE · compliance · academy · free WhatsApp" icon={<Rocket />} />
        <ColourTabs ariaLabel="Growth tools" value={tab} onChange={(v) => setTab(v as Tab)} tabs={[
          { id: "rails", label: "Fee Rails", icon: <CreditCard size={16} /> },
          { id: "email", label: "Email Alerts", icon: <Mail size={16} /> },
          { id: "defaulters", label: "Defaulters & Challan", icon: <Users size={16} /> },
          { id: "bise", label: "BISE Board Pack", icon: <Award size={16} /> },
          { id: "compliance", label: "Compliance", icon: <ShieldCheck size={16} /> },
          { id: "academy", label: "Academy Mode", icon: <GraduationCap size={16} /> },
          { id: "whatsapp", label: "WhatsApp (Free)", icon: <MessageCircle size={16} /> },
        ]} />
        {isLoading ? <p className="mt-8 text-slate-500 font-medium">Loading…</p> : (
          <div className="mt-6 space-y-6">
            {tab === "rails" && (
              <section className="bg-white rounded-2xl shadow p-6 space-y-5">
                <h2 className="text-xl font-black">1BILL · Raast QR · JazzCash / Easypaisa</h2>
                <p className="text-sm text-slate-500">Code is ready. Merchant accounts are owner steps: 1BILL prefix comes from your aggregator/bank, Raast merchant ID from your bank, JazzCash/Easypaisa secrets stay in Vercel env (see Online Payments page: JazzCash {d.gateways?.jazzcash?.configured ? "configured" : "missing credentials"}, Easypaisa {d.gateways?.easypaisa?.configured ? "configured" : "missing credentials"}).</p>
                <div className="grid md:grid-cols-2 gap-4">
                  {field("1BILL biller prefix", "oneBillPrefix", "e.g. 12345")}
                  {field("Raast merchant ID / IBAN alias", "raastMerchantId", "from your bank")}
                  {field("Merchant / school name on challan", "raastMerchantName", "School name")}
                  {field("JazzCash merchant ID (display)", "jazzcashMerchantId", "optional")}
                  {field("Easypaisa merchant ID (display)", "easypaisaMerchantId", "optional")}
                  {field("School WhatsApp number", "schoolWhatsApp", "03xx-xxxxxxx")}
                </div>
                <button className="rounded-xl bg-blue-600 px-5 py-2.5 font-bold text-white hover:bg-blue-700"
                  onClick={() => saveSettings.mutate(form)}>Save merchant settings</button>
                <div className="border-t pt-5 space-y-3">
                  <h3 className="font-black">Statement reconciliation</h3>
                  <p className="text-sm text-slate-500">Paste statement lines as <code>reference,amount</code> — matched against consumer numbers / receipt refs of students with dues.</p>
                  <textarea className="w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-sm" rows={4} value={statement}
                    onChange={(e) => setStatement(e.target.value)} placeholder={"12345000006781,5000"} />
                  <button className="rounded-xl bg-emerald-600 px-5 py-2.5 font-bold text-white hover:bg-emerald-700" onClick={async () => {
                    const lines = statement.split("\n").filter(Boolean).map((l) => { const [reference, amount] = l.split(","); return { reference: (reference || "").trim(), amount: Number(amount || 0) }; });
                    const res: any = await apiClient.post("/gap/insights", { statement: lines });
                    setRecon(safeObject(res));
                  }}>Reconcile</button>
                  {recon && <p className="text-sm font-semibold">Matched {recon.matched?.length || 0} · Amount mismatch {recon.amountMismatch?.length || 0} · Unmatched {recon.unmatched?.length || 0}</p>}
                </div>
              </section>
            )}

            {tab === "email" && (
              <section className="bg-white rounded-2xl shadow p-6 space-y-4">
                <h2 className="text-xl font-black">Email alerts — domain verification checklist</h2>
                <p className="text-sm">Sender: <b>{d.email?.from}</b> · API key: <b>{d.email?.apiKeyConfigured ? "configured" : "missing"}</b> · RESEND_FROM_EMAIL: <b>{d.email?.fromEnvConfigured ? "set" : "not set (default sender)"}</b></p>
                <ol className="list-decimal ml-6 space-y-2 text-sm text-slate-700">
                  {(d.email?.checklist || []).map((c: string) => <li key={c}>{c}</li>)}
                </ol>
                <a href="/admin/alerts" className="inline-block rounded-xl bg-blue-600 px-5 py-2.5 font-bold text-white hover:bg-blue-700">Open Email Alerts — send test &amp; view delivery log</a>
              </section>
            )}

            {tab === "defaulters" && (
              <section className="space-y-6">
                <div>
                  <h2 className="text-xl font-black">Defaulter ageing — {d.ageingMeta?.monthLabel || "current month"} (current month)</h2>
                  <p className="text-sm text-slate-500">Total {money(totalDefaulter)} across {d.ageingMeta?.currentMonthRecords ?? 0} records — reconciles with dashboard pending for {d.ageingMeta?.monthLabel || "this month"} ({money(d.ageingMeta?.currentMonthPending)}), one record per student per month. All periods combined: {money(d.ageingMeta?.allPeriodsPending)} across {d.ageingMeta?.allPeriodsRecords ?? 0} records{(d.ageingMeta?.months || []).length ? ` (${(d.ageingMeta.months as string[]).join(", ")})` : ""}.</p>
                </div>
                <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
                  <KpiCard title="Current dues" value={money(ageing.current?.amount)} subtitle={`${ageing.current?.count || 0} records`} tone="cyan" />
                  <KpiCard title="1–30 days overdue" value={money(ageing.d30?.amount)} subtitle={`${ageing.d30?.count || 0} records`} tone="amber" />
                  <KpiCard title="31–60 days overdue" value={money(ageing.d60?.amount)} subtitle={`${ageing.d60?.count || 0} records`} tone="pink" />
                  <KpiCard title="61–90 days overdue" value={money(ageing.d90?.amount)} subtitle={`${ageing.d90?.count || 0} records`} tone="violet" />
                  <KpiCard title="90+ days overdue" value={money(ageing.d90plus?.amount)} subtitle={`${ageing.d90plus?.count || 0} records`} tone="red" />
                </div>
                <div className="bg-white rounded-2xl shadow p-6">
                  <h2 className="text-xl font-black mb-1">Family billing (siblings grouped)</h2>
                  <p className="text-sm text-slate-500 mb-4">Family totals cover all periods ({money(d.ageingMeta?.allPeriodsPending)}). WhatsApp button is free (manual send). Challan prints bank + student copies with Nastaliq heading.</p>
                  <div className="overflow-x-auto"><table className="w-full text-sm">
                    <thead><tr className="text-left text-slate-500"><th className="py-2">Guardian</th><th>Children</th><th>Outstanding</th><th>Actions</th></tr></thead>
                    <tbody>{safeArray(d.families).filter((f: any) => f.totalOutstanding > 0).map((f: any, i: number) => (
                      <tr key={i} className="border-t">
                        <td className="py-2 font-semibold">{f.guardianName}<div className="text-xs text-slate-400">{f.guardianPhone || "no mobile"}</div></td>
                        <td>{f.children.map((c: any) => `${c.name} (${money(c.outstanding)})`).join(", ")}</td>
                        <td className="font-black whitespace-nowrap">{money(f.totalOutstanding)}</td>
                        <td><WhatsAppButton phone={f.guardianPhone} label="Fee reminder"
                          message={WA_TEMPLATES.feeDue(settings.raastMerchantName || "School", f.children.map((c: any) => c.name).join(", "), f.totalOutstanding, "this month")} /></td>
                      </tr>))}</tbody>
                  </table></div>
                </div>
                <div className="bg-white rounded-2xl shadow p-6">
                  <h2 className="text-xl font-black mb-4">Printable challan per student</h2>
                  <div className="flex flex-wrap gap-2">
                    {safeArray(d.students).filter((s: any) => (s.challan?.outstanding || 0) > 0).slice(0, 60).map((s: any) => (
                      <button key={s.id} onClick={() => printChallan(s, settings)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-semibold hover:bg-slate-50">
                        <Printer size={14} /> {s.name || `Roll ${s.rollNumber ?? s.id}`} · {money(s.challan.outstanding)}
                      </button>
                    ))}
                  </div>
                  <div className="mt-6 border-t pt-4 flex flex-wrap gap-3 items-end">
                    <label className="text-sm font-semibold">Promise-to-pay: student name
                      <input className="mt-1 block rounded-xl border border-slate-300 px-3 py-2" onChange={(e) => setNewItem({ ...newItem, studentName: e.target.value })} /></label>
                    <label className="text-sm font-semibold">Promised date
                      <input type="date" className="mt-1 block rounded-xl border border-slate-300 px-3 py-2" onChange={(e) => setNewItem({ ...newItem, promisedDate: e.target.value })} /></label>
                    <label className="text-sm font-semibold">Amount
                      <input type="number" className="mt-1 block rounded-xl border border-slate-300 px-3 py-2" onChange={(e) => setNewItem({ ...newItem, amount: Number(e.target.value) })} /></label>
                    <button className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-4 py-2.5 font-bold text-white"
                      onClick={() => addItem.mutate({ name: "promise-to-pay", body: { ...newItem, status: "promised" } })}><Plus size={16} /> Record promise</button>
                  </div>
                  <ul className="text-sm space-y-1 mt-3">{safeArray(d.promises).map((pr: any) => (
                    <li key={pr.id} className="flex items-center gap-2 font-semibold">{pr.studentName || "Student"} · {pr.promisedDate || ""} · {money(pr.amount)}
                      <button aria-label="Delete promise" className="text-red-500 hover:text-red-700" onClick={() => setItemToDelete({ name: "promise-to-pay", id: pr.id, label: `Promise for ${pr.studentName || "student"}` })}><Trash2 size={15} /></button>
                    </li>))}</ul>
                </div>
              </section>
            )}

            {tab === "bise" && (
              <section className="bg-white rounded-2xl shadow p-6 space-y-5">
                <h2 className="text-xl font-black">BISE board pack</h2>
                <label className="text-sm font-semibold">Grading scheme
                  <select className="ml-3 rounded-xl border border-slate-300 px-3 py-2" defaultValue={settings.gradingScheme || "old"}
                    onChange={(e) => saveSettings.mutate({ gradingScheme: e.target.value })}>
                    <option value="old">Old (A-1 … F)</option>
                    <option value="new10">New 10-point (A++ … F) — verify per board/session</option>
                  </select></label>
                <div className="flex flex-wrap gap-3">
                  <button className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-5 py-2.5 font-bold text-white" onClick={() => downloadCsv("bise-registration.csv", d.bise?.registrationCsv || "")}><Download size={16} /> Registration data (CSV/Excel)</button>
                  <button className="inline-flex items-center gap-2 rounded-xl bg-violet-600 px-5 py-2.5 font-bold text-white" onClick={() => downloadCsv("bise-award-list.csv", d.bise?.awardCsv || "")}><Download size={16} /> Award list (CSV/Excel)</button>
                </div>
                <p className="text-sm text-slate-500">Award list uses theory + practical marks where entered (marks records support theoryObtained / practicalObtained). Board roll / registration numbers export when present on student records — never invented.</p>
                <div className="overflow-x-auto"><table className="w-full text-sm">
                  <thead><tr className="text-left text-slate-500"><th className="py-2">Position</th><th>Student</th><th>Obtained</th><th>Percent</th><th>Grade</th></tr></thead>
                  <tbody>{safeArray(d.bise?.awardRows).map((r: any) => (
                    <tr key={r.Position} className="border-t"><td className="py-2 font-black">{r.Position}</td><td>{r.StudentName}</td><td>{r.Obtained}/{r.Total}</td><td>{r.Percent}%</td><td className="font-bold">{r.Grade}</td></tr>
                  ))}</tbody></table></div>
              </section>
            )}

            {tab === "compliance" && (
              <section className="bg-white rounded-2xl shadow p-6 space-y-5">
                <h2 className="text-xl font-black">PEPRIS / SED compliance tracker</h2>
                <div className="flex flex-wrap gap-3">
                  <button className="rounded-xl bg-blue-600 px-5 py-2.5 font-bold text-white" onClick={() => DEFAULT_COMPLIANCE_ITEMS.filter((c) => !safeArray(d.compliance).some((x: any) => x.title === c.title)).forEach((c) => addItem.mutate({ name: "compliance", body: { ...c, status: "pending" } }))}>Add standard checklist</button>
                  <button className="inline-flex items-center gap-2 rounded-xl bg-violet-600 px-5 py-2.5 font-bold text-white" onClick={() => downloadCsv("sed-compliance.csv",
                    "Title,Category,DueDate,Status\n" + safeArray(d.compliance).map((c: any) => `"${c.title}","${c.category || ""}","${c.dueDate || ""}","${c.computedStatus}"`).join("\n"))}><Download size={16} /> SED export (CSV)</button>
                </div>
                <div className="space-y-2">
                  {safeArray(d.compliance).map((c: any) => (
                    <div key={c.id} className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 px-4 py-3">
                      <span className="font-semibold flex-1">{c.title} <span className="text-xs text-slate-400">({c.category})</span></span>
                      <span className={`px-2 py-1 rounded-full text-xs font-black ${c.computedStatus === "overdue" ? "bg-red-100 text-red-700" : c.computedStatus === "due-soon" ? "bg-amber-100 text-amber-700" : c.computedStatus === "done" ? "bg-green-100 text-green-700" : "bg-slate-100 text-slate-600"}`}>{c.computedStatus}</span>
                      <input type="date" className="rounded-lg border border-slate-300 px-2 py-1 text-sm" defaultValue={c.dueDate || ""}
                        onChange={async (e) => { await apiClient.put("/gap/collections/compliance", { id: c.id, dueDate: e.target.value }); qc.invalidateQueries({ queryKey: ["gap-insights"] }); }} />
                      <button className="rounded-lg bg-emerald-600 px-3 py-1.5 text-sm font-bold text-white"
                        onClick={async () => { await apiClient.put("/gap/collections/compliance", { id: c.id, status: c.status === "done" ? "pending" : "done" }); qc.invalidateQueries({ queryKey: ["gap-insights"] }); }}>
                        {c.status === "done" ? "Reopen" : "Mark done"}</button>
                    </div>
                  ))}
                  {safeArray(d.compliance).length === 0 && <p className="text-slate-500 text-sm">Checklist could not be seeded automatically — use “Add standard checklist” above.</p>}
                </div>
              </section>
            )}

            {tab === "academy" && (
              <section className="space-y-6">
                <div className="bg-white rounded-2xl shadow p-6 space-y-4">
                  <h2 className="text-xl font-black">Tenant mode</h2>
                  <p className="text-sm text-slate-500">School mode is the default and unchanged. Academy mode unlocks batches, test series rankings and per-lecture teacher pay below.</p>
                  <div className="flex gap-3">
                    {(["school", "academy"] as const).map((m) => (
                      <button key={m} onClick={() => saveSettings.mutate({ tenantMode: m })}
                        className={`rounded-xl px-5 py-2.5 font-bold capitalize ${(settings.tenantMode || "school") === m ? "bg-blue-600 text-white" : "border border-slate-300"}`}>{m}</button>
                    ))}
                  </div>
                </div>
                <div className="bg-white rounded-2xl shadow p-6 space-y-4">
                  <h3 className="font-black">Batches</h3>
                  <div className="flex flex-wrap gap-3 items-end">
                    <label className="text-sm font-semibold">Batch name<input className="mt-1 block rounded-xl border border-slate-300 px-3 py-2" onChange={(e) => setNewItem({ ...newItem, batchName: e.target.value })} /></label>
                    <label className="text-sm font-semibold">Subject<input className="mt-1 block rounded-xl border border-slate-300 px-3 py-2" onChange={(e) => setNewItem({ ...newItem, batchSubject: e.target.value })} /></label>
                    <button className="rounded-xl bg-emerald-600 px-4 py-2.5 font-bold text-white" onClick={() => addItem.mutate({ name: "academy-batches", body: { name: newItem.batchName, subject: newItem.batchSubject } })}>Add batch</button>
                  </div>
                  <ul className="text-sm space-y-1">{safeArray(d.academy?.batches).map((b: any) => <li key={b.id} className="flex items-center gap-2 font-semibold">{b.name} <span className="text-slate-400">· {b.subject || ""}</span><button aria-label={`Delete batch ${b.name}`} className="text-red-500 hover:text-red-700" onClick={() => setItemToDelete({ name: "academy-batches", id: b.id, label: `Batch ${b.name}` })}><Trash2 size={15} /></button></li>)}</ul>
                  <h3 className="font-black pt-2">Test series rankings</h3>
                  {safeArray(d.academy?.tests).map((t: any) => (
                    <div key={t.id}><p className="font-semibold text-sm">{t.name}</p>
                      <ol className="text-sm ml-5 list-decimal">{(t.rankings || []).map((r: any) => <li key={r.studentId}>{r.studentName} — {r.obtained}/{r.total} ({r.percent}%) · Rank {r.rank}</li>)}</ol></div>
                  ))}
                  {safeArray(d.academy?.tests).length === 0 && <p className="text-sm text-slate-500">No test series yet. Tests are stored via the academy-tests collection (name + results array).</p>}
                  <h3 className="font-black pt-2">Per-lecture teacher pay</h3>
                  <div className="flex flex-wrap gap-3 items-end">
                    <label className="text-sm font-semibold">Teacher<input className="mt-1 block rounded-xl border border-slate-300 px-3 py-2" onChange={(e) => setNewItem({ ...newItem, teacherName: e.target.value })} /></label>
                    <label className="text-sm font-semibold">Rate / lecture<input type="number" className="mt-1 block rounded-xl border border-slate-300 px-3 py-2" onChange={(e) => setNewItem({ ...newItem, rate: Number(e.target.value) })} /></label>
                    <label className="text-sm font-semibold">Lectures<input type="number" className="mt-1 block rounded-xl border border-slate-300 px-3 py-2" onChange={(e) => setNewItem({ ...newItem, count: Number(e.target.value) })} /></label>
                    <button className="rounded-xl bg-emerald-600 px-4 py-2.5 font-bold text-white" onClick={() => addItem.mutate({ name: "academy-lectures", body: { teacherId: newItem.teacherName, teacherName: newItem.teacherName, ratePerLecture: newItem.rate || 0, count: newItem.count || 1 } })}>Record lectures</button>
                  </div>
                  <ul className="text-sm space-y-1">{safeArray(d.academy?.lecturePay).map((p: any) => <li key={p.teacherId} className="font-semibold">{p.teacherName}: {p.lectures} lectures · {money(p.amount)}</li>)}</ul>
                  <ul className="text-sm space-y-1">{safeArray(d.academy?.lectures).map((l: any) => <li key={l.id} className="flex items-center gap-2 text-slate-600">{l.teacherName}: {l.count || 1} lecture(s) @ {money(l.ratePerLecture)}<button aria-label="Delete lecture record" className="text-red-500 hover:text-red-700" onClick={() => setItemToDelete({ name: "academy-lectures", id: l.id, label: `Lecture record for ${l.teacherName}` })}><Trash2 size={15} /></button></li>)}</ul>
                </div>
              </section>
            )}

            {tab === "whatsapp" && (
              <section className="bg-white rounded-2xl shadow p-6 space-y-4">
                <h2 className="text-xl font-black">WhatsApp — free jugaar (honest)</h2>
                <ul className="list-disc ml-6 space-y-2 text-sm text-slate-700">
                  <li><b>wa.me buttons (built in):</b> fee/defaulter/admissions screens open WhatsApp with a prefilled Urdu message — staff taps Send. Free, zero ban risk, one parent at a time. This is manual, not automatic alerts.</li>
                  <li><b>Broadcast lists (free):</b> WhatsApp Business app lists up to 256 contacts — only parents who saved the school number receive them. Ask parents to save the number (admission form + gate QR poster).</li>
                  <li><b>Community / Channel (free):</b> general notices only — never individual fees/marks (privacy).</li>
                  <li><b>Automatic alerts = paid:</b> official Meta Cloud API utility templates (~Rs 4–5/message in Pakistan at current reported rates — verify before quoting). Parent-initiated replies get 1,000 free service messages/month per number.</li>
                  <li><b>Never:</b> unofficial Baileys/whatsapp-web.js automation — ban risk lands on the school&apos;s own number; not built here on purpose.</li>
                </ul>
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 space-y-3">
                  <h3 className="font-black">Guardian contact quality — who cannot be reached?</h3>
                  <p className="text-sm text-slate-700">
                    {d.guardianContacts ? <>Of {d.guardianContacts.totalStudents} students: <b>{d.guardianContacts.reachableByEmail}</b> guardians reachable by email, <b>{d.guardianContacts.reachableByMobile}</b> by valid 11-digit mobile, <b>{d.guardianContacts.fullyReachable}</b> by both. Missing email: {d.guardianContacts.counts?.["missing-email"] ?? 0} · invalid email: {d.guardianContacts.counts?.["invalid-email"] ?? 0} · missing mobile: {d.guardianContacts.counts?.["missing-mobile"] ?? 0} · legacy 10-digit mobile (one digit missing — correct by hand, never guessed): {d.guardianContacts.counts?.["legacy-mobile"] ?? 0} · invalid mobile: {d.guardianContacts.counts?.["invalid-mobile"] ?? 0}.</> : "Contact report unavailable."}
                  </p>
                  {safeArray(d.guardianContacts?.rows).length > 0 && (
                    <>
                      <div className="max-h-64 overflow-auto rounded-lg bg-white">
                        <table className="w-full text-left text-sm">
                          <thead><tr className="border-b"><th className="py-2 pr-2">Student</th><th className="py-2 pr-2">Guardian</th><th className="py-2 pr-2">Email on file</th><th className="py-2 pr-2">Mobile on file</th><th className="py-2">Issue</th></tr></thead>
                          <tbody>{safeArray(d.guardianContacts.rows).slice(0, 100).map((r: any) => (
                            <tr key={r.studentId} className="border-b last:border-0"><td className="py-2 pr-2 font-semibold">{r.studentName}{r.classGrade ? ` · ${r.classGrade}` : ""}</td><td className="py-2 pr-2">{r.guardianName || "—"}</td><td className="py-2 pr-2 break-all">{r.guardianEmail || "—"}</td><td className="py-2 pr-2">{r.guardianPhone || "—"}</td><td className="py-2">{(r.issues || []).join(", ")}</td></tr>
                          ))}</tbody>
                        </table>
                      </div>
                      <button className="inline-flex items-center gap-2 rounded-xl bg-amber-600 px-5 py-2.5 font-bold text-white" onClick={() => downloadCsv("guardian-contact-fixes.csv",
                        "Student,Class,Roll,Guardian,Email,Mobile,Issues\n" + safeArray(d.guardianContacts.rows).map((r: any) => `"${r.studentName}","${r.classGrade || ""}","${r.rollNumber ?? ""}","${r.guardianName || ""}","${r.guardianEmail || ""}","${r.guardianPhone || ""}","${(r.issues || []).join("; ")}"`).join("\n"))}>
                        <Download size={16} /> Export contact-fix list (CSV)</button>
                      <p className="text-xs text-slate-500">Fix each record in Students → Edit with the guardian&apos;s real email/mobile from the admission register. Do not invent a digit for a legacy 10-digit number.</p>
                    </>
                  )}
                </div>
                <button className="inline-flex items-center gap-2 rounded-xl bg-green-600 px-5 py-2.5 font-bold text-white" onClick={() => downloadCsv("parent-contacts-broadcast.csv",
                  "Student,Guardian,Mobile\n" + safeArray(d.students).map((s: any) => `"${s.name}","${s.guardianName || ""}","${s.guardianPhone || ""}"`).join("\n"))}>
                  <Download size={16} /> Export parent contacts for broadcast lists</button>
              </section>
            )}
          </div>
        )}
      </div>
      <ConfirmDeleteModal
        isOpen={!!itemToDelete}
        itemName={itemToDelete?.label}
        isDeleting={deleteItem.isPending}
        onConfirm={() => { if (itemToDelete) deleteItem.mutate(itemToDelete, { onSettled: () => setItemToDelete(null) }); }}
        onCancel={() => setItemToDelete(null)}
      />
    </RequirePermission>
  );
}
