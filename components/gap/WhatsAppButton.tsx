"use client";
import React from "react";
import { MessageCircle } from "lucide-react";
import { waMeLink, pkPhoneProblem } from "@/lib/gap/core";

/** Free WhatsApp tier: opens wa.me with prefilled Urdu message; staff taps Send. No automation, no cost. */
export default function WhatsAppButton({ phone, message, label = "WhatsApp" }: { phone?: string | null; message: string; label?: string }) {
  const link = phone ? waMeLink(phone, message) : null;
  if (!link) { const reason = pkPhoneProblem(phone); return <span className="text-xs text-slate-400" title={reason || undefined}>{reason || "No mobile"}</span>; }
  return (
    <a href={link} target="_blank" rel="noreferrer"
      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-green-600 text-white text-xs font-bold hover:bg-green-700 whitespace-nowrap">
      <MessageCircle size={14} /> {label}
    </a>
  );
}
