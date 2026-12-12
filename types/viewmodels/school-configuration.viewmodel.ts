// types/viewmodels/school-configuration.viewmodel.ts
import { BaseViewModel } from "./base.viewmodel";
import { ConfigurationState } from "@/types/configuration/core";

export interface SchoolConfigurationViewModel extends BaseViewModel {
  tenantId?: string;
  status?: string;
  metadata?: any;
  state: ConfigurationState;
  stateLabel: string; // e.g., "Published", "Draft"
  
  // School Profile
  schoolName: string;
  schoolType: string;
  boardName: string;
  country?: string;
  establishedYear?: number | string;
  
  // Academic Structure
  levels: string[];
  classes: { id: string; name: string }[]; // For UI dropdowns
  classCount: number;
  classSummary: string; // e.g., "24 Classes"
  subjects?: string[];
  subjectCount: number;
  sectionCount: number;
  sectionNames: string[]; // For UI dropdowns
  
  // 🚀 NEW: Intelligence Engine Outputs
  requiredLabs: string[];
  requiredTeachers: Record<string, number>;
  
  // Version Info
  versionNumber: number;
  versionLabel: string; // e.g., "Version 4"
  publishedAt?: string;
  completionLabel: string; // published date alone, e.g. "August 24, 2026", or "Not recorded"
  
  // Features
  enabledFeatures: string[];
}
