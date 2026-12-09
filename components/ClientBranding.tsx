"use client";
import { useEffect, useState } from "react";
import { useAuth } from "@/context/AuthContext";

export function ClientBranding({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const [style, setStyle] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!user?.tenantId) return;
    fetch("/api/v1/settings/whitelabel")
      .then(res => res.json())
      .then(data => {
        if (data.success && data.data) {
          const branding = data.data;
          document.documentElement.style.setProperty("--brand-primary", branding.primaryColor || "#3b82f6");
          // Dashboard tokens (--dash-secondary) follow the whitelabel
          // secondary colour too, so a school re-theme re-themes the
          // dashboard (see app/globals.css dashboard tokens).
          document.documentElement.style.setProperty("--brand-secondary", branding.secondaryColor || "#10b981");
          if (branding.logo) {
            document.documentElement.style.setProperty("--brand-logo", `url(${branding.logo})`);
          }
        }
      });
  }, [user]);

  return <>{children}</>;
}
