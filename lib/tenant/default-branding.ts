// lib/tenant/default-branding.ts — neutral default branding shipped
// with the app so a school that has not uploaded its own logo /
// favicon / cover still shows a finished identity instead of blanks.
// These are EduPilot defaults, NOT the school's real crest: the admin
// replaces them in Admin → White Label (upload) and the stored values
// always win over these defaults.
export const DEFAULT_BRANDING = {
  logo: "/branding/logo.svg",
  favicon: "/branding/favicon.svg",
  coverImage: "/branding/cover.svg",
  primaryColor: "#3b82f6",
  secondaryColor: "#10b981",
} as const;

/** Fill only the missing branding fields with the shipped defaults. */
export function withDefaultBranding<T extends Record<string, any>>(
  branding: T
): T & typeof DEFAULT_BRANDING {
  return {
    ...branding,
    logo: branding.logo || DEFAULT_BRANDING.logo,
    favicon: branding.favicon || DEFAULT_BRANDING.favicon,
    coverImage: branding.coverImage || DEFAULT_BRANDING.coverImage,
    primaryColor: branding.primaryColor || DEFAULT_BRANDING.primaryColor,
    secondaryColor: branding.secondaryColor || DEFAULT_BRANDING.secondaryColor,
  };
}
