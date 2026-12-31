// interfaces/IBehaviorService.ts
import type { BehaviorLog } from "@/types/teacher";

export interface IBehaviorService {
  recordBehavior(data: unknown, tenantId: string, userId: string): Promise<{ success: boolean; duplicate?: boolean; log?: any }>;
  getBehaviorLogs(studentId: string, tenantId: string): Promise<(BehaviorLog & { id: string })[]>;
  deleteBehaviorLog(logId: string, tenantId: string, userId: string): Promise<void>;
}
