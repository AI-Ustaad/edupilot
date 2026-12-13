"use client";
import { useEffect, useState } from "react";
import { AlertCircle, Building2, Loader2, Plus, RefreshCw, Trash2, Users } from "lucide-react";
import ConfirmDeleteModal from "@/components/ui/ConfirmDeleteModal";
import { extractErrorMessage } from "@/lib/api/errorMessage";
import apiClient from "@/lib/api/client";
import { useStaffDirectory } from "@/hooks/useStaff";
import { countStaffByDepartment } from "@/lib/aggregations/shared-metrics";

/**
 * N38 follow-up — Departments page must render the SAME list Config counts.
 *
 * The page used to render from useStaffAnalytics() (GET /staff/analytics)
 * with NO loading state and NO error UI: any query failure — e.g. the 15 s
 * axios timeout on a cold serverless start, never retried because
 * refetchOnMount is false — rendered exactly as "No department data
 * available", while Config showed 1. The page now fetches the staff
 * directory — the endpoint that demonstrably works live — and counts
 * departments client-side with the shared countStaffByDepartment helper
 * (unassigned staff -> "General"), the same rule Config's count uses.
 * Loading and error states are distinct from the empty state, with Retry,
 * so a failed fetch can never again masquerade as "no data".
 */
export default function StaffDepartmentsPage() {
  const { data: result, isLoading, error, refetch } = useStaffDirectory({ limit: 1000 });
  const [extra, setExtra] = useState<{ id: string; name: string }[]>([]);
  const [deptToDelete, setDeptToDelete] = useState<{ id: string; name: string } | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [newName, setNewName] = useState("");
  const [creating, setCreating] = useState(false);
  const [msg, setMsg] = useState("");
  useEffect(() => { apiClient.get("/departments").then((r:any)=>{ const d=r?.data?.data?.departments||r?.data?.departments||r?.departments||[]; setExtra(d.filter((x:any)=>x.name).map((x:any)=>({ id: x.id, name: x.name }))); }).catch(()=>{}); }, []);
  const createDept = async () => {
    if (!newName.trim()) return;
    setCreating(true); setMsg("");
    try { const r:any = await apiClient.post("/departments", { name: newName.trim() }); const id = r?.data?.data?.id || r?.data?.id || ""; setExtra((p)=> p.some((x)=>x.name.toLowerCase()===newName.trim().toLowerCase()) ? p : [...p, { id, name: newName.trim() }]); setNewName(""); setMsg("Department created. Assign staff to it from Staff Management."); }
    catch (err:any) { setMsg(extractErrorMessage(err, "Could not create department.")); } finally { setCreating(false); }
  };

  if (isLoading) {
    return (
      <div className="flex h-[60vh] items-center justify-center">
        <Loader2 className="animate-spin text-blue-600" size={40} />
      </div>
    );
  }

  if (error || !result) {
    return (
      <div className="max-w-6xl mx-auto p-6">
        <div className="bg-white border border-gray-200 rounded-2xl p-12 text-center">
          <AlertCircle size={48} className="mx-auto text-red-400 mb-4" />
          <p className="font-bold text-gray-500">Failed to load departments.</p>
          <p className="text-sm text-gray-400 mt-2">The staff list could not be loaded. Please try again.</p>
          <button
            onClick={() => refetch()}
            className="mt-4 inline-flex items-center gap-2 bg-gray-100 hover:bg-gray-200 text-gray-700 px-4 py-2 rounded-xl font-bold text-sm transition"
          >
            <RefreshCw size={16} /> Retry
          </button>
        </div>
      </div>
    );
  }

  const staff = result?.data || [];
  const total = result?.total || staff.length;
  const byDepartment = countStaffByDepartment(staff);
  const departments = Object.entries(byDepartment).map(([name, count]) => ({ name, count }));
  for (const n of extra) if (!departments.some((d)=>d.name.toLowerCase()===n.name.toLowerCase())) departments.push({ name: n.name, count: 0, id: n.id } as any);

  return (
    <div className="max-w-6xl mx-auto p-6 space-y-6">
      <div>
        <h1 className="text-2xl font-black text-gray-900 flex items-center gap-2">
          <Building2 className="text-blue-600" /> Departments
        </h1>
        <p className="text-gray-500 text-sm">Staff distribution across departments.</p>
        <div className="flex gap-2 mt-4 max-w-md">
          <input value={newName} onChange={(e)=>setNewName(e.target.value)} placeholder="New department name" className="flex-1 border border-gray-300 rounded-xl px-3 py-2 text-sm" />
          <button onClick={createDept} disabled={creating || !newName.trim()} className="bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white px-4 py-2 rounded-xl font-bold text-sm flex items-center gap-1"><Plus size={16}/> Add</button>
        </div>
        {msg && <p className="text-sm text-gray-600 mt-2">{msg}</p>}
      </div>

      {departments.length === 0 ? (
        <div className="bg-white border border-gray-200 rounded-2xl p-12 text-center">
          <Building2 size={48} className="mx-auto text-gray-300 mb-4" />
          <p className="font-bold text-gray-500">No department data available</p>
          <p className="text-sm text-gray-400 mt-2">Add staff with department assignments to see data here.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {departments.map((dept) => (
            <div key={dept.name} className="bg-white border border-gray-200 rounded-2xl p-6 hover:shadow-md transition">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="font-bold text-gray-800 text-lg">{dept.name}</h3>
                  <p className="text-sm text-gray-500 mt-1">{dept.count} staff member{dept.count !== 1 ? "s" : ""}</p>
                </div>
                <div className="flex items-center gap-2">
                  {dept.count === 0 && (dept as any).id && (
                    <button onClick={() => setDeptToDelete({ id: (dept as any).id, name: dept.name })} title="Delete empty department" className="p-2 rounded-xl bg-red-50 text-red-600 hover:bg-red-100"><Trash2 size={16} /></button>
                  )}
                  <div className="w-12 h-12 rounded-xl bg-blue-50 flex items-center justify-center">
                    <Users size={24} className="text-blue-600" />
                  </div>
                </div>
              </div>
              <div className="mt-4 bg-gray-100 rounded-full h-2">
                <div className="bg-blue-600 rounded-full h-2 transition-all"
                  style={{ width: `${Math.min(100, (dept.count / (total || 1)) * 100)}%` }} />
              </div>
            </div>
          ))}
        </div>
      )}
      <ConfirmDeleteModal
        isOpen={!!deptToDelete}
        title="Delete Department"
        description="Delete this empty department? Departments with staff assigned cannot be deleted."
        itemName={deptToDelete?.name}
        isDeleting={deleting}
        onCancel={() => setDeptToDelete(null)}
        onConfirm={async () => {
          if (!deptToDelete) return;
          setDeleting(true);
          try {
            await apiClient.delete(`/departments/${deptToDelete.id}`);
            setExtra((p) => p.filter((x) => x.id !== deptToDelete.id));
            setMsg("Department deleted.");
            setDeptToDelete(null);
          } catch (err:any) {
            setMsg(extractErrorMessage(err, "Could not delete department."));
            setDeptToDelete(null);
          } finally { setDeleting(false); }
        }}
      />
    </div>
  );
}
