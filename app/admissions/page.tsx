// app/admissions/page.tsx — Public online admissions portal (Top 10 #9).
// No login required. Two tabs: apply + track by application ID.
// Middleware lists /admissions and /api/v1/admissions/public/* as public.
"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { ADMISSION_STAGE_LABELS, ADMISSION_TRACKER_STAGES } from "@/entities/admission-application.entity";
import type { AdmissionApplicationStage } from "@/entities/admission-application.entity";

type PortalConfig = { schoolName: string; classes: string[] };

type FormState = {
  studentFirstName: string;
  studentLastName: string;
  dateOfBirth: string;
  gender: "Male" | "Female" | "Other";
  guardianName: string;
  guardianRelation: string;
  guardianPhone: string;
  guardianEmail: string;
  classAppliedFor: string;
  previousSchool: string;
  address: string;
};

const EMPTY_FORM: FormState = {
  studentFirstName: "",
  studentLastName: "",
  dateOfBirth: "",
  gender: "Male",
  guardianName: "",
  guardianRelation: "Guardian",
  guardianPhone: "",
  guardianEmail: "",
  classAppliedFor: "",
  previousSchool: "",
  address: "",
};

const inputCls =
  "w-full border border-gray-300 rounded-lg px-3 py-2 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-blue-500";

export default function PublicAdmissionsPage() {
  const [tab, setTab] = useState<"apply" | "track">("apply");
  const [config, setConfig] = useState<PortalConfig | null>(null);
  const [configError, setConfigError] = useState<string | null>(null);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState<{
    applicationId: string;
    studentName: string;
    classAppliedFor: string;
  } | null>(null);
  const [copied, setCopied] = useState(false);

  const [trackId, setTrackId] = useState("");
  const [tracking, setTracking] = useState(false);
  const [trackError, setTrackError] = useState<string | null>(null);
  const [trackResult, setTrackResult] = useState<{
    applicationId: string;
    studentName: string;
    classAppliedFor: string;
    stage: AdmissionApplicationStage;
    submittedAt: string;
    updatedAt: string;
  } | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/v1/admissions/public/config")
      .then(async (res) => {
        const json = await res.json().catch(() => null);
        if (!res.ok) throw new Error(json?.message || "Could not load admissions info.");
        return json?.data as PortalConfig;
      })
      .then((data) => {
        if (!cancelled) setConfig(data);
      })
      .catch((err: Error) => {
        if (!cancelled) setConfigError(err.message);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const setField = (key: keyof FormState, value: string) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    setFormErrors((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormErrors({});
    setSubmitting(true);
    try {
      const res = await fetch("/api/v1/admissions/public/applications", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        const fieldErrors: Record<string, string> = {};
        const errors = Array.isArray(json?.errors) ? json.errors : [];
        for (const err of errors) {
          if (err?.field) fieldErrors[err.field] = err.message;
        }
        if (Object.keys(fieldErrors).length > 0) {
          setFormErrors(fieldErrors);
        } else {
          setFormErrors({ _form: json?.message || "Could not submit the application. Please try again." });
        }
        return;
      }
      setSubmitted(json.data);
      setForm(EMPTY_FORM);
    } catch {
      setFormErrors({ _form: "Could not submit the application. Please check your connection and try again." });
    } finally {
      setSubmitting(false);
    }
  };

  const handleTrack = async (e: React.FormEvent) => {
    e.preventDefault();
    const id = trackId.trim();
    if (!id) {
      setTrackError("Enter your Application ID.");
      return;
    }
    setTrackError(null);
    setTrackResult(null);
    setTracking(true);
    try {
      const res = await fetch(`/api/v1/admissions/public/applications/${encodeURIComponent(id)}`);
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        setTrackError(json?.message || "No application found for this Application ID.");
        return;
      }
      setTrackResult(json.data);
    } catch {
      setTrackError("Could not check the status. Please check your connection and try again.");
    } finally {
      setTracking(false);
    }
  };

  const copyApplicationId = async () => {
    if (!submitted) return;
    try {
      await navigator.clipboard.writeText(submitted.applicationId);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard unavailable — the ID is still visible on screen.
    }
  };

  return (
    <div className="min-h-screen bg-gray-50">
      <div className="max-w-2xl mx-auto px-4 py-10">
        <div className="text-center mb-8">
          <h1 className="text-3xl font-black text-gray-900">Admissions</h1>
          <p className="text-gray-600 mt-2 font-medium">
            {config?.schoolName || "Apply for admission"} — no account needed.
          </p>
          <Link href="/" className="text-sm text-blue-600 font-bold hover:underline">
            ← Back to EduPilot
          </Link>
        </div>

        {configError && (
          <div className="bg-amber-50 border border-amber-200 text-amber-800 rounded-2xl p-5 text-center font-medium mb-6">
            {configError}
          </div>
        )}

        <div className="flex rounded-xl bg-gray-200 p-1 mb-6">
          <button
            onClick={() => setTab("apply")}
            className={`flex-1 py-2 rounded-lg text-sm font-bold transition ${
              tab === "apply" ? "bg-white text-gray-900 shadow-sm" : "text-gray-600"
            }`}
          >
            Apply for Admission
          </button>
          <button
            onClick={() => setTab("track")}
            className={`flex-1 py-2 rounded-lg text-sm font-bold transition ${
              tab === "track" ? "bg-white text-gray-900 shadow-sm" : "text-gray-600"
            }`}
          >
            Track Application
          </button>
        </div>

        {tab === "apply" && (
          <div className="bg-white border border-gray-200 rounded-2xl shadow-sm p-6">
            {submitted ? (
              <div className="text-center space-y-4">
                <div className="mx-auto w-14 h-14 rounded-full bg-green-100 text-green-700 flex items-center justify-center text-3xl font-black">✓</div>
                <h2 className="text-xl font-black text-gray-900">Application submitted!</h2>
                <p className="text-gray-600 font-medium">
                  {submitted.studentName} — {submitted.classAppliedFor}. The school will
                  contact you at the guardian phone/email you provided.
                </p>
                <div className="bg-blue-50 border border-blue-200 rounded-xl p-4">
                  <p className="text-sm font-bold text-blue-800">Your Application ID — save it to track your application:</p>
                  <p className="text-2xl font-black text-blue-900 tracking-wider mt-1 break-all">
                    {submitted.applicationId}
                  </p>
                  <button
                    onClick={copyApplicationId}
                    className="mt-3 bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 rounded-lg text-sm font-bold transition"
                  >
                    {copied ? "Copied!" : "Copy Application ID"}
                  </button>
                </div>
                <button
                  onClick={() => {
                    setSubmitted(null);
                    setTab("track");
                    setTrackId(submitted.applicationId);
                  }}
                  className="text-blue-600 font-bold text-sm hover:underline"
                >
                  Track this application →
                </button>
                <div>
                  <button
                    onClick={() => setSubmitted(null)}
                    className="text-gray-500 font-bold text-sm hover:underline"
                  >
                    Submit another application
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-4">
                <h2 className="text-lg font-black text-gray-900">Student details</h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-bold text-gray-700 mb-1">Student first name *</label>
                    <input
                      className={inputCls}
                      value={form.studentFirstName}
                      onChange={(e) => setField("studentFirstName", e.target.value)}
                      placeholder="e.g. Ahmed"
                    />
                    {formErrors.studentFirstName && <p className="text-red-600 text-xs font-medium mt-1">{formErrors.studentFirstName}</p>}
                  </div>
                  <div>
                    <label className="block text-sm font-bold text-gray-700 mb-1">Student last name</label>
                    <input
                      className={inputCls}
                      value={form.studentLastName}
                      onChange={(e) => setField("studentLastName", e.target.value)}
                      placeholder="e.g. Shah"
                    />
                    {formErrors.studentLastName && <p className="text-red-600 text-xs font-medium mt-1">{formErrors.studentLastName}</p>}
                  </div>
                  <div>
                    <label className="block text-sm font-bold text-gray-700 mb-1">Date of birth</label>
                    <input
                      type="date"
                      className={inputCls}
                      value={form.dateOfBirth}
                      onChange={(e) => setField("dateOfBirth", e.target.value)}
                    />
                    {formErrors.dateOfBirth && <p className="text-red-600 text-xs font-medium mt-1">{formErrors.dateOfBirth}</p>}
                  </div>
                  <div>
                    <label className="block text-sm font-bold text-gray-700 mb-1">Gender</label>
                    <select
                      className={inputCls}
                      value={form.gender}
                      onChange={(e) => setField("gender", e.target.value)}
                    >
                      <option value="Male">Male</option>
                      <option value="Female">Female</option>
                      <option value="Other">Other</option>
                    </select>
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-sm font-bold text-gray-700 mb-1">Class applied for *</label>
                    {config && config.classes.length > 0 ? (
                      <select
                        className={inputCls}
                        value={form.classAppliedFor}
                        onChange={(e) => setField("classAppliedFor", e.target.value)}
                      >
                        <option value="">Select a class…</option>
                        {config.classes.map((c) => (
                          <option key={c} value={c}>{c}</option>
                        ))}
                      </select>
                    ) : (
                      <input
                        className={inputCls}
                        value={form.classAppliedFor}
                        onChange={(e) => setField("classAppliedFor", e.target.value)}
                        placeholder="e.g. Class 5"
                      />
                    )}
                    {formErrors.classAppliedFor && <p className="text-red-600 text-xs font-medium mt-1">{formErrors.classAppliedFor}</p>}
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-sm font-bold text-gray-700 mb-1">Previous school (optional)</label>
                    <input
                      className={inputCls}
                      value={form.previousSchool}
                      onChange={(e) => setField("previousSchool", e.target.value)}
                      placeholder="School last attended"
                    />
                  </div>
                </div>

                <h2 className="text-lg font-black text-gray-900 pt-2">Guardian details</h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-bold text-gray-700 mb-1">Guardian name *</label>
                    <input
                      className={inputCls}
                      value={form.guardianName}
                      onChange={(e) => setField("guardianName", e.target.value)}
                      placeholder="e.g. Muhammad Shah"
                    />
                    {formErrors.guardianName && <p className="text-red-600 text-xs font-medium mt-1">{formErrors.guardianName}</p>}
                  </div>
                  <div>
                    <label className="block text-sm font-bold text-gray-700 mb-1">Relation</label>
                    <select
                      className={inputCls}
                      value={form.guardianRelation}
                      onChange={(e) => setField("guardianRelation", e.target.value)}
                    >
                      <option value="Guardian">Guardian</option>
                      <option value="Father">Father</option>
                      <option value="Mother">Mother</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-sm font-bold text-gray-700 mb-1">Guardian phone *</label>
                    <input
                      className={inputCls}
                      value={form.guardianPhone}
                      onChange={(e) => setField("guardianPhone", e.target.value)}
                      placeholder="03XXXXXXXXX"
                      inputMode="tel"
                    />
                    {formErrors.guardianPhone && <p className="text-red-600 text-xs font-medium mt-1">{formErrors.guardianPhone}</p>}
                  </div>
                  <div>
                    <label className="block text-sm font-bold text-gray-700 mb-1">Guardian email *</label>
                    <input
                      type="email"
                      className={inputCls}
                      value={form.guardianEmail}
                      onChange={(e) => setField("guardianEmail", e.target.value)}
                      placeholder="guardian@gmail.com"
                    />
                    {formErrors.guardianEmail && <p className="text-red-600 text-xs font-medium mt-1">{formErrors.guardianEmail}</p>}
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-sm font-bold text-gray-700 mb-1">Home address (optional)</label>
                    <input
                      className={inputCls}
                      value={form.address}
                      onChange={(e) => setField("address", e.target.value)}
                      placeholder="Home address"
                    />
                  </div>
                </div>

                {formErrors._form && (
                  <p className="bg-red-50 border border-red-200 text-red-700 rounded-lg px-3 py-2 text-sm font-medium">
                    {formErrors._form}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={submitting || !!configError}
                  className="w-full bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white py-3 rounded-xl font-black transition"
                >
                  {submitting ? "Submitting…" : "Submit Application"}
                </button>
                <p className="text-xs text-gray-500 text-center">
                  We only use these details to process the admission and contact the guardian.
                </p>
              </form>
            )}
          </div>
        )}

        {tab === "track" && (
          <div className="bg-white border border-gray-200 rounded-2xl shadow-sm p-6 space-y-5">
            <form onSubmit={handleTrack} className="space-y-3">
              <label className="block text-sm font-bold text-gray-700">Application ID</label>
              <input
                className={inputCls}
                value={trackId}
                onChange={(e) => setTrackId(e.target.value)}
                placeholder="Paste your Application ID"
              />
              <button
                type="submit"
                disabled={tracking}
                className="w-full bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white py-3 rounded-xl font-black transition"
              >
                {tracking ? "Checking…" : "Check Status"}
              </button>
            </form>

            {trackError && (
              <p className="bg-red-50 border border-red-200 text-red-700 rounded-lg px-3 py-2 text-sm font-medium">
                {trackError}
              </p>
            )}

            {trackResult && (
              <div className="space-y-4">
                <div>
                  <h2 className="text-lg font-black text-gray-900">{trackResult.studentName}</h2>
                  <p className="text-gray-600 font-medium">
                    {trackResult.classAppliedFor} · Applied{" "}
                    {new Date(trackResult.submittedAt).toLocaleDateString("en-GB")}
                  </p>
                </div>
                {trackResult.stage === "rejected" ? (
                  <div className="bg-red-50 border border-red-200 rounded-xl p-4">
                    <p className="font-black text-red-700">Application not approved</p>
                    <p className="text-red-600 text-sm font-medium mt-1">
                      This application was not approved. Please contact the school office for details.
                    </p>
                  </div>
                ) : (
                  <ol className="space-y-0">
                    {ADMISSION_TRACKER_STAGES.map((stage, i) => {
                      const currentIdx = ADMISSION_TRACKER_STAGES.indexOf(trackResult.stage);
                      const done = i < currentIdx || trackResult.stage === "enrolled";
                      const current = i === currentIdx && trackResult.stage !== "enrolled";
                      return (
                        <li key={stage} className="flex gap-3">
                          <div className="flex flex-col items-center">
                            <div
                              className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-black ${
                                done
                                  ? "bg-green-600 text-white"
                                  : current
                                    ? "bg-blue-600 text-white"
                                    : "bg-gray-200 text-gray-500"
                              }`}
                            >
                              {done ? "✓" : i + 1}
                            </div>
                            {i < ADMISSION_TRACKER_STAGES.length - 1 && (
                              <div className={`w-0.5 flex-1 min-h-6 ${done ? "bg-green-600" : "bg-gray-200"}`} />
                            )}
                          </div>
                          <div className="pb-5">
                            <p className={`font-bold text-sm ${current ? "text-blue-700" : done ? "text-gray-900" : "text-gray-400"}`}>
                              {ADMISSION_STAGE_LABELS[stage]}
                              {current && " — current stage"}
                              {stage === "enrolled" && done && " — welcome to the school!"}
                            </p>
                          </div>
                        </li>
                      );
                    })}
                  </ol>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
