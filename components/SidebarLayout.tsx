"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { signOut } from "firebase/auth";
import { auth } from "@/lib/firebase";
import {
  Menu, X, LogOut, ShieldCheck, ChevronDown, ChevronRight,
} from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { getFilteredMenu, normalizeMenuRole, permissionsForMenuRole } from "@/lib/config/menu.config";
import { logoutUser } from "@/lib/auth/auth-client";

// ─── Menu ──────────────────────────────────────────────
// F3: this component renders the SINGLE canonical menu definition
// (ALL_MENU_GROUPS in lib/config/menu.config.ts) through the shared
// getFilteredMenu rule — it no longer keeps a private MENU_GROUPS copy
// that could drift from the live sidebar (it previously disagreed on
// Finance labels, missed/added items such as "Transcripts & ID Cards",
// and grouped items differently). No route currently renders this
// legacy component; the live sidebar is app/(protected)/layout.tsx.
// NOTE: this component has no feature-flag source, so flag-gated items
// resolve as visible here; the live sidebar resolves flags from
// /admin/feature-flags before rendering.

export default function SidebarLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({});
  const { user, loading: authLoading } = useAuth();

  // F3: no silent role fallback. An absent/unknown role used to default
  // to "teacher" here (restricted menu) while MenuService defaulted the
  // same identity to "superAdmin" (full menu). Unresolved identity now
  // renders no menu at all (see the guard below).
  const normalizedRole = normalizeMenuRole(user?.role);
  const userPermissions: string[] = permissionsForMenuRole(normalizedRole);

  // Single canonical menu + single filter rule (see the note above).
  // Feature flags are resolved by the live sidebar only; this legacy
  // component has no flag source, so flag-gated items resolve as visible.
  const visibleGroups = normalizedRole
    ? getFilteredMenu(normalizedRole, userPermissions, {})
    : [];

  // Sync open groups on initial mount & route navigation so active group is ALWAYS open
  useEffect(() => {
    visibleGroups.forEach((group) => {
      const groupKey = group.key ?? group.title;
      const isActive = group.items.some((item) => pathname === item.path || pathname.startsWith(item.path + "/"));
      if (isActive) {
        setOpenGroups((prev) => {
          if (prev[groupKey] !== true) {
            return { ...prev, [groupKey]: true };
          }
          return prev;
        });
      }
    });
  }, [pathname]);

  const toggleGroup = (key: string, currentlyOpen: boolean) => {
    setOpenGroups((prev) => ({ ...prev, [key]: !currentlyOpen }));
  };

  const handleLogout = async () => {
    await logoutUser("/login");
  };

  if (authLoading) {
    return (
      <div className="flex h-screen items-center justify-center bg-white">
        <div className="animate-spin rounded-full h-12 w-12 border-t-2 border-blue-600" />
      </div>
    );
  }

  // F3: unresolved identity renders no menu — never fall back to a
  // guessed (teacher) menu for a signed-in user whose role is unknown.
  if (!user || !normalizedRole) {
    return (
      <div className="flex h-screen items-center justify-center bg-white">
        <div className="text-center px-6">
          <p className="text-gray-800 font-bold">We couldn&apos;t load your account.</p>
          <p className="text-gray-500 text-sm mt-1">Your role could not be resolved, so no navigation is shown.</p>
          <button
            onClick={() => router.push("/login")}
            className="mt-4 px-4 py-2 rounded-xl bg-blue-600 text-white text-sm font-bold"
          >
            Sign in again
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-screen bg-white">
      <button
        className="md:hidden fixed top-4 right-4 z-50 p-2.5 bg-white rounded-xl shadow-lg border border-gray-100"
        onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
      >
        {isMobileMenuOpen ? <X size={20} /> : <Menu size={20} />}
      </button>

      {isMobileMenuOpen && (
        <div
          className="fixed inset-0 bg-black/40 backdrop-blur-sm z-30 md:hidden"
          onClick={() => setIsMobileMenuOpen(false)}
        />
      )}

      <div
        className={`fixed inset-y-0 left-0 z-40 w-72 flex flex-col transform transition-transform duration-300 ease-in-out md:relative md:translate-x-0 ${
          isMobileMenuOpen ? "translate-x-0" : "-translate-x-full"
        } bg-white border-r border-gray-100 shadow-sm`}
      >
        <div
          className="h-20 px-6 border-b border-gray-100 flex items-center gap-3 cursor-pointer shrink-0"
          onClick={() => router.push("/dashboard")}
        >
          <div className="w-10 h-10 bg-gradient-to-br from-blue-600 to-indigo-600 rounded-xl flex items-center justify-center shadow-md">
            <ShieldCheck className="text-white w-6 h-6" />
          </div>
          <span className="text-2xl font-black text-gray-800">EduPilot</span>
        </div>

        <div className="flex-1 overflow-y-auto py-4 px-3 custom-scrollbar">
          {visibleGroups.map((group) => {
            const groupKey = group.key ?? group.title;
            const isActive = group.items.some((item) => pathname === item.path || pathname.startsWith(item.path + "/"));
            const isOpen = openGroups[groupKey] ?? isActive;

            return (
              <div key={groupKey} className="mb-1">
                <div
                  className="flex items-center justify-between px-3 py-2.5 rounded-xl text-gray-600 hover:bg-gray-50 cursor-pointer transition-colors"
                  onClick={() => toggleGroup(groupKey, isOpen)}
                >
                  <div className="flex items-center gap-3">
                    <group.icon size={18} className={isActive ? "text-blue-600" : "text-gray-400"} />
                    <span className="text-sm font-medium">{group.title}</span>
                  </div>
                  {isOpen ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                </div>

                {isOpen && (
                  <div className="ml-6 mt-1 space-y-1 border-l-2 border-gray-100 pl-2">
                    {group.items.map((item) => {
                      const itemActive = (pathname === item.path || pathname.startsWith(item.path + "/")) && !group.items.some((o:any)=>o.path.length>item.path.length && (pathname===o.path||pathname.startsWith(o.path+"/")));
                      return (
                        <Link
                          key={item.name}
                          href={item.path}
                          onClick={() => setIsMobileMenuOpen(false)}
                          className={`flex items-center gap-3 px-3 py-2 rounded-lg text-sm transition-all ${
                            itemActive
                              ? "bg-blue-50 text-blue-700 font-medium shadow-sm border border-blue-100"
                              : "text-gray-600 hover:bg-gray-50 hover:text-gray-900"
                          }`}
                        >
                          <item.icon size={16} className={itemActive ? "text-blue-600" : "text-gray-400"} />
                          <span>{item.name}</span>
                        </Link>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <div className="p-4 border-t border-gray-100 shrink-0">
          <button
            onClick={handleLogout}
            className="w-full flex items-center gap-3 px-4 py-3 rounded-xl text-red-600 hover:bg-red-50 transition-colors font-bold text-sm"
          >
            <LogOut size={18} />
            <span>Secure Logout</span>
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto bg-slate-50">
        <div className="p-4 md:p-8 max-w-[1600px] mx-auto pb-24 md:pb-8">{children}</div>
      </div>
    </div>
  );
}
