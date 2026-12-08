// components/health/HealthRecordForm.tsx
// Admin create/edit form for one student's health record (Top 10 feature #4).
// Simple list editors (comma-separated inputs) keep the form small; the
// API validates blood group, dates and list sizes (validators/health.ts).
"use client";
import { useState } from "react";
import { Loader2, Plus, Trash2, X } from "lucide-react";
import { BLOOD_GROUPS } from "@/types/health";
import type { HealthRecord, HealthRecordInput, VaccinationRecord, EmergencyContact } from "@/types/health";

function splitList(raw: string): string[] {
  return raw.split(",").map((s) => s.trim()).filter(Boolean);
}

export default function HealthRecordForm({
  studentId,
  initial,
  onSave,
  onCancel,
}: {
  studentId: string;
  initial?: HealthRecord | null;
  onSave: (input: HealthRecordInput) => Promise<unknown> | unknown;
  onCancel: () => void;
}) {
  const [bloodGroup, setBloodGroup] = useState(initial?.bloodGroup || "");
  const [allergies, setAllergies] = useState((initial?.allergies || []).join(", "));
  const [conditions, setConditions] = useState((initial?.chronicConditions || []).join(", "));
  const [vaccinations, setVaccinations] = useState<VaccinationRecord[]>(initial?.vaccinations || []);
  const [contacts, setContacts] = useState<EmergencyContact[]>(initial?.emergencyContacts || []);
  const [medicalNotes, setMedicalNotes] = useState(initial?.medicalNotes || "");
  const [doctorName, setDoctorName] = useState(initial?.doctor?.name || "");
  const [doctorPhone, setDoctorPhone] = useState(initial?.doctor?.phone || "");
  const [doctorClinic, setDoctorClinic] = useState(initial?.doctor?.clinic || "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const inputCls =
    "w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 focus:bg-white";
  const labelCls = "block text-xs font-bold uppercase text-gray-400 mb-1";

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setSaving(true);
    try {
      await onSave({
        bloodGroup: bloodGroup || undefined,
        allergies: splitList(allergies),
        chronicConditions: splitList(conditions),
        vaccinations,
        emergencyContacts: contacts,
        medicalNotes: medicalNotes || undefined,
        doctor:
          doctorName || doctorPhone || doctorClinic
            ? { name: doctorName || undefined, phone: doctorPhone || undefined, clinic: doctorClinic || undefined }
            : undefined,
      });
    } catch (err: any) {
      setError(err?.response?.data?.message || err?.message || "Failed to save health record.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {error && <p className="text-sm font-medium text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">{error}</p>}

      <div>
        <label className={labelCls}>Blood group</label>
        <select value={bloodGroup} onChange={(e) => setBloodGroup(e.target.value)} className={inputCls}>
          <option value="">Not recorded</option>
          {BLOOD_GROUPS.map((g) => (
            <option key={g} value={g}>{g}</option>
          ))}
        </select>
      </div>

      <div>
        <label className={labelCls}>Allergies (comma-separated)</label>
        <input value={allergies} onChange={(e) => setAllergies(e.target.value)} placeholder="e.g. Peanuts, Dust" className={inputCls} />
      </div>

      <div>
        <label className={labelCls}>Chronic conditions (comma-separated)</label>
        <input value={conditions} onChange={(e) => setConditions(e.target.value)} placeholder="e.g. Asthma, Diabetes" className={inputCls} />
      </div>

      <div>
        <label className={labelCls}>Vaccinations</label>
        <div className="space-y-2">
          {vaccinations.map((v, i) => (
            <div key={i} className="flex gap-2">
              <input
                value={v.name}
                onChange={(e) => setVaccinations(vaccinations.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))}
                placeholder="Vaccine name"
                className={inputCls}
              />
              <input
                type="date"
                value={v.date || ""}
                onChange={(e) => setVaccinations(vaccinations.map((x, j) => (j === i ? { ...x, date: e.target.value } : x)))}
                className={inputCls}
              />
              <button type="button" onClick={() => setVaccinations(vaccinations.filter((_, j) => j !== i))} className="shrink-0 p-2 text-red-500 hover:bg-red-50 rounded-lg" aria-label="Remove vaccination">
                <Trash2 size={16} />
              </button>
            </div>
          ))}
          <button type="button" onClick={() => setVaccinations([...vaccinations, { name: "" }])} className="text-xs font-bold text-blue-600 hover:underline flex items-center gap-1">
            <Plus size={14} /> Add vaccination
          </button>
        </div>
      </div>

      <div>
        <label className={labelCls}>Emergency contacts</label>
        <div className="space-y-2">
          {contacts.map((c, i) => (
            <div key={i} className="grid grid-cols-[1fr_1fr_1fr_auto] gap-2">
              <input
                value={c.name}
                onChange={(e) => setContacts(contacts.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))}
                placeholder="Name"
                className={inputCls}
              />
              <input
                value={c.relation || ""}
                onChange={(e) => setContacts(contacts.map((x, j) => (j === i ? { ...x, relation: e.target.value } : x)))}
                placeholder="Relation"
                className={inputCls}
              />
              <input
                value={c.phone}
                onChange={(e) => setContacts(contacts.map((x, j) => (j === i ? { ...x, phone: e.target.value } : x)))}
                placeholder="Phone"
                className={inputCls}
              />
              <button type="button" onClick={() => setContacts(contacts.filter((_, j) => j !== i))} className="shrink-0 p-2 text-red-500 hover:bg-red-50 rounded-lg" aria-label="Remove contact">
                <Trash2 size={16} />
              </button>
            </div>
          ))}
          <button type="button" onClick={() => setContacts([...contacts, { name: "", phone: "" }])} className="text-xs font-bold text-blue-600 hover:underline flex items-center gap-1">
            <Plus size={14} /> Add emergency contact
          </button>
        </div>
      </div>

      <div>
        <label className={labelCls}>Doctor</label>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          <input value={doctorName} onChange={(e) => setDoctorName(e.target.value)} placeholder="Doctor name" className={inputCls} />
          <input value={doctorPhone} onChange={(e) => setDoctorPhone(e.target.value)} placeholder="Phone" className={inputCls} />
          <input value={doctorClinic} onChange={(e) => setDoctorClinic(e.target.value)} placeholder="Clinic / hospital" className={inputCls} />
        </div>
      </div>

      <div>
        <label className={labelCls}>Medical notes</label>
        <textarea value={medicalNotes} onChange={(e) => setMedicalNotes(e.target.value)} rows={3} placeholder="Anything staff should know in an emergency…" className={inputCls} />
      </div>

      <div className="flex gap-2 pt-1">
        <button type="submit" disabled={saving} className="px-4 py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-sm font-bold rounded-xl flex items-center gap-2">
          {saving && <Loader2 size={16} className="animate-spin" />} Save health record
        </button>
        <button type="button" onClick={onCancel} className="px-4 py-2 bg-gray-100 hover:bg-gray-200 text-gray-700 text-sm font-bold rounded-xl flex items-center gap-1">
          <X size={16} /> Cancel
        </button>
      </div>
    </form>
  );
}
