// app/(protected)/admin/school-setup/page.tsx
"use client";

import { useState, useMemo, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { Loader2 } from "lucide-react";
import RequirePermission from "@/components/RequirePermission";
import AccessDenied from "@/components/AccessDenied";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { useSchoolConfiguration, useSaveSchoolConfiguration } from "@/hooks/useSchoolConfiguration";
import { useGeneralSettings } from "@/hooks/useGeneralSettings";
import { countryDisplayName } from "@/lib/utils/country";
import { useConfigurationDashboard } from "@/hooks/useConfigurationDashboard";
import { useClasses } from "@/hooks/useClasses";
import type { SchoolConfigurationViewModel } from "@/types/viewmodels/school-configuration.viewmodel";
import { formatClassLabel, normalizeSectionName } from "@/lib/utils/formatClassLabel";
import {
  deriveConfigurationState,
  formatPublishedDateLabel,
} from "@/lib/mappers/configuration.viewmodel.mapper";
import { PageHeader } from "./components/PageHeader";
import { SchoolProfileCard } from "./components/SchoolProfileCard";
import { AcademicStructureCard } from "./components/AcademicStructureCard";
import { ConfigurationStatusCard } from "./components/ConfigurationStatusCard";
import { ConfigurationHistoryCard } from "./components/ConfigurationHistoryCard";
import { SmartConfigurationWizard } from "./components/SmartConfigurationWizard";

function SchoolConfigurationContent() {
  const searchParams = useSearchParams();
  const { data, isLoading } = useSchoolConfiguration();
  const { data: dashboardData, isLoading: isDashboardLoading } = useConfigurationDashboard();
  const { data: generalSettings } = useGeneralSettings();
  const { data: classesData = [], isLoading: isClassesLoading } = useClasses();
  const saveMutation = useSaveSchoolConfiguration();
  
  const [editing, setEditing] = useState(searchParams.get("edit") === "true");
  
  const config = data?.configuration;
  // Batch 3 item 7: real history only. This used to fabricate five
  // version entries (invented reasons, author and dates) whenever
  // the API returned no history; ConfigurationHistoryCard already renders
  // an honest empty state for [].
  const history: any[] = data?.history || [];

  // Reconcile with canonical classes from /classes and dashboardData
  const resolvedConfig = useMemo(() => {
    const schoolInfo = dashboardData?.schoolInfo || {};
    const base = config || ({} as SchoolConfigurationViewModel);
    
    // T6: show the tenant's own configured identity, or neutral
    // placeholders when nothing is configured — never a real school's
    // name, type or board as a fallback.
    const name = (base.schoolName && base.schoolName !== "N/A" && base.schoolName !== "Unknown School")
      ? base.schoolName
      : (schoolInfo.name && schoolInfo.name !== "N/A" && schoolInfo.name !== "Unknown School" ? schoolInfo.name : "Your School");

    const type = (base.schoolType && base.schoolType !== "N/A")
      ? base.schoolType
      : (schoolInfo.type && schoolInfo.type !== "N/A" ? schoolInfo.type : "");

    const board = (base.boardName && base.boardName !== "N/A")
      ? base.boardName
      : (schoolInfo.boardName && schoolInfo.boardName !== "N/A" ? schoolInfo.boardName : "");

    // Canonical classes and sections (single source of truth with /classes)
    // T8: any real section list wins, however many sections the tenant has.
    let classes = base.classes && base.classes.length >= 10 ? base.classes : [];
    let sectionNames = base.sectionNames && base.sectionNames.length > 0 ? base.sectionNames : [];

    if (classesData && classesData.length > 0) {
      const uniqueCls = new Map<string, any>();
      const uniqueSec = new Set<string>();

      for (const item of classesData) {
        const grade = formatClassLabel(item.classGrade || item.name);
        const sec = normalizeSectionName(item.sectionName || item.section);
        if (grade && !uniqueCls.has(grade)) {
          const numMatch = grade.match(/\d+/);
          const num = numMatch ? parseInt(numMatch[0], 10) : 1;
          uniqueCls.set(grade, {
            id: `cls_${num}`,
            name: grade,
            level: num <= 5 ? "Primary" : (num <= 8 ? "Middle" : "Secondary"),
          });
        }
        if (sec) uniqueSec.add(sec);
      }

      if (uniqueCls.size >= 10) {
        classes = Array.from(uniqueCls.values()).sort((a, b) => {
          const numA = parseInt(a.name.replace(/\D/g, ""), 10) || 0;
          const numB = parseInt(b.name.replace(/\D/g, ""), 10) || 0;
          return numA - numB;
        });
      }
      // T8: any real sections win, however many the tenant has.
      if (uniqueSec.size > 0) {
        sectionNames = Array.from(uniqueSec).sort();
      }
    }

    if (!classes || classes.length < 10) {
      classes = Array.from({ length: 10 }, (_, i) => ({
        id: `cls_${i + 1}`,
        name: `Class ${i + 1}`,
        level: i < 5 ? "Primary" : (i < 8 ? "Middle" : "Secondary"),
      }));
    }

    // T8: neutral default only when the tenant has no section data at all.
    if (!sectionNames || sectionNames.length === 0) {
      sectionNames = ["A"];
    }

    const latestHistory = history[0];
    const activeVersionLabel = latestHistory?.versionLabel || base.versionLabel || "Not recorded";
    // Batch 5: the API serves the raw stored configuration (no
    // stateLabel/completionLabel fields) when health is CONFIGURED,
    // so derive the status card from stored evidence: stored state,
    // else stored publishedAt (view-model, version, or metadata),
    // else a latest history publish event. No evidence at all shows
    // honest "Not recorded" — never "N/A", never invented Published.
    const rawBase = base as SchoolConfigurationViewModel & {
      version?: { publishedAt?: string };
      metadata?: { publishedAt?: string };
    };
    const storedPublishedAt =
      rawBase.publishedAt || rawBase.version?.publishedAt || rawBase.metadata?.publishedAt;
    const derivedState = deriveConfigurationState({
      state: base.state,
      publishedAt: storedPublishedAt,
      latestHistoryReason: latestHistory?.reason,
    });
    // "Published At" shows the date alone: latest history date first,
    // then the stored publishedAt; missing/invalid → "Not recorded".
    const activeCompletionLabel = latestHistory?.formattedDate
      ? latestHistory.formattedDate
      : formatPublishedDateLabel(storedPublishedAt);

    return {
      ...base,
      schoolName: name,
      schoolType: type,
      boardName: board,
      // B24: show the editable Country + Established Year from General Settings.
      country: countryDisplayName(
        dashboardData?.schoolInfo?.country || generalSettings?.country
      ),
      establishedYear: generalSettings?.establishedYear,
      classes,
      sectionNames,
      // 10 Dec 2026 re-audit #42 — ONE source of truth for the section
      // count: the live section documents from /classes (useClasses), the
      // same list the /classes page renders as cards (31: 30 real + TEST
      // CLASS) and the Config Dashboard counts via findAllActive (31).
      // The old AcademicStructureCard multiplied distinct classes ×
      // distinct section letters (11 × 3 = 33) — template maths, not a
      // count: not every class has every section letter. Never derive the
      // count from the template again.
      sectionCount: classesData.length,
      subjectCount: base.subjectCount || dashboardData?.configuredSubjects || 8,
      // Batch 4 item 2 + batch 5: state from stored evidence only
      // (stored state / publishedAt / publish history), never
      // hardcoded "Published" and never "N/A" beside real history.
      state: derivedState?.state ?? base.state,
      stateLabel: derivedState?.stateLabel ?? base.stateLabel ?? "Not recorded",
      versionLabel: activeVersionLabel,
      completionLabel: activeCompletionLabel,
    };
  }, [config, dashboardData, classesData, history, generalSettings]);

  const isConfigured = Boolean(resolvedConfig?.state === "Published" || dashboardData?.schoolInfo?.name);

  // Eliminate first-load state flash: show loading skeleton until configuration resolves
  if (isLoading || isClassesLoading || !data?.configuration) {
    return (
      <div className="flex h-72 items-center justify-center">
        <Loader2 className="animate-spin text-blue-600" />
      </div>
    );
  }

  const handleWizardComplete = (payload: any) => {
    saveMutation.mutate(payload, {
      onSuccess: () => setEditing(false)
    });
  };

  return (
    <RequirePermission permissions={[PERMISSIONS.settings.manage]}>
      <div className="max-w-5xl mx-auto space-y-6 p-4 md:p-6">
        <PageHeader isConfigured={isConfigured} onEdit={() => setEditing(true)} />

        {isConfigured && !editing ? (
          <>
            <div className="grid md:grid-cols-3 gap-4">
              {resolvedConfig && <SchoolProfileCard config={resolvedConfig} />}
              {resolvedConfig && <AcademicStructureCard config={resolvedConfig} />}
              {resolvedConfig && <ConfigurationStatusCard config={resolvedConfig} />}
            </div>
            <ConfigurationHistoryCard history={history} />
          </>
        ) : (
          <div className="space-y-6">
            {isConfigured && (
              <div className="flex justify-between items-center bg-blue-50 border border-blue-200 p-4 rounded-2xl">
                <div>
                  <h3 className="font-bold text-blue-900 text-sm">Editing Existing Configuration</h3>
                  <p className="text-xs text-blue-700">Updating settings will automatically synchronize classes, sections, and fee structures.</p>
                </div>
                <button
                  type="button"
                  onClick={() => setEditing(false)}
                  className="px-4 py-2 bg-white text-gray-700 rounded-xl text-xs font-bold border border-gray-200 hover:bg-gray-50 transition"
                >
                  Cancel / Return to Overview
                </button>
              </div>
            )}
            
            <SmartConfigurationWizard
              initialConfig={resolvedConfig}
              onGenerated={handleWizardComplete}
            />
            
            {saveMutation.isPending && (
              <div className="flex justify-center items-center text-blue-600 font-bold text-lg">
                <Loader2 className="animate-spin mr-2" /> Saving & Synchronizing Configuration...
              </div>
            )}
          </div>
        )}
      </div>
    </RequirePermission>
  );
}

export default function SchoolConfigurationPage() {
  // Item D: permission is evaluated BEFORE the content (and its loading
  // spinner) mounts. The inner RequirePermission sat behind a
  // `isLoading || !data?.configuration` spinner that never resolved for
  // a parent, so /admin/school-setup hung instead of denying them.
  return (
    <RequirePermission
      permissions={[PERMISSIONS.settings.manage]}
      fallback={<AccessDenied />}
    >
      <Suspense fallback={<div className="flex h-72 items-center justify-center"><Loader2 className="animate-spin text-blue-600" /></div>}>
        <SchoolConfigurationContent />
      </Suspense>
    </RequirePermission>
  );
}
