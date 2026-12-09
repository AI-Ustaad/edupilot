// components/health/HealthRecordCard.tsx
// Read-only display of a student's health record. Shared by the admin
// student profile, the teacher class view and the parent view. Teacher
// entries never carry doctor details or medical notes (the teacher API
// does not return them), so nothing sensitive can leak through this card.
import { HeartPulse, AlertTriangle, Pill, Syringe, Phone, Stethoscope, FileText } from "lucide-react";
import type { HealthRecord, TeacherHealthEntry } from "@/types/health";

type DisplayRecord = Partial<HealthRecord> & Partial<TeacherHealthEntry> & { seededFromStudent?: boolean };

function Chip({ children, tone }: { children: React.ReactNode; tone: "red" | "amber" | "blue" | "gray" }) {
  const tones = {
    red: "bg-red-50 text-red-700 border-red-200",
    amber: "bg-amber-50 text-amber-700 border-amber-200",
    blue: "bg-blue-50 text-blue-700 border-blue-200",
    gray: "bg-gray-50 text-gray-600 border-gray-200",
  };
  return (
    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-bold border ${tones[tone]}`}>
      {children}
    </span>
  );
}

export default function HealthRecordCard({ record }: { record: DisplayRecord }) {
  const allergies = record.allergies ?? [];
  const conditions = record.chronicConditions ?? [];
  const vaccinations = record.vaccinations ?? [];
  const contacts = record.emergencyContacts ?? [];
  const hasAnything =
    record.bloodGroup || allergies.length > 0 || conditions.length > 0 || vaccinations.length > 0 ||
    contacts.length > 0 || record.medicalNotes || record.doctor?.name;

  return (
    <div className="space-y-4">
      {record.seededFromStudent && (
        <p className="text-xs font-medium text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
          No health record saved yet — showing what is already on the student file (blood group / medical
          conditions / guardian contact). Ask an admin to save a full record.
        </p>
      )}
      {!hasAnything && (
        <p className="text-sm text-gray-400 font-medium">No health information on file.</p>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-1.5 text-sm font-bold text-gray-800">
          <HeartPulse size={16} className="text-red-500" /> Blood group:
        </span>
        {record.bloodGroup ? (
          <Chip tone="red">{record.bloodGroup}</Chip>
        ) : (
          <span className="text-sm text-gray-400">Not recorded</span>
        )}
      </div>

      <div>
        <p className="text-xs font-bold uppercase text-gray-400 mb-2 flex items-center gap-1">
          <AlertTriangle size={14} className="text-amber-500" /> Allergies
        </p>
        {allergies.length > 0 ? (
          <div className="flex flex-wrap gap-2">
            {allergies.map((a, i) => (
              <Chip key={i} tone="amber">{a}</Chip>
            ))}
          </div>
        ) : (
          <p className="text-sm text-gray-400">None recorded</p>
        )}
      </div>

      <div>
        <p className="text-xs font-bold uppercase text-gray-400 mb-2 flex items-center gap-1">
          <Pill size={14} className="text-purple-500" /> Chronic conditions
        </p>
        {conditions.length > 0 ? (
          <div className="flex flex-wrap gap-2">
            {conditions.map((c, i) => (
              <Chip key={i} tone="blue">{c}</Chip>
            ))}
          </div>
        ) : (
          <p className="text-sm text-gray-400">None recorded</p>
        )}
      </div>

      {vaccinations.length > 0 && (
        <div>
          <p className="text-xs font-bold uppercase text-gray-400 mb-2 flex items-center gap-1">
            <Syringe size={14} className="text-green-600" /> Vaccinations
          </p>
          <div className="space-y-1">
            {vaccinations.map((v, i) => (
              <div key={i} className="flex justify-between text-sm border-b border-gray-100 pb-1">
                <span className="font-medium text-gray-700">{v.name}{v.dose ? ` (${v.dose})` : ""}</span>
                <span className="text-gray-500">{v.date || "—"}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {contacts.length > 0 && (
        <div>
          <p className="text-xs font-bold uppercase text-gray-400 mb-2 flex items-center gap-1">
            <Phone size={14} className="text-blue-500" /> Emergency contacts
          </p>
          <div className="space-y-1">
            {contacts.map((c, i) => (
              <div key={i} className="flex justify-between text-sm border-b border-gray-100 pb-1">
                <span className="font-medium text-gray-700">
                  {c.name}{c.relation ? ` (${c.relation})` : ""}
                </span>
                <span className="font-bold text-gray-900">{c.phone}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {(record.doctor?.name || record.doctor?.phone || record.doctor?.clinic) && (
        <div>
          <p className="text-xs font-bold uppercase text-gray-400 mb-2 flex items-center gap-1">
            <Stethoscope size={14} className="text-teal-600" /> Doctor
          </p>
          <p className="text-sm text-gray-700 font-medium">
            {record.doctor?.name || "—"}
            {record.doctor?.clinic ? ` • ${record.doctor.clinic}` : ""}
            {record.doctor?.phone ? ` • ${record.doctor.phone}` : ""}
          </p>
        </div>
      )}

      {record.medicalNotes && (
        <div>
          <p className="text-xs font-bold uppercase text-gray-400 mb-2 flex items-center gap-1">
            <FileText size={14} className="text-gray-500" /> Medical notes
          </p>
          <p className="text-sm text-gray-700 whitespace-pre-wrap">{record.medicalNotes}</p>
        </div>
      )}
    </div>
  );
}
