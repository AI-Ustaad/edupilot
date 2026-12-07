export const dynamic = 'force-dynamic';
import { withAuth, withTenant, withErrorHandler } from "@/route-helpers";
import { createSuccessResponse } from "@/lib/api/response";
import { ParentsService } from "@/services/parents.service";
import { AttendanceService } from "@/services/attendance.service";
import { FeesService } from "@/services/fees.service";
import { QuizService } from "@/services/quiz.service";
import { formatClassLabel, cleanSectionName } from "@/lib/utils/formatClassLabel";
import type { TenantContext } from "@/types/api";
import { withPermission } from '@/lib/auth/rbac';
import { PERMISSIONS } from '@/lib/auth/permissions';

export const GET = withErrorHandler(
  withAuth(
    withTenant(
      withPermission(PERMISSIONS.parents.view)(async (req: Request, { tenantId, user }: TenantContext) => {
        const parentService = new ParentsService();
        const attendanceService = new AttendanceService();
        const feesService = new FeesService();
        
        const children = await parentService.getChildren(user.uid, tenantId);
        const childIds = children.map(c => c.id);

        if (childIds.length === 0) {
          return createSuccessResponse([]);
        }

        const allAttendance = await attendanceService.findByStudentIds(tenantId, childIds, 5);

        const attendanceByStudent: Record<string, string> = {};
        for (const rec of allAttendance) {
          const sid = (rec as any).studentId;
          if (!attendanceByStudent[sid]) {
            attendanceByStudent[sid] = (rec as any).status;
          }
        }

        const feesPromises = childIds.map(id =>
          feesService.listFees(tenantId, id, 1, 1).catch(() => ({ data: [] }))
        );
        const feesResults = await Promise.all(feesPromises);

        // Next assessment: the nearest upcoming quiz (dated) for the child's
        // class+section. Quizzes are the only dated assessment source —
        // Exam Center shows fixed terms only. No upcoming quiz => no tile.
        const todayPk = new Intl.DateTimeFormat("en-CA", {
          timeZone: "Asia/Karachi",
          year: "numeric",
          month: "2-digit",
          day: "2-digit",
        }).format(new Date());
        const quizService = new QuizService();
        const allQuizzes = await quizService.listQuizzes(tenantId).catch(() => [] as any[]);

        const dashboardData = children.map((child, index) => {
          const upcoming = (allQuizzes as any[])
            .filter((q) => {
              if (!q.dueDate || String(q.dueDate) < todayPk) return false;
              return (
                formatClassLabel(q.classGrade) === formatClassLabel((child as any).classGrade) &&
                cleanSectionName(q.section) === cleanSectionName((child as any).section)
              );
            })
            .sort((a, b) => String(a.dueDate).localeCompare(String(b.dueDate)));
          const next = upcoming[0];
          return {
            student: child,
            todayAttendance: attendanceByStudent[child.id] || 'N/A',
            recentFee: feesResults[index]?.data?.[0] || null,
            nextExam: next
              ? { title: next.title, subject: next.subject, dueDate: next.dueDate }
              : null,
          };
        });

        return createSuccessResponse(dashboardData);
      })
    )
  )
);
