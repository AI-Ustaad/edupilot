import * as fs from "fs";
import * as path from "path";
import { detectQuestionLanguage, LANGUAGE_RULE } from "@/lib/ai/language";
import { PrincipalAgent } from "@/lib/ai/strategies/PrincipalAgent";
import { guardianContactQuality } from "@/lib/parents/contact-quality";
import { DEFAULT_BRANDING, withDefaultBranding } from "@/lib/tenant/default-branding";

const root = path.join(__dirname, "..", "..");
const read = (p: string) => fs.readFileSync(path.join(root, p), "utf8");

describe("remaining items — Principal Copilot language mirroring", () => {
  it("detects Urdu script, Roman Urdu and English", () => {
    expect(detectQuestionLanguage("کل کتنے طلبہ ہیں؟")).toBe("urdu-script");
    expect(detectQuestionLanguage("School mein kitne talib ilm hain?")).toBe("roman-urdu");
    expect(detectQuestionLanguage("Fees kitni jama hui hai, batao")).toBe("roman-urdu");
    expect(detectQuestionLanguage("How many students are enrolled?")).toBe("english");
    expect(detectQuestionLanguage("What is the fee status?")).toBe("english");
  });

  it("PrincipalAgent prompt carries the shared language rule", () => {
    const sys = new PrincipalAgent().buildSystemPrompt({
      tenantId: "t1", userId: "u1", userRole: "principal", query: "School mein kitne bachay hain?",
    } as any);
    expect(sys).toContain(LANGUAGE_RULE);
    expect(sys).toContain("Roman Urdu -> Roman Urdu");
  });

  it("every agent strategy carries the language rule", () => {
    for (const f of ["PrincipalAgent", "TeacherAgent", "AdmissionAgent", "FinanceAgent", "HRAgent", "ParentAgent", "StudentAgent"]) {
      expect(read(`lib/ai/strategies/${f}.ts`)).toContain("LANGUAGE_RULE");
    }
  });

  it("chatbot fallback answers in Roman Urdu, not only its label", () => {
    const route = read("app/api/v1/ai/chatbot/route.ts");
    expect(route).toContain("detectQuestionLanguage");
    expect(route).toContain("kul ${enrollment.total} talib ilm dakhil hain");
    expect(route).toContain("Fees ki surat-e-haal");
    expect(route).toContain("staffAnswerRoman");
  });
});

describe("remaining items — guardian contact quality report", () => {
  it("counts reachable guardians and names every bad record without inventing digits", () => {
    const report = guardianContactQuality([
      { id: "1", firstName: "Ahmed", lastName: "Shah", guardianName: "Ayan", guardianEmail: "ayan@gmail.com", guardianPhone: "03001234567" },
      { id: "2", firstName: "Bilal", lastName: "Khan", guardianName: "Aslam", guardianEmail: "", guardianPhone: "0303341057" },
      { id: "3", firstName: "Chen", lastName: "Li", guardianEmail: "x@example.com", guardianPhone: "12345" },
      { id: "4", firstName: "Dua", lastName: "Fatima" },
    ]);
    expect(report.totalStudents).toBe(4);
    expect(report.reachableByEmail).toBe(1);
    expect(report.reachableByMobile).toBe(1);
    expect(report.fullyReachable).toBe(1);
    expect(report.counts).toEqual({
      "missing-email": 2,
      "invalid-email": 1,
      "missing-mobile": 1,
      "legacy-mobile": 1,
      "invalid-mobile": 1,
    });
    const bilal = report.rows.find((r) => r.studentId === "2");
    expect(bilal?.issues).toEqual(["missing-email", "legacy-mobile"]);
    expect(bilal?.guardianPhone).toBe("0303341057"); // reported as-is, never rewritten
    expect(report.rows.map((r) => r.studentId)).toEqual(["2", "3", "4"]);
  });
});

describe("remaining items — default branding", () => {
  it("fills only missing fields; uploaded branding always wins", () => {
    expect(withDefaultBranding({})).toMatchObject(DEFAULT_BRANDING);
    const custom = withDefaultBranding({ logo: "data:image/png;base64,AAA", primaryColor: "#000000" });
    expect(custom.logo).toBe("data:image/png;base64,AAA");
    expect(custom.primaryColor).toBe("#000000");
    expect(custom.favicon).toBe(DEFAULT_BRANDING.favicon);
    expect(custom.coverImage).toBe(DEFAULT_BRANDING.coverImage);
  });

  it("ships the default SVG assets and wires them into layout + whitelabel API", () => {
    for (const f of ["public/branding/logo.svg", "public/branding/favicon.svg", "public/branding/cover.svg"]) {
      expect(read(f)).toContain("<svg");
    }
    expect(read("app/layout.tsx")).toContain("/branding/favicon.svg");
    expect(read("app/api/v1/settings/whitelabel/route.ts")).toContain("withDefaultBranding");
  });
});

describe("remaining items — CI workflows are single valid documents", () => {
  it("no duplicate top-level name/jobs documents remain", () => {
    for (const f of [".github/workflows/ci.yml", ".github/workflows/firestore-backup.yml"]) {
      const text = read(f);
      expect(text.match(/^name:/gm)).toHaveLength(1);
      expect(text.match(/^jobs:/gm)).toHaveLength(1);
      expect(text).toContain("permissions:\n  contents: read");
    }
  });
});

describe("remaining items — merchant checklist UI, no secret entry", () => {
  it("payments page shows the owner checklist with env names and callback URLs", () => {
    const page = read("app/(protected)/admin/payments/page.tsx");
    expect(page).toContain("Merchant setup checklist");
    expect(page).toContain("JAZZCASH_INTEGRITY_SALT");
    expect(page).toContain("/api/v1/payments/callback/jazzcash");
    expect(page).toContain("/api/v1/payments/callback/easypaisa");
    expect(page).toContain("Never paste these values into chat");
  });
});
