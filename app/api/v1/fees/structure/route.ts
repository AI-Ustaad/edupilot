export const dynamic = "force-dynamic";
import { withErrorHandler } from "@/route-helpers";
import { withAuthAndPermission } from "@/route-helpers/withAuthAndPermission";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { FeeStructureRepository } from "@/repositories/fee-structure.repository";
import { createSuccessResponse, createApiResponse, createErrorResponse } from "@/lib/api/response";
import { validateFeeStructureAmounts } from "@/lib/validation/fee-structure";
import { invalidateCache } from "@/lib/cache";

const feeStructureRepo = new FeeStructureRepository();

const DEFAULT_CLASS_FEES = [
  { classGrade: "Class 1", amount: 5000 },
  { classGrade: "Class 2", amount: 5000 },
  { classGrade: "Class 3", amount: 5000 },
  { classGrade: "Class 4", amount: 5000 },
  { classGrade: "Class 5", amount: 5000 },
  { classGrade: "Class 6", amount: 5000 },
  { classGrade: "Class 7", amount: 5000 },
  { classGrade: "Class 8", amount: 5000 },
  { classGrade: "Class 9", amount: 5000 },
  { classGrade: "Class 10", amount: 5000 },
];

const DEFAULT_CATEGORIES = [
  { name: "Monthly Tuition Fee", feeType: "Tuition", amount: 5000, frequency: "Monthly" },
  { name: "Admission Fee", feeType: "Admission", amount: 10000, frequency: "One-Time" },
  { name: "Examination Fee", feeType: "Other", amount: 1500, frequency: "Termly" },
  { name: "Transport Fee", feeType: "Transport", amount: 3000, frequency: "Monthly" },
];

const DEFAULT_DISCOUNTS = [
  { name: "Sibling Discount", percentage: 20, type: "percentage" },
  { name: "Need-Based Scholarship", percentage: 50, type: "percentage" },
  { name: "Staff Ward Discount", percentage: 100, type: "percentage" },
];

export const GET = withErrorHandler(
  withAuthAndPermission(
    PERMISSIONS.fees.view,
    async (req: Request, context: any) => {
      const tenantId = context.user.tenantId;
      const existing = await feeStructureRepo.getFeeStructures(tenantId);

      if (existing.length === 0) {
        return createSuccessResponse({
          classFees: DEFAULT_CLASS_FEES,
          categories: DEFAULT_CATEGORIES,
          discounts: DEFAULT_DISCOUNTS,
          isDefault: true,
        });
      }

      // Map existing records
      const classFees = DEFAULT_CLASS_FEES.map((d) => {
        const found = existing.find((item: any) => item.classGrade === d.classGrade || item.classId === d.classGrade);
        return { classGrade: d.classGrade, amount: found ? Number(found.amount) : d.amount };
      });

      // Audit 27 Dec 2026: once a tenant has saved a structure, an empty
      // category list means the admin deleted them all — never resurrect
      // the defaults.
      const categories = existing.filter((item: any) => !item.classGrade && item.feeType);

      const discountsItem = existing.find((item: any) => item.name === "discounts_config");
      const discounts = discountsItem?.discounts || DEFAULT_DISCOUNTS;

      return createSuccessResponse({
        classFees,
        categories,
        discounts,
        isDefault: false,
      });
    }
  )
);

export const POST = withErrorHandler(
  withAuthAndPermission(
    PERMISSIONS.fees.create,
    async (req: Request, context: any) => {
      const tenantId = context.user.tenantId;
      const userId = context.user.uid;
      const body = await req.json();

      const { classFees = [], categories = [], discounts = [], deletedCategories = [] } = body;

      // Fee-structure validation hole (live-verified 29 Nov 2026): the
      // old code wrote any number a caller sent — a -1 class fee was
      // stored, and a 0 class fee was silently coerced to 5000 by the
      // `|| 5000` fallback below. Reject non-positive amounts with a
      // clear 400 before any write; never coerce, never save.
      const validationError = validateFeeStructureAmounts({
        classFees,
        categories,
      });
      if (validationError) {
        return createErrorResponse(400, validationError);
      }

      // T11: the batch write lives in FeeStructureRepository. The document
      // shapes and ids below are unchanged from the adminDb version.
      const entries: Array<{ id: string; data: any }> = [];

      // Upsert class monthly fees
      for (const cf of classFees) {
        const docId = `fee_struct_${tenantId}_${cf.classGrade.replace(/\s+/g, "_").toLowerCase()}`;
        entries.push({
          id: docId,
          data: {
            id: docId,
            name: `${cf.classGrade} Tuition Fee`,
            feeType: "Tuition",
            classGrade: cf.classGrade,
            classId: cf.classGrade,
            amount: Number(cf.amount),
            frequency: "Monthly",
            tenantId,
            deleted: false,
            updatedBy: userId,
            updatedAt: new Date().toISOString(),
          },
        });
      }

      // Upsert fee categories
      for (const cat of categories) {
        const docId = `fee_cat_${tenantId}_${cat.name.replace(/\s+/g, "_").toLowerCase()}`;
        entries.push({
          id: docId,
          data: {
            id: docId,
            name: cat.name,
            feeType: cat.feeType || "Other",
            amount: Number(cat.amount),
            frequency: cat.frequency || "Monthly",
            tenantId,
            deleted: false,
            updatedBy: userId,
            updatedAt: new Date().toISOString(),
          },
        });
      }

      // Tombstone deleted categories so they stay deleted after reload.
      for (const name of deletedCategories) {
        const docId = `fee_cat_${tenantId}_${String(name).replace(/\s+/g, "_").toLowerCase()}`;
        entries.push({
          id: docId,
          data: {
            id: docId,
            name: String(name),
            feeType: "Other",
            amount: 0,
            frequency: "Monthly",
            tenantId,
            deleted: true,
            updatedBy: userId,
            updatedAt: new Date().toISOString(),
          },
        });
      }

      // Save discounts configuration
      const discDocId = `fee_disc_${tenantId}`;
      entries.push({
        id: discDocId,
        data: {
          id: discDocId,
          name: "discounts_config",
          discounts,
          tenantId,
          deleted: false,
          updatedBy: userId,
          updatedAt: new Date().toISOString(),
        },
      });

      await feeStructureRepo.upsertFeeStructures(entries);
      await invalidateCache(`fees:structure:${tenantId}`);

      return createApiResponse(200, { classFees, categories, discounts }, "Fee structure updated successfully");
    }
  )
);
