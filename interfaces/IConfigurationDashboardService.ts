export interface ConfigurationDashboardMetrics {
  schoolInfo: Record<string, any> | null;
  academicYearCount: number;
  configuredClasses: number;
  configuredSections: number;
  configuredSubjects: number;
  configuredTeachers: number;
  configuredStaff: number;
  configuredStudents: number;
  configuredParents: number;
  configuredRooms: number;
  configuredBuildings: number;
  configuredFacilities: number;
  // N38: distinct departments among staff records — the same number the
  // Departments page lists (staffAnalytics.byDepartment keys). Never a
  // hardcoded figure and never the departments collection count.
  configuredDepartments: number;
  schoolProfileConfigured: boolean;
  configuredFeeStructures: number;
  configuredHouses: number;
  configuredShifts: number;
  configuredGrading: number;
  configuredLibrary: number;
  configuredTransport: number;
  configuredHostel: number;
  libraryStatus: string;
  transportStatus: string;
  hostelStatus: string;
  feeConfiguration: string;
  configurationCompletion: {
    percentage: number;
    total: number;
    completed: number;
    missing: string[];
  };
  warnings: string;
  missingConfigurations: string[];
  totalCount: number;
  completedCount: number;
  outOfScopeModules?: { module: string; reason: string }[];
}

export interface IConfigurationDashboardService {
  getDashboardMetrics(tenantId: string): Promise<ConfigurationDashboardMetrics>;
  refreshDashboardStats(tenantId: string): Promise<void>;
}