"use client";
import React, { useEffect, useState } from "react";
import { motion, useReducedMotion, useScroll, useTransform } from "framer-motion";
import Link from "next/link";
import {
  Users, CalendarCheck, Wallet, BarChart3, Smartphone, Brain,
  ShieldCheck, BookOpen, GraduationCap, Award, Menu, X,
  ArrowRight, Sparkles, CheckCircle2, ClipboardList, MessageCircle,
} from "lucide-react";
import LanguageSwitcher from "@/components/LanguageSwitcher";
import { useAuth } from "@/context/AuthContext";
import { resolveAuthenticatedHome } from "@/lib/api/client";

/**
 * Landing page — Phase 2 (2027) redefine.
 * Modern animated SaaS look, honest copy only: features listed are
 * modules that exist in the product; no invented testimonials,
 * user counts, accuracy figures or pricing claims.
 */

const fadeUp = {
  hidden: { opacity: 0, y: 44 },
  visible: { opacity: 1, y: 0, transition: { duration: 0.65, ease: [0.22, 1, 0.36, 1] as const } },
};
const stagger = { hidden: {}, visible: { transition: { staggerChildren: 0.09 } } };

const FEATURES = [
  { icon: Users, tone: "var(--ep-grad-primary)", title: "Student Management", desc: "Complete student lifecycle — admissions, classes, sections, roll numbers and a 360° student profile." },
  { icon: CalendarCheck, tone: "var(--ep-grad-green)", title: "Attendance", desc: "Daily student and staff attendance with leave management and honest attendance percentages." },
  { icon: Wallet, tone: "var(--ep-grad-amber)", title: "Fee Management", desc: "Fee ledger, collection, receipts and month-wise totals that always agree with the dashboard." },
  { icon: Award, tone: "var(--ep-grad-pink)", title: "Exams & Results", desc: "Marks entry, exam center, report cards, transcripts and GPA — one consistent source of truth." },
  { icon: Smartphone, tone: "var(--ep-grad-cyan)", title: "Parent Portal", desc: "Parents see fees, attendance, results, homework and timetable — only their own child, securely." },
  { icon: Brain, tone: "var(--ep-grad-violet)", title: "Smart Dashboards", desc: "Live analytics for fees, attendance and enrolment, with role-based access for every user." },
  { icon: ClipboardList, tone: "var(--ep-grad-green)", title: "Timetable & Academics", desc: "Weekly timetables, lesson plans, homework, assignments, syllabus and video lectures." },
  { icon: MessageCircle, tone: "var(--ep-grad-primary)", title: "Communication", desc: "Guardian directory, school chat and email alerts with per-type controls." },
  { icon: ShieldCheck, tone: "var(--ep-grad-red)", title: "Security & Audit", desc: "Role permissions, audit center and security center — every action accounted for." },
];

const MODULES = ["Students", "Fees", "Attendance", "Exams", "Timetable", "Staff & Payroll", "Parents", "Library", "Transport", "Analytics"];

export default function LandingClient() {
  const reduce = useReducedMotion();
  const { user, loading: authLoading } = useAuth();

  // Signed-in visitors go to their role home (parent →
  // /parent/dashboard, guest/no-tenant → /onboarding, everyone else
  // → /dashboard, mirroring the login page). Logged-out visitors
  // stay on the landing page — the /auth/me probe's 401 must not
  // bounce them to /login (see shouldRedirectToLogin in
  // lib/api/client.ts).
  useEffect(() => {
    if (authLoading) return;
    const destination = resolveAuthenticatedHome(user);
    if (destination) {
      window.location.href = destination;
    }
  }, [user, authLoading]);
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const { scrollYProgress } = useScroll();
  const heroY = useTransform(scrollYProgress, [0, 0.25], [0, reduce ? 0 : -60]);

  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 24);
    window.addEventListener("scroll", on);
    return () => window.removeEventListener("scroll", on);
  }, []);

  return (
    <div className="min-h-screen text-white ep-hero-bg overflow-x-hidden">
      <motion.header initial={{ y: -12, opacity: 0.85 }} animate={{ y: 0, opacity: 1 }} transition={{ duration: 0.55 }}
        className={`fixed top-0 inset-x-0 z-50 transition-all ${scrolled ? "bg-[#070b1d]/80 backdrop-blur-xl border-b border-white/10" : ""}`}>
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-[72px] flex items-center justify-between">
          <Link href="/" className="flex items-center gap-3">
            <span className="w-10 h-10 rounded-2xl flex items-center justify-center shadow-lg ep-kpi" style={{ background: "var(--ep-grad-primary)" }}>
              <GraduationCap className="w-6 h-6 relative z-10" />
            </span>
            <span className="text-xl font-black tracking-tight">EduPilot</span>
          </Link>
          <nav className="hidden md:flex items-center gap-8 text-sm font-semibold text-white/80">
            <a href="#features" className="hover:text-white transition">Features</a>
            <a href="#modules" className="hover:text-white transition">Modules</a>
            <a href="#security" className="hover:text-white transition">Security</a>
            <LanguageSwitcher />
            <Link href="/login" className="hover:text-white transition">Login</Link>
            <Link href="/login" className="ep-kpi px-5 py-2.5 font-bold text-sm inline-flex items-center gap-2" style={{ background: "var(--ep-grad-pink)" }}>
              <span className="relative z-10 inline-flex items-center gap-2">Start Free <ArrowRight size={16} /></span>
            </Link>
          </nav>
          <button className="md:hidden p-2" onClick={() => setOpen(!open)} aria-label="Toggle menu">
            {open ? <X /> : <Menu />}
          </button>
        </div>
        {open && (
          <div className="md:hidden px-6 pb-6 flex flex-col gap-4 font-semibold text-white/85">
            <a href="#features" onClick={() => setOpen(false)}>Features</a>
            <a href="#modules" onClick={() => setOpen(false)}>Modules</a>
            <a href="#security" onClick={() => setOpen(false)}>Security</a>
            <Link href="/login">Login</Link>
          </div>
        )}
      </motion.header>

      <motion.section style={{ y: heroY }} className="relative pt-40 pb-24 px-4">
        <div className="max-w-5xl mx-auto text-center">
          <motion.div variants={stagger} initial="hidden" animate="visible">
            <motion.p variants={fadeUp} className="inline-flex items-center gap-2 ep-glass-dark px-4 py-2 text-sm font-bold text-white/90">
              <Sparkles size={16} className="text-amber-300" /> The modern operating system for schools
            </motion.p>
            <motion.h1 variants={fadeUp} className="mt-8 text-5xl sm:text-6xl lg:text-7xl font-black leading-[1.05] tracking-tight">
              Run your whole school<br /><span className="ep-aurora-text">from one dashboard</span>
            </motion.h1>
            <motion.p variants={fadeUp} className="mt-6 text-lg sm:text-xl text-white/70 max-w-3xl mx-auto font-medium">
              Students, fees, attendance, exams, staff and parents — EduPilot brings every
              module together with live analytics and a secure parent portal.
            </motion.p>
            <motion.div variants={fadeUp} className="mt-10 flex flex-wrap justify-center gap-4">
              <Link href="/login" className="ep-kpi px-8 py-4 font-black inline-flex items-center gap-2" style={{ background: "var(--ep-grad-primary)" }}>
                <span className="relative z-10 inline-flex items-center gap-2">Get Started <ArrowRight size={18} /></span>
              </Link>
              <a href="#features" className="ep-glass-dark px-8 py-4 font-bold hover:bg-white/10 transition">Explore Features</a>
            </motion.div>
            <motion.div variants={fadeUp} className="mt-10 flex flex-wrap justify-center gap-x-8 gap-y-3 text-sm font-semibold text-white/75">
              {["Role-based access", "Parent portal included", "Live fee & attendance analytics"].map((t) => (
                <span key={t} className="inline-flex items-center gap-2"><CheckCircle2 size={16} className="text-emerald-300" />{t}</span>
              ))}
            </motion.div>
          </motion.div>

          <motion.div initial={{ opacity: 0.85, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.35, duration: 0.8 }}
            className="mt-16 grid sm:grid-cols-3 gap-5 text-left">
            {[
              { icon: Wallet, tone: "var(--ep-grad-green)", title: "Fee Collection", line: "Ledger, receipts and pending — always in sync." },
              { icon: CalendarCheck, tone: "var(--ep-grad-cyan)", title: "Attendance Today", line: "Marked present, absent and leave at a glance." },
              { icon: BarChart3, tone: "var(--ep-grad-violet)", title: "Results & GPA", line: "Report cards and transcripts in one click." },
            ].map((c, i) => (
              <div key={c.title} className={`ep-glass-dark p-6 ${reduce ? "" : "ep-float"}`} style={{ animationDelay: `${i * 1.2}s` }}>
                <span className="ep-kpi w-12 h-12 flex items-center justify-center" style={{ background: c.tone }}>
                  <c.icon className="w-6 h-6 relative z-10" />
                </span>
                <h3 className="mt-4 font-extrabold text-lg">{c.title}</h3>
                <p className="mt-1 text-white/65 font-medium text-sm">{c.line}</p>
              </div>
            ))}
          </motion.div>
        </div>
      </motion.section>

      <section id="modules" className="py-10 border-y border-white/10 bg-white/[0.03]">
        <div className="max-w-7xl mx-auto px-4 flex flex-wrap justify-center gap-3">
          {MODULES.map((m, i) => (
            <motion.span key={m} initial={{ opacity: 0, scale: 0.9 }} whileInView={{ opacity: 1, scale: 1 }}
              viewport={{ once: true }} transition={{ delay: i * 0.05 }}
              className="ep-glass-dark px-5 py-2.5 font-bold text-sm">{m}</motion.span>
          ))}
        </div>
      </section>

      <section id="features" className="py-24 px-4">
        <div className="max-w-7xl mx-auto">
          <motion.div variants={stagger} initial="hidden" whileInView="visible" viewport={{ once: true, margin: "-80px" }} className="text-center">
            <motion.h2 variants={fadeUp} className="text-4xl sm:text-5xl font-black">Everything your institution needs</motion.h2>
            <motion.p variants={fadeUp} className="mt-4 text-white/65 text-lg font-medium max-w-2xl mx-auto">
              One connected platform for administration, academics, finance and parents.
            </motion.p>
          </motion.div>
          <motion.div variants={stagger} initial="hidden" whileInView="visible" viewport={{ once: true, margin: "-60px" }}
            className="mt-14 grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {FEATURES.map((f) => (
              <motion.article key={f.title} variants={fadeUp} whileHover={reduce ? undefined : { y: -8 }}
                className="ep-glass-dark p-7 hover:bg-white/[0.09] transition-colors">
                <span className="ep-kpi w-14 h-14 flex items-center justify-center" style={{ background: f.tone }}>
                  <f.icon className="w-7 h-7 relative z-10" />
                </span>
                <h3 className="mt-5 text-xl font-extrabold">{f.title}</h3>
                <p className="mt-2 text-white/65 font-medium leading-relaxed">{f.desc}</p>
              </motion.article>
            ))}
          </motion.div>
        </div>
      </section>

      <section id="security" className="pb-24 px-4">
        <motion.div initial={{ opacity: 0, y: 44 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }}
          transition={{ duration: 0.7 }} className="max-w-5xl mx-auto ep-glass-dark p-10 sm:p-14 text-center relative overflow-hidden">
          <ShieldCheck className="w-14 h-14 mx-auto text-emerald-300" />
          <h2 className="mt-6 text-3xl sm:text-4xl font-black">Secure by design, honest by default</h2>
          <p className="mt-4 text-white/65 text-lg font-medium max-w-2xl mx-auto">
            Role-based permissions, a full audit center, and figures that come from your
            real records — never invented numbers.
          </p>
          <Link href="/login" className="ep-kpi mt-9 px-9 py-4 font-black inline-flex items-center gap-2" style={{ background: "var(--ep-grad-green)" }}>
            <span className="relative z-10 inline-flex items-center gap-2">Launch Your School <ArrowRight size={18} /></span>
          </Link>
        </motion.div>
      </section>

      <footer className="border-t border-white/10 py-10 px-4">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-4 text-sm font-semibold text-white/55">
          <span className="inline-flex items-center gap-2"><BookOpen size={16} /> EduPilot — School Management</span>
          <span>© 2026 EduPilot. All rights reserved.</span>
        </div>
      </footer>
    </div>
  );
}
