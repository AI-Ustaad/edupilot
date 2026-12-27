"use client";
import { useMemo, useState } from "react";
import { Check, X, Loader2, UserPlus, StickyNote, Trash2 } from "lucide-react";
import ConfirmDeleteModal from "@/components/ui/ConfirmDeleteModal";
import RequirePermission from "@/components/RequirePermission";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { usePendingAdmissions, useUpdateAdmissionStatus } from "@/hooks/useAdmissions";
import {
  useApplications,
  useMoveApplicationStage,
  useAddApplicationNote,
  useEnrollApplication,
} from "@/hooks/useAdmissionsPortal";
import { TableSkeleton } from "@/components/Skeletons";
import { formatClassLabel } from "@/lib/utils/formatClassLabel";
import {
  ADMISSION_STAGES,
  ADMISSION_STAGE_LABELS,
  ADMISSION_STAGE_TRANSITIONS,
} from "@/entities/admission-application.entity";
import type { AdmissionApplicationStage } from "@/entities/admission-application.entity";
import { ColourTabs } from "@/components/ui/design-system";
import WhatsAppButton from "@/components/gap/WhatsAppButton";
import { WA_TEMPLATES, overdueFollowUps, ADMISSION_SOURCES } from "@/lib/gap/core";
import apiClient from "@/lib/api/client";
import { useQueryClient } from "@tanstack/react-query";
import { extractErrorMessage } from "@/lib/api/errorMessage";
import { useToast } from "@/components/ToastProvider";

const STAGE_BADGE: Record<AdmissionApplicationStage, string> = {
  new: "bg-blue-100 text-blue-700",
  contacted: "bg-amber-100 text-amber-700",
  visit: "bg-cyan-100 text-cyan-700",
  test: "bg-violet-100 text-violet-700",
  documents: "bg-purple-100 text-purple-700",
  approved: "bg-green-100 text-green-700",
  rejected: "bg-red-100 text-red-700",
  enrolled: "bg-emerald-100 text-emerald-800",
};

function formatDate(value: string | undefined): string {
  if (!value) return "—";
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? "—" : d.toLocaleDateString("en-GB");
}

function AdmissionsCrm() {
  const [stageFilter, setStageFilter] = useState<AdmissionApplicationStage | "all">("all");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [noteDraft, setNoteDraft] = useState("");
  const [inquiry, setInquiry] = useState<any>({ source: "walk-in" });
  const [creating, setCreating] = useState(false);
  const queryClient = useQueryClient();
  const { showToast } = useToast();
  const [inquiryError, setInquiryError] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const { data: applications = [], isLoading } = useApplications(stageFilter);
  // Counts come from the unfiltered list — the filtered list above only
  // holds the active stage, so counting from it would zero the rest.
  const { data: allApplications = [] } = useApplications("all");
  const moveMutation = useMoveApplicationStage();
  const noteMutation = useAddApplicationNote();
  const enrollMutation = useEnrollApplication();

  const counts = useMemo(() => {
    const map: Record<string, number> = { all: allApplications.length };
    for (const stage of ADMISSION_STAGES) map[stage] = 0;
    for (const app of allApplications as any[]) {
      if (app?.stage && map[app.stage] !== undefined) map[app.stage] += 1;
    }
    return map;
  }, [allApplications]);

  const selected = useMemo(
    () => (applications as any[]).find((a) => a.id === selectedId || a.applicationId === selectedId) || null,
    [applications, selectedId]
  );

  const nextStages: AdmissionApplicationStage[] = selected
    ? ADMISSION_STAGE_TRANSITIONS[selected.stage as AdmissionApplicationStage] || []
    : [];

  const handleMove = (stage: AdmissionApplicationStage) => {
    if (!selected) return;
    moveMutation.mutate({ id: selected.id, stage });
  };

  const handleAddNote = () => {
    if (!selected || !noteDraft.trim()) return;
    noteMutation.mutate(
      { id: selected.id, note: noteDraft.trim() },
      { onSuccess: () => setNoteDraft("") }
    );
  };

  const handleDelete = async () => {
    if (!selected) return;
    setDeleting(true);
    try {
      await apiClient.delete(`/admissions/applications/${selected.id}`);
      showToast("Inquiry deleted.", "success");
      setConfirmDelete(false);
      setSelectedId(null);
      await queryClient.invalidateQueries();
    } catch (err: any) {
      showToast(extractErrorMessage(err, "Could not delete the inquiry."), "error");
    } finally { setDeleting(false); }
  };

  const handleEnroll = () => {
    if (!selected) return;
    enrollMutation.mutate({ id: selected.id });
  };

  const overdue = overdueFollowUps(allApplications as any[]);
  const createInquiry = async () => {
    if (!inquiry.studentFirstName?.trim() || !inquiry.guardianName?.trim() || !inquiry.classAppliedFor?.trim()) {
      setInquiryError("Student first name, guardian name and class applied for are required.");
      return;
    }
    setCreating(true); setInquiryError("");
    try {
      await apiClient.post("/admissions/applications", inquiry);
      setInquiry({ source: "walk-in" });
      showToast("Inquiry added to the pipeline.", "success");
      // Audit 27 Dec 2026: list/counts stayed stale (All 0) until reload.
      await queryClient.refetchQueries({ queryKey: ["admissions-portal"] });
    } catch (err: any) {
      const message = extractErrorMessage(err, "Could not add the inquiry. Please check the details and try again.");
      setInquiryError(message);
      showToast(message, "error");
    } finally { setCreating(false); }
  };
  const setFollowUp = async (id: string, followUpDate: string) => {
    await apiClient.patch(`/admissions/applications/${id}`, { followUpDate });
    queryClient.invalidateQueries();
  };

  if (isLoading) {
    return <TableSkeleton rows={4} cols={4} />;
  }

  return (
    <div className="space-y-4">
      <ColourTabs ariaLabel="Admission stages" value={stageFilter}
        onChange={(v) => { setStageFilter(v as any); setSelectedId(null); }}
        tabs={([ "all", ...ADMISSION_STAGES] as const).map((stage) => ({
          id: stage, label: `${stage === "all" ? "All" : ADMISSION_STAGE_LABELS[stage]} (${counts[stage] ?? 0})`,
        }))} />
      {(
        <div className={`${overdue.length > 0 ? "bg-red-50 border-red-200" : "bg-white border-gray-200"} border rounded-2xl p-4`}>
          <p className={`font-black ${overdue.length > 0 ? "text-red-700" : "text-slate-700"}`}>Overdue follow-ups ({overdue.length})</p>
          {overdue.length === 0 && <p className="text-sm text-slate-500 mt-1">No overdue follow-ups. Set a follow-up date on an inquiry and it will appear here once that date passes.</p>}
          <ul className="text-sm mt-2 space-y-1">
            {overdue.map((a: any) => (
              <li key={a.id} className="flex flex-wrap items-center gap-3">
                <button className="font-bold underline" onClick={() => setSelectedId(a.id)}>{a.studentFirstName} {a.studentLastName}</button>
                <span className="text-red-600">due {formatDate(a.followUpDate)} · {a.source || "public-portal"}</span>
                <WhatsAppButton phone={a.guardianPhone} label="Follow up" message={WA_TEMPLATES.admissionFollowUp("School", `${a.studentFirstName} ${a.studentLastName}`)} />
              </li>
            ))}
          </ul>
        </div>
      )}
      <RequirePermission permissions={[PERMISSIONS.admissions.create]}>
        <div className="bg-white border border-gray-200 rounded-2xl p-4 flex flex-wrap gap-3 items-end">
          <p className="w-full font-black">New inquiry (walk-in / phone / WhatsApp)</p>
          {([["studentFirstName","Student first name"],["studentLastName","Last name"],["guardianName","Guardian"],["guardianPhone","Guardian mobile"],["guardianEmail","Guardian email"],["classAppliedFor","Class applied for"]] as const).map(([k,label]) => (
            <label key={k} className="text-sm font-semibold">{label}
              <input className="mt-1 block rounded-xl border border-gray-300 px-3 py-2" value={inquiry[k] || ""}
                onChange={(e) => setInquiry({ ...inquiry, [k]: e.target.value })} /></label>
          ))}
          <label className="text-sm font-semibold">Source
            <select className="mt-1 block rounded-xl border border-gray-300 px-3 py-2" value={inquiry.source}
              onChange={(e) => setInquiry({ ...inquiry, source: e.target.value })}>
              {ADMISSION_SOURCES.map((src) => <option key={src} value={src}>{src}</option>)}
            </select></label>
          <label className="text-sm font-semibold">Follow-up date
            <input type="date" className="mt-1 block rounded-xl border border-gray-300 px-3 py-2"
              onChange={(e) => setInquiry({ ...inquiry, followUpDate: e.target.value })} /></label>
          <button disabled={creating} onClick={createInquiry}
            className="rounded-xl bg-emerald-600 px-5 py-2.5 font-bold text-white disabled:opacity-50">Add inquiry</button>
          {inquiryError && <p className="w-full text-sm font-semibold text-red-700">{inquiryError}</p>}
        </div>
      </RequirePermission>
      {applications.length === 0 ? (
        <div className="bg-white border border-gray-200 rounded-2xl p-10 text-center text-gray-400 font-medium shadow-sm">
          No applications{stageFilter !== "all" ? ` in “${ADMISSION_STAGE_LABELS[stageFilter as AdmissionApplicationStage]}”` : ""} yet.
          Share the public portal: <span className="text-gray-600 font-bold">/admissions</span>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="bg-white border border-gray-200 rounded-2xl overflow-hidden shadow-sm divide-y divide-gray-100">
            {(applications as any[]).map((app) => (
              <button
                key={app.id}
                onClick={() => setSelectedId(app.id)}
                className={`w-full text-left p-4 hover:bg-gray-50 transition ${
                  selectedId === app.id ? "bg-blue-50" : ""
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-gray-900">
                    {app.studentFirstName} {app.studentLastName}
                  </span>
                  <span className={`text-xs font-bold px-2 py-1 rounded-full ${STAGE_BADGE[app.stage as AdmissionApplicationStage] || "bg-gray-100 text-gray-600"}`}>
                    {ADMISSION_STAGE_LABELS[app.stage as AdmissionApplicationStage] || app.stage}
                  </span>
                </div>
                <p className="text-sm text-gray-600 font-medium mt-1">
                  {formatClassLabel(app.classAppliedFor)} · {app.guardianName} · {app.guardianPhone}
                </p>
                <p className="text-xs text-gray-400 font-medium mt-1">
                  Applied {formatDate(app.submittedAt)} · ID {String(app.applicationId || app.id).slice(0, 12)}…
                </p>
              </button>
            ))}
          </div>

          <div className="bg-white border border-gray-200 rounded-2xl shadow-sm p-5 h-fit lg:sticky lg:top-4">
            {!selected ? (
              <p className="text-gray-400 font-medium text-center py-8">
                Select an application to review it, move it along the pipeline, add notes or enrol it.
              </p>
            ) : (
              <div className="space-y-4">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-lg font-black text-gray-900">
                      {selected.studentFirstName} {selected.studentLastName}
                    </h3>
                    <span className={`text-xs font-bold px-2 py-1 rounded-full ${STAGE_BADGE[selected.stage as AdmissionApplicationStage]}`}>
                      {ADMISSION_STAGE_LABELS[selected.stage as AdmissionApplicationStage]}
                    </span>
                  </div>
                  <dl className="text-sm text-gray-700 font-medium mt-2 space-y-1">
                    <div className="flex justify-between"><dt className="text-gray-500">Class applied for</dt><dd>{formatClassLabel(selected.classAppliedFor)}</dd></div>
                    <div className="flex justify-between"><dt className="text-gray-500">Date of birth</dt><dd>{selected.dateOfBirth || "—"}</dd></div>
                    <div className="flex justify-between"><dt className="text-gray-500">Gender</dt><dd>{selected.gender || "—"}</dd></div>
                    <div className="flex justify-between"><dt className="text-gray-500">Previous school</dt><dd>{selected.previousSchool || "—"}</dd></div>
                    <div className="flex justify-between"><dt className="text-gray-500">Guardian</dt><dd>{selected.guardianName} ({selected.guardianRelation || "Guardian"})</dd></div>
                    <div className="flex justify-between"><dt className="text-gray-500">Guardian phone</dt><dd>{selected.guardianPhone}</dd></div>
                    <div className="flex justify-between"><dt className="text-gray-500">Guardian email</dt><dd className="break-all">{selected.guardianEmail}</dd></div>
                    <div className="flex justify-between"><dt className="text-gray-500">Address</dt><dd>{selected.address || "—"}</dd></div>
                    <div className="flex justify-between"><dt className="text-gray-500">Applied</dt><dd>{formatDate(selected.submittedAt)}</dd></div>
                    <div className="flex justify-between"><dt className="text-gray-500">Source</dt><dd>{selected.source || "public-portal"}</dd></div>
                    <div className="flex justify-between items-center"><dt className="text-gray-500">Follow-up</dt>
                      <dd><input type="date" className="rounded-lg border border-gray-300 px-2 py-1 text-sm"
                        defaultValue={(selected.followUpDate || "").slice(0, 10)}
                        onChange={(e) => setFollowUp(selected.id, e.target.value)} /></dd></div>
                    <div className="pt-1"><WhatsAppButton phone={selected.guardianPhone} label="WhatsApp guardian (free)"
                      message={WA_TEMPLATES.admissionFollowUp("School", `${selected.studentFirstName} ${selected.studentLastName}`)} /></div>
                    {selected.studentId && (
                      <div className="flex justify-between"><dt className="text-gray-500">Student ID</dt><dd>{selected.studentId}</dd></div>
                    )}
                  </dl>
                </div>

                <RequirePermission permissions={[PERMISSIONS.admissions.delete]}>
                  <button onClick={() => setConfirmDelete(true)}
                    className="inline-flex items-center gap-1 bg-red-50 text-red-600 hover:bg-red-600 hover:text-white px-3 py-2 rounded-lg text-sm font-bold transition">
                    <Trash2 size={14} /> Delete inquiry
                  </button>
                </RequirePermission>

                <RequirePermission permissions={[PERMISSIONS.admissions.update]}>
                  <div>
                    <p className="text-sm font-bold text-gray-700 mb-2">Move to stage</p>
                    {nextStages.length === 0 ? (
                      <p className="text-sm text-gray-400 font-medium">
                        {selected.stage === "enrolled"
                          ? "Enrolled — pipeline complete."
                          : selected.stage === "rejected"
                            ? "Rejected — terminal stage."
                            : "No further moves from here."}
                      </p>
                    ) : (
                      <div className="flex flex-wrap gap-2">
                        {nextStages.map((stage) => (
                          <button
                            key={stage}
                            onClick={() => handleMove(stage)}
                            disabled={moveMutation.isPending}
                            className="bg-gray-900 hover:bg-gray-700 disabled:opacity-50 text-white px-3 py-2 rounded-lg text-sm font-bold transition"
                          >
                            {moveMutation.isPending ? <Loader2 size={14} className="animate-spin inline mr-1" /> : null}
                            → {ADMISSION_STAGE_LABELS[stage]}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </RequirePermission>

                {selected.stage === "approved" && (
                  <RequirePermission permissions={[PERMISSIONS.admissions.approve]}>
                    <div className="bg-green-50 border border-green-200 rounded-xl p-4">
                      <p className="text-sm font-bold text-green-800">Approved — ready to enrol</p>
                      <p className="text-sm text-green-700 font-medium mt-1">
                        Enrolling creates the student (roll number, fee record, section) from this application.
                      </p>
                      <button
                        onClick={handleEnroll}
                        disabled={enrollMutation.isPending}
                        className="mt-3 bg-green-600 hover:bg-green-700 disabled:opacity-50 text-white px-4 py-2 rounded-lg text-sm font-bold transition"
                      >
                        {enrollMutation.isPending ? (
                          <Loader2 size={16} className="animate-spin inline mr-1" />
                        ) : (
                          <UserPlus size={16} className="inline mr-1" />
                        )}
                        Enrol student
                      </button>
                    </div>
                  </RequirePermission>
                )}

                <div>
                  <p className="text-sm font-bold text-gray-700 mb-2 flex items-center gap-1">
                    <StickyNote size={15} /> Notes
                  </p>
                  {(!selected.notes || selected.notes.length === 0) ? (
                    <p className="text-sm text-gray-400 font-medium">No notes yet.</p>
                  ) : (
                    <ul className="space-y-2">
                      {selected.notes.map((note: any) => (
                        <li key={note.id} className="bg-gray-50 border border-gray-100 rounded-lg p-3">
                          <p className="text-sm text-gray-800 font-medium">{note.text}</p>
                          <p className="text-xs text-gray-400 font-medium mt-1">
                            {ADMISSION_STAGE_LABELS[note.stage as AdmissionApplicationStage] || note.stage}
                            {note.authorName ? ` · ${note.authorName}` : ""} · {formatDate(note.createdAt)}
                          </p>
                        </li>
                      ))}
                    </ul>
                  )}
                  <RequirePermission permissions={[PERMISSIONS.admissions.update]}>
                    <div className="flex gap-2 mt-3">
                      <input
                        value={noteDraft}
                        onChange={(e) => setNoteDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") handleAddNote();
                        }}
                        placeholder="Add a note…"
                        className="flex-1 border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                      <button
                        onClick={handleAddNote}
                        disabled={noteMutation.isPending || !noteDraft.trim()}
                        className="bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white px-4 py-2 rounded-lg text-sm font-bold transition"
                      >
                        Add
                      </button>
                    </div>
                  </RequirePermission>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
      <ConfirmDeleteModal
        isOpen={confirmDelete && !!selected}
        title="Delete inquiry"
        description="Delete this admission inquiry? It will be removed from the pipeline."
        itemName={selected ? `${selected.studentFirstName} ${selected.studentLastName}` : undefined}
        isDeleting={deleting}
        onCancel={() => setConfirmDelete(false)}
        onConfirm={handleDelete}
      />
    </div>
  );
}

function LegacyPendingApprovals() {
  const { data: students = [], isLoading } = usePendingAdmissions();
  const updateMutation = useUpdateAdmissionStatus();

  const handleAction = (id: string, status: string) => {
    updateMutation.mutate({ id, status });
  };

  if (isLoading) {
    return <TableSkeleton rows={4} cols={4} />;
  }

  return (
    <div>
      {students.length === 0 ? (
        <div className="bg-white border border-gray-200 rounded-2xl p-10 text-center text-gray-400 font-medium shadow-sm">
          No pending admissions.
        </div>
      ) : (
        <div className="bg-white border border-gray-200 rounded-2xl overflow-hidden shadow-sm">
          <table className="w-full text-left">
            <thead className="bg-gray-50 border-b border-gray-200">
              <tr>
                <th className="p-4 text-gray-600 font-bold">Name</th>
                <th className="p-4 text-gray-600 font-bold">Class</th>
                <th className="p-4 text-gray-600 font-bold">Roll No</th>
                <th className="p-4 text-right text-gray-600 font-bold">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {students.map((s: any) => (
                <tr
                  key={s.id}
                  className={`hover:bg-gray-50 transition-colors ${
                    updateMutation.isPending && updateMutation.variables?.id === s.id ? 'opacity-50 pointer-events-none' : ''
                  }`}
                >
                  <td className="p-4 font-bold text-gray-900">{s.fullName || s.name}</td>
                  <td className="p-4 text-gray-700 font-medium">{formatClassLabel(s.classGrade)}</td>
                  <td className="p-4 text-gray-700 font-medium">{s.rollNumber || "N/A"}</td>
                  <td className="p-4 text-right space-x-2">
                    <RequirePermission permissions={[PERMISSIONS.students.update]}>
                      <button
                        onClick={() => handleAction(s.id, "approved")}
                        disabled={updateMutation.isPending}
                        className="bg-green-600 hover:bg-green-700 text-white px-4 py-2 rounded-lg text-sm font-bold transition shadow-sm disabled:opacity-50"
                      >
                        {updateMutation.isPending && updateMutation.variables?.id === s.id && updateMutation.variables?.status === "approved" ?
                          <Loader2 size={16} className="animate-spin inline mr-1" /> : <Check size={16} className="inline mr-1" />
                        }
                        Approve
                      </button>
                      <button
                        onClick={() => handleAction(s.id, "rejected")}
                        disabled={updateMutation.isPending}
                        className="bg-red-50 hover:bg-red-100 text-red-600 border border-red-200 px-4 py-2 rounded-lg text-sm font-bold transition disabled:opacity-50"
                      >
                        {updateMutation.isPending && updateMutation.variables?.id === s.id && updateMutation.variables?.status === "rejected" ?
                          <Loader2 size={16} className="animate-spin inline mr-1" /> : <X size={16} className="inline mr-1" />
                        }
                        Reject
                      </button>
                    </RequirePermission>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export default function AdmissionsPage() {
  return (
    <div className="max-w-6xl mx-auto p-6 space-y-8">
      <div>
        <h1 className="text-2xl font-black text-gray-900">Admissions CRM</h1>
        <p className="text-gray-600 font-medium mt-1">
          Online applications from the public portal (<span className="font-bold">/admissions</span>) move
          through Inquiry → Contacted → Visit → Test → Documents → Offer → Enrolled (Lost exits early).
        </p>
      </div>

      <AdmissionsCrm />

      <div>
        <h2 className="text-xl font-black text-gray-900 mb-4">Pending student approvals</h2>
        <p className="text-gray-600 font-medium mb-4">
          Existing student records awaiting an approve/reject decision (OCR and manual admissions).
        </p>
        <LegacyPendingApprovals />
      </div>
    </div>
  );
}
