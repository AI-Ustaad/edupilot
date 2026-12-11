// app/(protected)/parent/health/page.tsx
// Parent health view (Top 10 feature #4): the parent's OWN child's health
// record only. The API enforces isParentOf — switching the studentId in
// the URL to another child returns 403, never that child's data.
"use client";
import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { HeartPulse, Loader2, AlertCircle, Users } from "lucide-react";
import RequirePermission from "@/components/RequirePermission";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { useParentDashboard } from "@/hooks/useParents";
import { useParentHealth } from "@/hooks/useHealth";
import HealthRecordCard from "@/components/health/HealthRecordCard";
import { formatClassSectionLabel } from "@/lib/utils/formatClassLabel";

function HealthContent() {
  const searchParams = useSearchParams();
  const { data: children = [] } = useParentDashboard();
  const [selectedId, setSelectedId] = useState<string>(searchParams.get("studentId") || "");
  const effectiveId = selectedId || (children[0] as any)?.student?.id || "";
  const { data: record, isLoading, error } = useParentHealth(effectiveId || undefined);

  const childName = (id: string) => {
    const c = (children as any[]).find((x) => x.student?.id === id);
    return c?.student?.fullName || "—";
  };

  if (isLoading) {
    return (
      <div className="flex h-96 items-center justify-center">
        <Loader2 className="animate-spin text-blue-600" size={32} />
      </div>
    );
  }

  if (error) {
    return (
      <div className="p-6 text-center text-red-500 flex flex-col items-center gap-2">
        <AlertCircle size={32} />
        <p>Failed to load health information.</p>
      </div>
    );
  }

  return (
    <div className="p-6 max-w-4xl mx-auto space-y-6">
      <h1 className="text-2xl font-black text-gray-900 flex items-center gap-2">
        <HeartPulse className="text-red-500" size={28} /> Child Health
      </h1>

      {children.length === 0 ? (
        <div className="bg-white border border-gray-200 rounded-2xl p-12 text-center text-gray-400 shadow-sm flex flex-col items-center gap-3">
          <Users size={48} className="text-gray-300" />
          <p className="font-medium">No children linked to your account yet. Please contact school administration.</p>
        </div>
      ) : (
        <>
          {children.length > 1 && (
            <div className="flex flex-wrap gap-2">
              {(children as any[]).map((c) => (
                <button
                  key={c.student?.id}
                  onClick={() => setSelectedId(c.student?.id)}
                  className={`px-4 py-2 rounded-xl font-bold text-sm border ${effectiveId === c.student?.id ? "bg-blue-600 text-white border-blue-600" : "bg-white text-gray-700 border-gray-200"}`}
                >
                  {c.student?.fullName} ({formatClassSectionLabel(c.student?.classGrade, c.student?.section) || "N/A"})
                </button>
              ))}
            </div>
          )}

          <div className="bg-white border border-gray-200 rounded-2xl p-6 shadow-sm">
            <h2 className="text-lg font-bold text-gray-800 mb-4">{childName(effectiveId)}</h2>
            {record ? (
              <HealthRecordCard record={record as any} />
            ) : (
              <p className="text-sm text-gray-400 font-medium">
                No health information on file for this child yet. Please contact school administration to add it.
              </p>
            )}
          </div>
        </>
      )}
    </div>
  );
}

export default function ParentHealthPage() {
  return (
    <RequirePermission permissions={[PERMISSIONS.health.view]}>
      <Suspense fallback={<div className="flex h-96 items-center justify-center"><Loader2 className="animate-spin text-blue-600" size={32} /></div>}>
        <HealthContent />
      </Suspense>
    </RequirePermission>
  );
}
