"use client";
import { useState } from "react";
import { Loader2, Plus, Trash2, CalendarDays } from "lucide-react";
import RequirePermission from "@/components/RequirePermission";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { useAcademicYears, useSaveAcademicYear, useSetCurrentAcademicYear, useDeleteAcademicYear } from "@/hooks/useAdmin";
import ConfirmDeleteModal from "@/components/ui/ConfirmDeleteModal";
import { TableSkeleton } from "@/components/Skeletons";
import { deriveAcademicYearName } from "@/lib/utils/academic-year";

export default function AcademicYearPage() {
  const { data: years = [], isLoading } = useAcademicYears();
  const saveMutation = useSaveAcademicYear();
  const setCurrentMutation = useSetCurrentAcademicYear();
  const deleteMutation = useDeleteAcademicYear();
  const [yearToDelete, setYearToDelete] = useState<any | null>(null);
  const [form, setForm] = useState({ name: "", startDate: "", endDate: "", isCurrent: false });
  const [pendingCurrent, setPendingCurrent] = useState<any | null>(null);
  const currentCount = years.filter((y: any) => y.isCurrent).length;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    saveMutation.mutate(form, { onSuccess: () => setForm({ name: "", startDate: "", endDate: "", isCurrent: false }) });
  };

  if (isLoading) return <div className="p-6"><TableSkeleton rows={4} cols={5} /></div>;

  return (
    <div className="p-6 max-w-4xl mx-auto">
      <h1 className="text-2xl font-black text-slate-800 mb-2">Academic Year Management</h1>
      <p className="text-slate-500 mb-6">Set up school calendar years.</p>

      <RequirePermission permissions={[PERMISSIONS.settings.manage]}>
        <div className="bg-white border border-gray-200 shadow-sm rounded-2xl p-6 mb-8">
          <h2 className="text-lg font-bold mb-4 flex items-center gap-2 text-slate-800">
            <CalendarDays size={20} className="text-blue-600" /> Add New Academic Year
          </h2>
          <form onSubmit={handleSubmit} className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label htmlFor="ay-name" className="block text-xs font-bold text-slate-700 uppercase mb-1">Academic Year</label>
              <input 
                id="ay-name" 
                placeholder={`Year Name (e.g., ${deriveAcademicYearName(new Date())})`} 
                value={form.name} 
                onChange={(e) => setForm({ ...form, name: e.target.value })} 
                className="w-full border border-gray-300 rounded-xl p-3 focus:ring-2 focus:ring-blue-500" 
                required 
              />
            </div>
            <div>
              <label htmlFor="ay-start" className="block text-xs font-bold text-slate-700 uppercase mb-1">Start Date</label>
              <input 
                id="ay-start" 
                type="date" 
                aria-label="Start Date" 
                value={form.startDate} 
                onChange={(e) => setForm({ ...form, startDate: e.target.value })} 
                className="w-full border border-gray-300 rounded-xl p-3 focus:ring-2 focus:ring-blue-500" 
                required 
              />
            </div>
            <div>
              <label htmlFor="ay-end" className="block text-xs font-bold text-slate-700 uppercase mb-1">End Date</label>
              <input 
                id="ay-end" 
                type="date" 
                aria-label="End Date" 
                value={form.endDate} 
                onChange={(e) => setForm({ ...form, endDate: e.target.value })} 
                className="w-full border border-gray-300 rounded-xl p-3 focus:ring-2 focus:ring-blue-500" 
                required 
              />
            </div>
            <div className="flex items-center pt-5">
              <label className="flex items-center gap-2 font-bold text-gray-700 cursor-pointer">
                <input 
                  type="checkbox" 
                  checked={form.isCurrent} 
                  onChange={(e) => setForm({ ...form, isCurrent: e.target.checked })} 
                  className="w-4 h-4 text-blue-600 rounded" 
                /> Set as Current Year
              </label>
            </div>
            <button type="submit" disabled={saveMutation.isPending} className="bg-blue-600 hover:bg-blue-700 text-white rounded-xl py-3 font-bold col-span-full flex items-center justify-center gap-2 transition disabled:opacity-50">
              {saveMutation.isPending ? <Loader2 className="animate-spin" size={18} /> : <Plus size={18} />} Add Year
            </button>
          </form>
        </div>
      </RequirePermission>

      <div className="bg-white border border-gray-200 shadow-sm rounded-2xl overflow-hidden">
        <table className="w-full text-sm text-left">
          <thead className="bg-gray-50 border-b border-gray-200">
            <tr>
              <th className="p-4 text-slate-600 font-bold">Year Name</th>
              <th className="p-4 text-slate-600 font-bold">Start Date</th>
              <th className="p-4 text-slate-600 font-bold">End Date</th>
              <th className="p-4 text-slate-600 font-bold">Status</th>
              <th className="p-4 text-slate-600 font-bold">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {years.length === 0 ? (
              <tr><td colSpan={5} className="p-10 text-center text-slate-400 font-medium">No academic years added yet.</td></tr>
            ) : (
              years.map((year: any) => (
                <tr key={year.id} className="hover:bg-gray-50 transition-colors">
                  <td className="p-4 font-bold text-slate-800">{year.name}</td>
                  <td className="p-4 text-slate-600 font-medium">{year.startDate}</td>
                  <td className="p-4 text-slate-600 font-medium">{year.endDate}</td>
                  <td className="p-4">
                    {year.isCurrent ? (
                      <span className="bg-green-100 text-green-700 px-3 py-1 rounded-full text-xs font-bold border border-green-200">Current</span>
                    ) : year.status === "Completed" || year.status === "completed" ? (
                      <span className="bg-blue-50 text-blue-700 px-3 py-1 rounded-full text-xs font-bold border border-blue-200">Completed</span>
                    ) : (
                      <span className="text-gray-400 text-xs font-bold">Inactive</span>
                    )}
                  </td>
                  <td className="p-4">
                    {/* Set Current on every row that is not already the
                        ONLY current year. Legacy dual-Current data shows
                        the action on both badged rows too — choosing one
                        atomically unsets Current on the other. */}
                    {!year.isCurrent && (
                      <RequirePermission permissions={[PERMISSIONS.settings.manage]}>
                        <button
                          type="button"
                          onClick={() => setYearToDelete(year)}
                          aria-label={`Delete ${year.name}`}
                          className="ml-2 text-red-500 hover:text-red-700 align-middle"
                        >
                          <Trash2 size={16} />
                        </button>
                      </RequirePermission>
                    )}
                    {!(year.isCurrent && currentCount === 1) && (
                      <RequirePermission permissions={[PERMISSIONS.settings.manage]}>
                        <button
                          type="button"
                          onClick={() => setPendingCurrent(year)}
                          disabled={setCurrentMutation.isPending}
                          className="bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 rounded-lg px-3 py-1.5 text-xs font-bold transition disabled:opacity-50"
                        >
                          Set Current
                        </button>
                      </RequirePermission>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <ConfirmDeleteModal
        isOpen={!!yearToDelete}
        title="Delete Academic Year"
        itemName={yearToDelete?.name}
        isDeleting={deleteMutation.isPending}
        onConfirm={() => { if (yearToDelete) deleteMutation.mutate(yearToDelete.id, { onSettled: () => setYearToDelete(null) }); }}
        onCancel={() => setYearToDelete(null)}
      />
      {pendingCurrent && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" role="dialog" aria-modal="true" aria-label="Confirm current academic year">
          <div className="bg-white rounded-2xl shadow-xl max-w-md w-full p-6">
            <h2 className="text-lg font-bold text-slate-800 mb-2">Set current academic year?</h2>
            <p className="text-sm text-slate-600 mb-6">
              Make <span className="font-bold text-slate-800">{pendingCurrent.name}</span> the current
              academic year? Every other year will stop being Current, and pages such as Promote,
              Exams and Marks will use {pendingCurrent.name}.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingCurrent(null)}
                disabled={setCurrentMutation.isPending}
                className="border border-gray-300 rounded-xl px-4 py-2 text-sm font-bold text-slate-700 hover:bg-gray-50 transition disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={setCurrentMutation.isPending}
                onClick={() =>
                  setCurrentMutation.mutate(pendingCurrent.id, {
                    onSuccess: () => setPendingCurrent(null),
                  })
                }
                className="bg-blue-600 hover:bg-blue-700 text-white rounded-xl px-4 py-2 text-sm font-bold transition disabled:opacity-50 flex items-center gap-2"
              >
                {setCurrentMutation.isPending && <Loader2 className="animate-spin" size={15} />}
                Set Current
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
