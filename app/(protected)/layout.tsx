"use client";

import { useState, useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import { signOut } from "firebase/auth";
import { auth } from "@/lib/firebase";
import { Menu, X, LogOut, ShieldCheck, ChevronDown, ChevronRight } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { motion, AnimatePresence } from "framer-motion";
import LanguageSwitcher from "@/components/LanguageSwitcher";
import MobileBottomNav from "@/components/MobileBottomNav";
import OfflineQueueBanner from "@/components/gap/OfflineQueueBanner";
import { useParentLang } from "@/hooks/useParentLang";
import { parentSidebarLabel } from "@/lib/utils/parentSidebarLabels";

// 🚀 Enterprise Imports
import GlobalSearch from "@/components/GlobalSearch";
import { logger } from "@/lib/logger/logger";
import NotificationsDropdown from "@/components/NotificationsDropdown";
import { useRealtimeNotifications } from "@/hooks/useRealtimeNotifications";
import { useRealtimeDashboard } from "@/hooks/useRealtimeDashboard";
import { resolveMenuForUser } from "@/lib/config/menu.config"; 
import apiClient from "@/lib/api/client";
import { safeObject } from "@/lib/api/safeResponse";

// 🟢 NEW: Enterprise Runtime Providers
import { logoutUser } from "@/lib/auth/auth-client";
import { isRouteDeniedForRole, roleHomePath } from "@/lib/auth/route-access";
import { ConfigurationProvider } from "./providers/ConfigurationProvider";
import { RuntimeProvider } from "./providers/RuntimeProvider";

export default function ProtectedLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({});
  const [featureFlags, setFeatureFlags] = useState<Record<string, boolean>>({});
  // F3: the menu must not render until the feature flags have resolved.
  // Previously flags started as {} and a failed/slow fetch silently left
  // them there, so flag-gated items showed in one session and hid in
  // another for the same user. "loading" -> spinner, "error" -> error
  // panel with retry, never a guessed menu.
  const [flagsState, setFlagsState] = useState<"loading" | "ready" | "error">("loading");
  const [flagsRetry, setFlagsRetry] = useState(0);
  const [isLoaded, setIsLoaded] = useState(false);

  const { user, loading: authLoading } = useAuth();
  // Parent Urdu toggle must switch the sidebar too (labels + dir), not
  // only page headings. Persisted by parent layout in localStorage.
  const { urdu: parentUrdu } = useParentLang();
  const sidebarUrdu = user?.role === "parent" && parentUrdu;
  const sideLabel = (en: string) => parentSidebarLabel(en, sidebarUrdu);
  // F3: no silent role fallback. An absent/unknown role used to default
  // to "teacher" here (restricted menu) while MenuService defaulted the
  // same identity to "superAdmin" (full menu). resolveMenuForUser refuses
  // to render a menu for an unresolved role instead.

  // 🚀 Real-time Listeners (Live Notifications & Dashboard)
  useRealtimeNotifications();
  useRealtimeDashboard();

  // Helper to determine if a group contains the current active route
  const isGroupActive = (group: any) => {
    return group.items?.some((item: any) => {
      const p = item.path || item.href;
      if (!p) return false;
      return pathname === p || pathname.startsWith(p + "/");
    });
  };

  // Fetch feature flags using Axios (Enterprise Pattern)
  useEffect(() => {
    // No tenant -> no tenant flags exist; resolve immediately so the menu
    // is not blocked on a fetch that can never run.
    if (!user?.tenantId) {
      setFeatureFlags({});
      setFlagsState("ready");
      return;
    }

    let cancelled = false;
    setFlagsState("loading");
    // 🚀 FIX: Removed /api/v1 because apiClient already has it as baseURL
    apiClient.get("/admin/feature-flags")
      .then(res => {
        if (cancelled) return;
        const data = safeObject(res);
        if (data && Object.keys(data).length > 0) setFeatureFlags(data);
        setFlagsState("ready");
      })
      .catch((err) => {
        if (cancelled) return;
        // 403 is a stable authorization outcome, not a transient failure:
        // this role may not view flag settings, so no admin-disabled flags
        // apply to its menu (deterministic per role). Any other failure
        // (network / 5xx / timeout) leaves the flags unknown, so the menu
        // must not render from a guessed {} — show the error state instead.
        if (err?.response?.status === 403) {
          setFeatureFlags({});
          setFlagsState("ready");
        } else {
          console.error(err);
          setFlagsState("error");
        }
      });
    return () => { cancelled = true; };
  }, [user?.tenantId, flagsRetry]);

  // Single menu-resolution entry point (shared with SidebarLayout and
  // MenuService): deterministic for a given user/role/tenant. While the
  // role or the flags are unresolved this yields no menu at all.
  const menuResolution = resolveMenuForUser({
    role: user?.role ?? null,
    featureFlags,
    featureFlagsLoaded: flagsState === "ready",
  });
  const visibleGroups = menuResolution.status === "ready" ? menuResolution.groups : [];

  // Sync open groups on initial mount & route navigation so active group is ALWAYS open
  useEffect(() => {
    if (!visibleGroups || visibleGroups.length === 0) return;
    visibleGroups.forEach((group: any) => {
      if (isGroupActive(group)) {
        const key = group.title || group.key;
        setOpenGroups((prev) => {
          if (prev[key] !== true) {
            return { ...prev, [key]: true };
          }
          return prev;
        });
      }
    });
    setIsLoaded(true);
  }, [pathname, visibleGroups]);

  const toggleGroup = (key: string, currentlyOpen: boolean) => {
    setOpenGroups((prev) => ({ ...prev, [key]: !currentlyOpen }));
  };

  const handleLogout = async () => {
    try {
      await logoutUser("/");
    } catch (error) {
      logger.error("Logout error:", { metadata: { error } });
    }
  };

  // 1. Auth Loading Guard (Checking Firebase Auth)
  if (authLoading) {
    return (
      <div className="flex h-screen items-center justify-center bg-slate-50">
        <div className="flex flex-col items-center gap-4">
          <div className="animate-spin rounded-full h-12 w-12 border-t-2 border-b-2 border-blue-600" />
          <p className="text-gray-600 font-medium">Authenticating User...</p>
        </div>
      </div>
    );
  }

  // F3: never render a guessed menu. An identity that failed to load, a
  // role that cannot be resolved, or feature flags that failed to load
  // all render an explicit state instead of a wrong (e.g. teacher) menu.
  if (!user) {
    return (
      <div className="flex h-screen items-center justify-center bg-slate-50">
        <div className="flex flex-col items-center gap-4 px-6 text-center">
          <p className="text-gray-900 font-bold">We couldn&apos;t load your account.</p>
          <p className="text-gray-600 text-sm">Please sign in again to continue.</p>
          <button
            onClick={() => router.push("/login")}
            className="px-4 py-2 rounded-xl bg-blue-600 text-white text-sm font-bold"
          >
            Sign in again
          </button>
        </div>
      </div>
    );
  }

  // Item D + batch 3 item 6: non-staff roles are denied staff/admin
  // routes cleanly here — before the unresolved-role / feature-flag
  // states and before any page mounts, so every staff surface denies
  // identically (middleware lets these requests through to here).
  // /admin/school-setup used to hang a parent on an endless spinner
  // because its permission wrapper sat behind a loading check that
  // could never resolve for them.
  if (isRouteDeniedForRole(user.role, pathname)) {
    return (
      <div className="flex h-screen items-center justify-center bg-slate-50 px-6">
        <div className="flex flex-col items-center gap-4 text-center max-w-md">
          <p className="text-gray-900 font-bold text-lg">Access Denied</p>
          <p className="text-gray-600 text-sm">
            This area is for school staff. Please contact your administrator
            if you believe this is a mistake.
          </p>
          <div className="flex gap-3">
            <button
              onClick={() => router.push(roleHomePath(user.role))}
              className="px-4 py-2 rounded-xl bg-blue-600 text-white text-sm font-bold"
            >
              Go to my dashboard
            </button>
            <button
              onClick={handleLogout}
              className="px-4 py-2 rounded-xl bg-white border border-gray-200 text-red-600 text-sm font-bold"
            >
              Secure Logout
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (menuResolution.status === "unresolved" && menuResolution.reason === "role") {
    return (
      <div className="flex h-screen items-center justify-center bg-slate-50">
        <div className="flex flex-col items-center gap-4 px-6 text-center">
          <p className="text-gray-900 font-bold">We couldn&apos;t resolve your role.</p>
          <p className="text-gray-600 text-sm">No navigation is shown until your account role is known.</p>
          <button
            onClick={() => router.push("/login")}
            className="px-4 py-2 rounded-xl bg-blue-600 text-white text-sm font-bold"
          >
            Sign in again
          </button>
        </div>
      </div>
    );
  }

  if (flagsState === "error") {
    return (
      <div className="flex h-screen items-center justify-center bg-slate-50">
        <div className="flex flex-col items-center gap-4 px-6 text-center">
          <p className="text-gray-900 font-bold">Navigation settings couldn&apos;t be loaded.</p>
          <p className="text-gray-600 text-sm">The menu is hidden rather than shown incomplete.</p>
          <button
            onClick={() => setFlagsRetry((r) => r + 1)}
            className="px-4 py-2 rounded-xl bg-blue-600 text-white text-sm font-bold"
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  if (flagsState === "loading") {
    return (
      <div className="flex h-screen items-center justify-center bg-slate-50">
        <div className="flex flex-col items-center gap-4">
          <div className="animate-spin rounded-full h-12 w-12 border-t-2 border-b-2 border-blue-600" />
          <p className="text-gray-600 font-medium">Loading navigation...</p>
        </div>
      </div>
    );
  }

  // Item D: parents land on their own dashboard, never the staff one.
  if (user.role === "parent" && pathname === "/dashboard") {
    router.replace("/parent/dashboard");
    return (
      <div className="flex h-screen items-center justify-center bg-slate-50">
        <div className="animate-spin rounded-full h-12 w-12 border-t-2 border-b-2 border-blue-600" />
      </div>
    );
  }

  // 2. Wrap the ENTIRE Layout with ConfigurationProvider and RuntimeProvider
  return (
    <ConfigurationProvider>
      <RuntimeProvider>
        <div className="flex h-screen overflow-hidden ep-aurora" dir={sidebarUrdu ? "rtl" : "ltr"} lang={sidebarUrdu ? "ur" : undefined} style={sidebarUrdu ? { fontFamily: "'Noto Nastaliq Urdu', serif" } : undefined}>
          {/* Mobile Menu Button */}
          <button
            className="md:hidden fixed top-4 right-4 z-50 p-2.5 bg-white rounded-xl shadow-lg border border-gray-100 hover:bg-gray-50 transition"
            onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
            aria-label="Toggle menu"
          >
            {isMobileMenuOpen ? (
              <X size={24} className="text-gray-700" />
            ) : (
              <Menu size={24} className="text-gray-700" />
            )}
          </button>

          {/* Mobile Overlay */}
          <AnimatePresence>
            {isMobileMenuOpen && (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="fixed inset-0 bg-black/40 backdrop-blur-sm z-30 md:hidden"
                onClick={() => setIsMobileMenuOpen(false)}
              />
            )}
          </AnimatePresence>

          {/* Sidebar */}
          <motion.aside
            initial={false}
            animate={{ x: isMobileMenuOpen ? 0 : typeof window !== 'undefined' && window.innerWidth < 768 ? -288 : 0 }}
            className={`fixed inset-y-0 left-0 z-40 w-72 flex flex-col bg-white/85 backdrop-blur-xl border-r border-indigo-100/70 shadow-[0_0_40px_rgba(79,70,229,0.08)] md:relative md:translate-x-0 transition-transform duration-300 ease-in-out ${
              isMobileMenuOpen ? "translate-x-0" : "-translate-x-full md:translate-x-0"
            }`}
          >
            {/* Logo Section & Notifications */}
            <div className="h-20 px-6 border-b border-gray-100 flex items-center justify-between gap-3 shrink-0">
              <div 
                className="flex items-center gap-3 cursor-pointer hover:bg-gray-50 transition rounded-lg p-1 -ml-1"
                onClick={() => router.push(roleHomePath(user.role))}
              >
                <div className="w-10 h-10 bg-gradient-to-br from-blue-600 to-indigo-600 rounded-xl flex items-center justify-center shadow-md">
                  <ShieldCheck className="text-white w-6 h-6" />
                </div>
                <div>
                  <span className="text-xl font-black bg-gradient-to-r from-gray-900 to-gray-600 bg-clip-text text-transparent">
                    EduPilot
                  </span>
                  <p className="text-[10px] text-gray-400 font-medium -mt-1">{sideLabel("School Management")}</p>
                </div>
              </div>
              
              {/* 🚀 Live Notifications Bell Icon */}
              <NotificationsDropdown />
            </div>

            {/* Language Switcher */}
            <div className="px-4 py-3 border-b border-gray-50 shrink-0">
              <LanguageSwitcher />
            </div>

            {/* Navigation Menu */}
            <nav className="flex-1 overflow-y-auto py-4 px-3 custom-scrollbar">
              {visibleGroups.map((group: any) => {
                const groupKey = group.title || group.key;
                const isActive = isGroupActive(group);
                const isOpen = openGroups[groupKey] ?? isActive;
                return (
                  <div key={groupKey} className="mb-2">
                    <button
                      onClick={() => toggleGroup(groupKey, isOpen)}
                      aria-expanded={isOpen}
                      className="w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-gray-600 hover:bg-gray-50 transition-colors group"
                    >
                      <div className="flex items-center gap-3">
                        <group.icon size={18} className="text-blue-500 group-hover:text-blue-600 transition" />
                        <span className="text-xs font-bold uppercase tracking-wider">{sideLabel(group.title)}</span>
                      </div>
                      {isOpen ? (
                        <ChevronDown size={16} className="text-gray-400 transition" />
                      ) : (
                        <ChevronRight size={16} className="text-gray-400 transition" />
                      )}
                    </button>

                    <AnimatePresence initial={false}>
                      {isOpen && (
                        <motion.div
                          initial={{ height: 0, opacity: 0 }}
                          animate={{ height: "auto", opacity: 1 }}
                          exit={{ height: 0, opacity: 0 }}
                          transition={{ duration: 0.2 }}
                          className="ml-2 mt-1 space-y-1 overflow-hidden border-l-2 border-gray-100 pl-2"
                        >
                          {group.items.map((item: any) => {
                            const isItemActive = (pathname === item.path || pathname.startsWith(item.path + "/")) && !group.items.some((o:any)=>o.path.length>item.path.length && (pathname===o.path||pathname.startsWith(o.path+"/")));
                            return (
                              <button
                                key={item.id}
                                onClick={() => {
                                  router.push(item.path);
                                  setIsMobileMenuOpen(false);
                                }}
                                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-all ${
                                  isItemActive
                                    ? "ep-nav-active border"
                                    : "text-gray-600 hover:bg-indigo-50 hover:text-gray-900 hover:translate-x-0.5"
                                }`}
                              >
                                <item.icon size={18} className={isItemActive ? "text-blue-600" : "text-gray-400"} />
                                <span className={`flex-1 ${sidebarUrdu ? "text-right" : "text-left"}`}>{sideLabel(item.name)}</span>
                              </button>
                            );
                          })}
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                );
              })}
            </nav>

            {/* Logout Section */}
            <div className="p-4 border-t border-gray-100 shrink-0">
              <button
                onClick={handleLogout}
                className="w-full flex items-center gap-3 px-4 py-3 rounded-xl text-red-600 hover:bg-red-50 transition-colors font-bold text-sm group"
              >
                <LogOut size={18} className="group-hover:scale-110 transition" />
                <span>{sideLabel("Secure Logout")}</span>
              </button>
            </div>
          </motion.aside>

          {/* Main Content */}
          <main className="flex-1 overflow-y-auto relative z-10">
            <div key={pathname} className="ep-page p-4 md:p-8 max-w-[1600px] mx-auto pb-24 md:pb-8">
              <OfflineQueueBanner />
              {children}
            </div>
            <MobileBottomNav />
          </main>

          {/* 🚀 Global Search (Ctrl + K) */}
          <GlobalSearch />
          
        </div>
      </RuntimeProvider>
    </ConfigurationProvider>
  );
}
