"use client";
import React from "react";
import { motion, useReducedMotion } from "framer-motion";

/**
 * Phase 2 (2027) design system — shared building blocks extracted from
 * the Fee Management colourful gradient language and applied SaaS-wide.
 * Presentation only: values/labels render verbatim, no data logic here.
 */

export type EpTone = "blue" | "green" | "amber" | "pink" | "cyan" | "violet" | "red";
const TONES: EpTone[] = ["blue", "green", "amber", "pink", "cyan", "violet", "red"];

export function PageHeader({
  title, subtitle, icon, actions,
}: { title: string; subtitle?: string; icon?: React.ReactNode; actions?: React.ReactNode }) {
  const reduce = useReducedMotion();
  return (
    <motion.div
      initial={reduce ? false : { opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
      className="flex flex-wrap items-center justify-between gap-4 mb-6"
    >
      <div className="flex items-center gap-4 min-w-0">
        {icon ? (
          <div className="ep-kpi shrink-0 w-14 h-14 flex items-center justify-center text-white [&_svg]:w-7 [&_svg]:h-7"
               style={{ background: "var(--ep-grad-primary)" }}>{icon}</div>
        ) : null}
        <div className="min-w-0">
          <h1 className="text-3xl font-black ep-gradient-text leading-tight">{title}</h1>
          {subtitle ? <p className="text-slate-500 mt-1 font-medium">{subtitle}</p> : null}
        </div>
      </div>
      {actions ? <div className="flex items-center gap-3 flex-wrap">{actions}</div> : null}
    </motion.div>
  );
}

export function ColourTabs<T extends string>({
  tabs, value, onChange, ariaLabel,
}: {
  tabs: { id: T; label: string; icon?: React.ReactNode }[];
  value: T; onChange: (id: T) => void; ariaLabel?: string;
}) {
  return (
    <div className="ep-tabs" role="tablist" aria-label={ariaLabel}>
      {tabs.map((t, i) => (
        <button key={t.id} role="tab" data-tone={TONES[i % TONES.length]}
          aria-selected={value === t.id} onClick={() => onChange(t.id)}
          className="ep-tab inline-flex items-center gap-2">
          {t.icon}{t.label}
        </button>
      ))}
    </div>
  );
}

export function KpiCard({
  title, value, subtitle, icon, tone = "blue",
}: { title: string; value: React.ReactNode; subtitle?: React.ReactNode; icon?: React.ReactNode; tone?: EpTone }) {
  const reduce = useReducedMotion();
  const grad = tone === "blue" ? "var(--ep-grad-primary)" : `var(--ep-grad-${tone})`;
  return (
    <motion.div
      initial={reduce ? false : { opacity: 0, y: 20, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
      className="ep-kpi p-6" style={{ background: grad }}>
      <div className="flex items-start justify-between gap-3 relative z-10">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-white/90">{title}</p>
          <p className="text-3xl font-black mt-2 tabular-nums leading-tight break-words">{value}</p>
          {subtitle ? <p className="text-xs text-white/85 mt-1 font-medium">{subtitle}</p> : null}
        </div>
        {icon ? <div className="opacity-60 shrink-0 [&_svg]:w-10 [&_svg]:h-10">{icon}</div> : null}
      </div>
    </motion.div>
  );
}

export function SectionCard({
  title, icon, children, className = "",
}: { title?: string; icon?: React.ReactNode; children: React.ReactNode; className?: string }) {
  const reduce = useReducedMotion();
  return (
    <motion.section
      initial={reduce ? false : { opacity: 0, y: 18 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: "-40px" }}
      transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
      className={`ep-card p-6 ${className}`}>
      {title ? (
        <h2 className="text-lg font-extrabold text-slate-900 mb-4 flex items-center gap-2">
          {icon}<span className="ep-gradient-text">{title}</span>
        </h2>
      ) : null}
      {children}
    </motion.section>
  );
}
