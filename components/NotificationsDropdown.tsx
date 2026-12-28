"use client";
import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { Bell } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/context/AuthContext";
import { motion, AnimatePresence } from "framer-motion";

export default function NotificationsDropdown() {
  const { user } = useAuth();
  const tenantId = user?.tenantId || "unknown";
  const [isOpen, setIsOpen] = useState(false);
  const pathname = usePathname();
  const rootRef = useRef<HTMLDivElement>(null);

  // 12 Dec 2026 audit: the panel stayed open across sidebar/top-nav
  // navigation (the layout persists), overlaying the top bar until the
  // bell was clicked again. Close on every route change, on outside
  // click, and on Escape.
  useEffect(() => {
    setIsOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!isOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setIsOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [isOpen]);

  // Fetch from React Query Cache (جو Real-time Hook بھر رہا ہے)
  const { data: notifications = [] } = useQuery({
    queryKey: ["notifications", tenantId],
    queryFn: () => [], // Fetch function empty ہے کیونکہ ڈیٹا Real-time میں Cache میں آ رہا ہے
    enabled: false,
    initialData: [],
  });

  // Batch 3 item 2: the bell sits at the right edge of the 288px sidebar,
  // so the old `absolute right-0 w-80` (320px) panel extended ~56px past
  // the left viewport edge — heading clipped — and its z-50 tied with the
  // LanguageSwitcher below it (relative z-50, later in DOM), which painted
  // over the panel. Anchor the panel to the bell's left edge so it opens
  // over the main content, pin it inside the viewport on small screens,
  // and raise it above the language switcher.
  return (
    <div className="relative" ref={rootRef}>
      <button
        onClick={() => setIsOpen(!isOpen)}
        aria-label="Notifications"
        aria-haspopup="true"
        aria-expanded={isOpen}
        className="relative p-2 rounded-full hover:bg-gray-100 transition"
      >
        <Bell size={20} className="text-gray-600" />
        {notifications.length > 0 && (
          <span className="absolute top-1 right-1 w-2 h-2 bg-red-500 rounded-full animate-pulse"></span>
        )}
      </button>

      <AnimatePresence>
        {isOpen && (
          <motion.div
            initial={{ opacity: 0, y: 10, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 10, scale: 0.95 }}
            className="fixed inset-x-4 top-24 z-[60] bg-white rounded-2xl shadow-xl border border-gray-100 overflow-hidden sm:absolute sm:inset-x-auto sm:left-0 sm:top-full sm:mt-2 sm:w-80 sm:max-w-[calc(100vw-2rem)]"
          >
            <div className="p-4 border-b border-gray-100 bg-gray-50">
              <h3 className="font-bold text-gray-900">Notifications</h3>
            </div>
            <div className="max-h-[min(24rem,calc(100dvh-12rem))] overflow-y-auto">
              {notifications.length === 0 ? (
                <div className="p-8 text-center text-gray-400 text-sm font-medium">No new notifications</div>
              ) : (
                notifications.slice(0, 10).map((notif: any) => (
                  <div key={notif.id} className="p-4 border-b border-gray-50 hover:bg-gray-50 transition">
                    <p className="text-sm text-gray-800 font-medium">{notif.message}</p>
                    <p className="text-xs text-gray-400 mt-1">
                      {notif.createdAt?.toDate ? new Date(notif.createdAt.toDate()).toLocaleString() : ""}
                    </p>
                  </div>
                ))
              )}
            </div>
            <div className="p-3 border-t border-gray-100 bg-gray-50 text-[11px] text-gray-400 font-medium">
              System notifications appear here automatically (fees, leave, admissions). There is no manual create — use Alerts to message parents.
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
