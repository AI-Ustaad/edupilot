// app/api/v1/users/register-school/route.ts
import { NextRequest } from "next/server";
import { getSessionUser } from "@/lib/auth/auth-server";
import { adminAuth } from "@/lib/firebase-admin";
import { logger } from "@/lib/logger/logger";
import { createSuccessResponse, createErrorResponse } from "@/lib/api/response";
import { eventBus } from "@/lib/events";
import { EVENTS } from "@/lib/events/event-types";
import { TenantService } from "@/services/tenant.service";
import { AuthService } from "@/services/auth.service";
import { UserRepository } from "@/repositories/user.repository";
import { standardRateLimit } from "@/lib/ratelimit";
import { withOriginCheck, withRateLimit } from "@/route-helpers";

export const runtime = "nodejs";

async function registerSchoolHandler(req: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return createErrorResponse(401, "Unauthorized");
    }

    const body = await req.json().catch(() => ({}));
    const { schoolName, type, curriculum, classes, subjects, phone } = body;

    if (!schoolName || typeof schoolName !== "string" || schoolName.trim().length === 0) {
      return createErrorResponse(400, "School name is required");
    }

    const normalizedSchoolName = schoolName.trim();

    const defaultClasses = [
      { name: "Class 1", order: 1 },
      { name: "Class 2", order: 2 },
      { name: "Class 3", order: 3 },
      { name: "Class 4", order: 4 },
      { name: "Class 5", order: 5 },
      { name: "Class 6", order: 6 },
      { name: "Class 7", order: 7 },
      { name: "Class 8", order: 8 },
      { name: "Class 9", order: 9 },
      { name: "Class 10", order: 10 },
    ];

    const defaultSubjects = [
      "English",
      "Mathematics",
      "Science",
      "Urdu",
      "Islamiyat",
      "Social Studies",
      "Computer Science",
    ];

    const setupClasses = Array.isArray(classes) && classes.length > 0 ? classes : defaultClasses;
    const setupSubjects = Array.isArray(subjects) && subjects.length > 0 ? subjects : defaultSubjects;

    const tenantService = new TenantService();
    const { tenantId } = await tenantService.setupSchool({
      schoolName: normalizedSchoolName,
      type: type || "Private",
      curriculum: curriculum || "General / SNC",
      classes: setupClasses,
      subjects: setupSubjects,
      userId: user.uid,
    });

    const ayId = await tenantService.initializeAcademicYear(tenantId, user.uid);

    // F1-residual: the login-time profile for a first-time principal is
    // "guest" (least-privilege provisioning — login never mints "admin").
    // School setup is what grants admin, so promote the users doc here,
    // BEFORE the claims below: the users doc, not the token claims, is
    // the role authority on later logins, and without this the founder
    // would stay "guest" and bounce back to /onboarding on next login.
    await new AuthService().ensureSchoolAdminProfile(user.uid, user.email, tenantId);

    // Set custom user claims so client token refreshes carry tenantId and role: "admin"
    await adminAuth.setCustomUserClaims(user.uid, {
      tenantId,
      schoolId: tenantId,
      role: "admin",
    });

    // Save phone to user doc if provided (T11: via UserRepository).
    if (phone) {
      await new UserRepository().updatePhone(user.uid, phone);
    }

    eventBus.publish(
      EVENTS.SCHOOL_SETUP_COMPLETED,
      {
        tenantId,
        schoolName: normalizedSchoolName,
        classesCount: setupClasses.length,
        subjectsCount: setupSubjects.length,
        academicYearId: ayId,
        createdBy: user.uid,
      },
      tenantId
    );

    return createSuccessResponse(
      { tenantId, schoolName: normalizedSchoolName },
      { message: "School setup completed successfully" }
    );
  } catch (error: any) {
    logger.error("Register School API Error:", { metadata: { error: error.message } });
    return createErrorResponse(500, error?.message || "Internal server error during setup");
  }
}

// T9: CSRF origin check, then per-IP limit (30/min) on school creation.
export const POST = withOriginCheck(withRateLimit(standardRateLimit)(registerSchoolHandler));
