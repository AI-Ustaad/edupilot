import * as fs from "fs";
import * as path from "path";
import { safeObject } from "@/lib/api/safeResponse";

const read = (p: string) => fs.readFileSync(path.join(process.cwd(), p), "utf8");

describe("Audit 29 Dec 2026 remaining fixes", () => {
  it("fee-structure: API envelope unwraps to categories (create->list round-trip shape)", () => {
    const axiosRes = { data: { success: true, message: "Success", data: {
      classFees: [{ classGrade: "Class 1", amount: 5000 }],
      categories: [
        { name: "Monthly Tuition Fee", feeType: "Tuition", amount: 5000, frequency: "Monthly" },
        { name: "TEST-AUDIT29 Fee", feeType: "Other", amount: 123, frequency: "Monthly" },
      ],
      discounts: [],
    } }, status: 200, headers: {} };
    const data: any = safeObject(axiosRes);
    expect(data.categories.map((c: any) => c.name)).toContain("TEST-AUDIT29 Fee");
    const page = read("app/(protected)/fees/structure/page.tsx");
    expect(page).toContain("safeObject(res)");
    expect(page).not.toContain("res?.data || res");
  });

  it("subjects: delete button + server in-use guard + explicit empty honoured", () => {
    const page = read("app/(protected)/settings/curriculum/page.tsx");
    expect(page).toContain("Delete subject");
    expect(page).toContain("handleDeleteSubject");
    const route = read("app/api/v1/settings/route.ts");
    expect(route).toContain("Cannot delete subject");
    expect(route).toContain("const currentSubjects = Array.isArray(body.subjects)");
  });

  it("skills: history list + delete visible without preselecting", () => {
    const page = read("app/(protected)/teacher/skills/page.tsx");
    expect(page).toContain("Skills History");
    expect(page).toContain("Select a student above to see and delete");
    expect(page).toContain("Delete skill");
  });

  it("sections: soft-deleted rows excluded from config sectionNames sync", () => {
    const svc = read("services/configuration.service.ts");
    expect(svc).toContain("sections.filter((d: any) => !d.deleted)");
  });

  it("academy + promise-to-pay: list/delete exist and deep-linkable", () => {
    const page = read("app/(protected)/admin/gap-tools/page.tsx");
    expect(page).toContain('name: "academy-batches"');
    expect(page).toContain('name: "promise-to-pay"');
    expect(page).toContain("Delete batch");
    expect(page).toContain("Delete promise");
    expect(page).toContain('get("tab")');
    const route = read("app/api/v1/gap/collections/[name]/route.ts");
    expect(route).toContain("export const DELETE");
    expect(route).toContain("export const GET");
  });

  it("chat: receiver portal-account validated before persist", () => {
    const route = read("app/api/v1/chat/route.ts");
    expect(route).toContain("has no portal account yet");
    expect(route).toContain("findAllByTenant(tenantId)");
  });

  it("ocr: total extraction deadline bounded", () => {
    const route = read("app/api/v1/students/ocr-admission/route.ts");
    expect(route).toContain("ocr_deadline");
    expect(route).toContain("50_000 - (Date.now() - startTime)");
  });
});
