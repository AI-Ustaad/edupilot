import {
  buildConsumerNumber, isValidConsumerNumber, buildRaastQrPayload, verifyEmvPayload,
  reconcilePayments, normalizePkPhone, waMeLink, WA_TEMPLATES, ageingBucket,
  defaulterAgeing, familyBilling, gradeFor, toCsv, biseRegistrationRows, awardListRows,
  complianceStatus, rankTestSeries, perLecturePay, enqueueAction, resolveSync, overdueFollowUps,
} from "@/lib/gap/core";

describe("fee rails", () => {
  it("consumer number has valid check digit", () => {
    const n = buildConsumerNumber("12345", "678");
    expect(n.startsWith("12345")).toBe(true);
    expect(isValidConsumerNumber(n)).toBe(true);
    expect(isValidConsumerNumber(n.slice(0, -1) + "0")).toBe(n.endsWith("0"));
  });
  it("throws without prefix (honest not-configured)", () => {
    expect(() => buildConsumerNumber("", "1")).toThrow();
    expect(() => buildRaastQrPayload({ merchantId: "", merchantName: "S" })).toThrow();
  });
  it("raast payload EMV + CRC verifies, embeds amount/reference", () => {
    const p = buildRaastQrPayload({ merchantId: "PK00RAAST123", merchantName: "GHS Sahiwal", amountPkr: 5000, reference: "FEE-2026-12-1" });
    expect(verifyEmvPayload(p)).toBe(true);
    expect(p).toContain("pk.com.raast");
    expect(p).toContain("5000.00");
    expect(p).toContain("FEE-2026-12-1");
    expect(verifyEmvPayload(p.slice(0, -1) + "0")).toBe(p.endsWith("0"));
  });
  it("reconciliation matches / mismatch / unmatched", () => {
    const r = reconcilePayments(
      [{ reference: "1234500000678", amount: 5000, studentId: "s1" }, { reference: "999", amount: 100, studentId: "s2" }],
      [{ reference: "12345 00000678", amount: 5000 }, { reference: "999", amount: 90 }, { reference: "777", amount: 50 }]
    );
    expect(r.matched).toHaveLength(1);
    expect(r.amountMismatch).toHaveLength(1);
    expect(r.unmatched).toHaveLength(1);
  });
});

describe("whatsapp free links", () => {
  it("normalizes PK numbers", () => {
    expect(normalizePkPhone("0300-1234567")).toBe("923001234567");
    expect(normalizePkPhone("+92 300 1234567")).toBe("923001234567");
    expect(normalizePkPhone("12345")).toBeNull();
  });
  it("wa.me link encodes Urdu template", () => {
    const link = waMeLink("03001234567", WA_TEMPLATES.feeDue("School", "Ahmed", 5000, "December 2026"));
    expect(link).toContain("https://wa.me/923001234567?text=");
    expect(decodeURIComponent(link!)).toContain("Ahmed");
    expect(waMeLink("bad", "x")).toBeNull();
  });
});

describe("defaulters + family", () => {
  const now = new Date("2026-12-12T00:00:00Z");
  it("ageing buckets", () => {
    expect(ageingBucket("2026-12-20", now)).toBe("current");
    expect(ageingBucket("2026-11-20", now)).toBe("d30");
    expect(ageingBucket("2026-10-20", now)).toBe("d60");
    expect(ageingBucket("2026-08-01", now)).toBe("d90plus");
  });
  it("ageing totals skip paid", () => {
    const b = defaulterAgeing([
      { studentId: "1", amount: 5000, amountPaid: 5000, dueDate: "2026-08-01" },
      { studentId: "2", amount: 5000, amountPaid: 0, dueDate: "2026-08-01" },
    ], now);
    expect(b.d90plus).toMatchObject({ count: 1, amount: 5000 });
  });
  it("siblings grouped by guardian phone", () => {
    const fams = familyBilling(
      [{ id: "1", name: "A", guardianPhone: "03001234567" }, { id: "2", name: "B", guardianPhone: "+923001234567" }, { id: "3", name: "C", guardianPhone: "03219999999" }],
      [{ studentId: "1", amount: 5000, amountPaid: 0 }, { studentId: "2", amount: 3000, amountPaid: 1000 }]
    );
    expect(fams[0].children).toHaveLength(2);
    expect(fams[0].totalOutstanding).toBe(7000);
  });
});

describe("bise", () => {
  it("grading schemes", () => {
    expect(gradeFor(85, "old")).toBe("A-1");
    expect(gradeFor(85, "new10")).toBe("A");
    expect(gradeFor(20, "old")).toBe("F");
  });
  it("registration + award list + csv", () => {
    expect(biseRegistrationRows([{ name: "A", fatherName: "F" }])[0].StudentName).toBe("A");
    const award = awardListRows([
      { studentId: "1", studentName: "A", subject: "Math", theoryObtained: 70, practicalObtained: 20, totalMarks: 100 },
      { studentId: "2", studentName: "B", subject: "Math", theoryObtained: 50, totalMarks: 100 },
    ]);
    expect(award[0]).toMatchObject({ Position: 1, StudentName: "A", Percent: 90, Grade: "A-1" });
    expect(toCsv([{ a: 'x,"y"' }])).toContain('"x,""y"""');
  });
});

describe("compliance + academy + offline + admissions", () => {
  it("compliance status", () => {
    const now = new Date("2026-12-12");
    expect(complianceStatus({ dueDate: "2026-12-01" }, now)).toBe("overdue");
    expect(complianceStatus({ dueDate: "2026-12-20" }, now)).toBe("due-soon");
    expect(complianceStatus({ status: "done", dueDate: "2020-01-01" }, now)).toBe("done");
  });
  it("rankings share rank on tie; per-lecture pay sums", () => {
    const r = rankTestSeries([
      { studentId: "1", studentName: "A", obtained: 90, total: 100 },
      { studentId: "2", studentName: "B", obtained: 90, total: 100 },
      { studentId: "3", studentName: "C", obtained: 80, total: 100 },
    ]);
    expect(r.map((x) => x.rank)).toEqual([1, 1, 3]);
    expect(perLecturePay([{ teacherId: "t1", ratePerLecture: 2000, count: 3 }])[0].amount).toBe(6000);
  });
  it("offline queue dedupes and server wins", () => {
    const a = { id: "1", kind: "attendance" as const, payload: { studentId: "s1", date: "2026-12-12", status: "absent" }, queuedAt: "2026-12-12T08:00:00Z" };
    const q = enqueueAction(enqueueAction([], a), { ...a, id: "2", payload: { ...a.payload, status: "present" } });
    expect(q).toHaveLength(1);
    expect(q[0].payload.status).toBe("present");
    const { toApply, conflicts } = resolveSync(q, { "attendance:s1:2026-12-12": { updatedAt: "2026-12-12T09:00:00Z" } });
    expect(conflicts).toHaveLength(1);
    expect(toApply).toHaveLength(0);
  });
  it("overdue follow-ups exclude terminal stages", () => {
    const list = overdueFollowUps([
      { stage: "contacted", followUpDate: "2026-12-01" },
      { stage: "enrolled", followUpDate: "2026-12-01" },
      { stage: "new", followUpDate: "2027-01-01" },
    ], new Date("2026-12-12"));
    expect(list).toHaveLength(1);
  });
});
