"use client";
import { useRouter, usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import Link from "next/link";
import { LogOut, Home, CalendarCheck, Award, Wallet, Clock, BookOpen, MessageSquare, FileText, ClipboardList, Timer, Bus, UserCircle } from "lucide-react";
import { signOut } from "firebase/auth";
import { auth } from "@/lib/firebase";
import RequirePermission from "@/components/RequirePermission";
import { PERMISSIONS } from "@/lib/auth/permissions";

const NAV_LINKS = [
  { href: "/parent/dashboard", label: "Dashboard", icon: Home },
  { href: "/parent/attendance", label: "Attendance", icon: CalendarCheck },
  { href: "/parent/results", label: "Results", icon: Award },
  { href: "/parent/documents", label: "Documents", icon: FileText },
  { href: "/parent/fees", label: "Fees", icon: Wallet },
  { href: "/parent/transport", label: "Transport", icon: Bus },
  { href: "/parent/timetable", label: "Timetable", icon: Clock },
  { href: "/parent/homework", label: "Homework", icon: BookOpen },
  { href: "/parent/assignments", label: "Assignments", icon: ClipboardList },
  { href: "/parent/exams", label: "Exams", icon: Timer },
  { href: "/parent/library", label: "Library", icon: BookOpen },
  { href: "/parent/chat", label: "Chat", icon: MessageSquare },
  { href: "/parent/profile", label: "Profile", icon: UserCircle },
];

// Gap point 7: Urdu/RTL parent surface. Toggle flips dir + nav labels;
// choice persists on the device. Page bodies stay as authored.
const URDU_LABELS: Record<string, string> = {
  Dashboard: "ڈیش بورڈ", Attendance: "حاضری", Results: "نتیجہ", Documents: "دستاویزات",
  Fees: "فیس", Transport: "ٹرانسپورٹ", Timetable: "ٹائم ٹیبل", Homework: "ہوم ورک",
  Assignments: "اسائنمنٹس", Exams: "امتحانات", Library: "لائبریری", Chat: "چیٹ", Profile: "پروفائل",
};

export default function ParentLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [urdu, setUrdu] = useState(false);
  useEffect(() => { setUrdu(localStorage.getItem("edupilot-parent-lang") === "ur"); }, []);
  const toggleLang = () => {
    const next = !urdu;
    setUrdu(next);
    localStorage.setItem("edupilot-parent-lang", next ? "ur" : "en"); window.dispatchEvent(new Event("edupilot-parent-lang"));
  };
  const label = (en: string) => (urdu ? URDU_LABELS[en] || en : en);

  const handleLogout = async () => {
    try {
      await signOut(auth);
      await fetch("/api/v1/auth/logout", { method: "POST" });
      window.location.href = "/";
    } catch (error) {
      console.error("Logout failed", error);
    }
  };

  return (
    <RequirePermission permissions={[PERMISSIONS.parents.view]}>
      <div className="min-h-screen bg-slate-50" dir={urdu ? "rtl" : "ltr"} lang={urdu ? "ur" : "en"} style={urdu ? { fontFamily: "'Noto Nastaliq Urdu', serif" } : undefined}>
        {/* سادہ نیویگیشن بار */}
        <nav className="bg-white shadow-sm border-b px-6 py-3 flex flex-wrap gap-x-4 gap-y-2 justify-between items-center">
          <Link href="/parent/dashboard" className="font-bold text-xl text-blue-600 flex items-center gap-2">
            <Home size={20} /> {urdu ? "ایڈو پائلٹ — والدین" : "EduPilot Parent"}
          </Link>
          <div className="hidden md:flex flex-wrap justify-end items-center gap-1 pr-2 min-w-0">
            {NAV_LINKS.map((link) => {
              const Icon = link.icon;
              const active = pathname === link.href;
              return (
                <Link
                  key={link.href}
                  href={link.href}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-bold transition-colors ${active ? "bg-blue-100 text-blue-700" : "text-gray-600 hover:bg-gray-100"}`}
                >
                  <Icon size={16} /> {label(link.label)}
                </Link>
              );
            })}
          </div>
          <button onClick={toggleLang} className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-sm font-bold hover:bg-emerald-700">
            {urdu ? "English" : "اردو"}
          </button>
          <button
            onClick={handleLogout}
            className="flex items-center gap-2 text-red-500 hover:bg-red-50 px-3 py-1 rounded-lg transition-colors font-bold"
          >
            <LogOut size={18} /> {urdu ? "لاگ آؤٹ" : "Logout"}
          </button>
        </nav>
        {/* Mobile nav */}
        <div className="md:hidden bg-white border-b px-4 py-2 flex gap-1 overflow-x-auto">
          {NAV_LINKS.map((link) => {
            const Icon = link.icon;
            const active = pathname === link.href;
            return (
              <Link
                key={link.href}
                href={link.href}
                className={`flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap ${active ? "bg-blue-100 text-blue-700" : "text-gray-600"}`}
              >
                <Icon size={14} /> {label(link.label)}
              </Link>
            );
          })}
        </div>
        <main className="p-4 md:p-6">{children}</main>
      </div>
    </RequirePermission>
  );
}
