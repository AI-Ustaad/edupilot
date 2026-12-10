// T1-followup: Student 360 must never fabricate fee records.
// A student with no fee records has NO fees — no synthetic
// `fee_<id>_nov_2026` Pending record, no invented month, no invented name.
// Real fee records keep their own month; a record with no month gets "".
import { StudentService } from "@/services/StudentService";

function makeService(feeRecords: any[]) {
  const studentRepository = {
    findById: jest.fn().mockResolvedValue({
      id: "student-1",
      tenantId: "tenant-a",
      fullName: "Ada Lovelace",
      classGrade: "10",
      section: "A",
      metadata: {},
    }),
    timeline: jest.fn().mockResolvedValue([]),
  } as any;
  const sources = {
    attendance: { findByStudentId: jest.fn().mockResolvedValue([]) },
    fees: { findByStudent: jest.fn().mockResolvedValue(feeRecords) },
    marks: { findByStudent: jest.fn().mockResolvedValue([]) },
    behavior: { findByStudent: jest.fn().mockResolvedValue([]) },
  };
  return new StudentService(studentRepository, sources as any);
}

describe("StudentService.student360 — no fabricated fees [T1-followup]", () => {
  test("a student with no fee records gets an empty fee list and zero totals", async () => {
    const service = makeService([]);
    const aggregate = await service.student360("tenant-a", "student-1");

    expect(aggregate).not.toBeNull();
    expect(aggregate?.fees.records).toEqual([]);
    expect(aggregate?.fees).toEqual(
      expect.objectContaining({ totalDue: 0, totalPaid: 0, outstanding: 0 })
    );
  });

  test("no synthetic fee record, invented month or invented name appears anywhere in the aggregate", async () => {
    const service = makeService([]);
    const aggregate = await service.student360("tenant-a", "student-1");

    const dump = JSON.stringify(aggregate);
    expect(dump).not.toContain("nov_2026");
    expect(dump).not.toContain("November 2026");
    expect(dump).not.toContain("Imran Haider");
  });

  test("a real fee record without a month keeps an empty month instead of an invented one", async () => {
    const service = makeService([
      { id: "fee-1", amount: 5000, amountPaid: 0, status: "pending" },
    ]);
    const aggregate = await service.student360("tenant-a", "student-1");

    expect(aggregate?.fees.records).toHaveLength(1);
    expect(aggregate?.fees.records[0].id).toBe("fee-1");
    expect(aggregate?.fees.records[0].feeMonth).toBe("");
    expect(aggregate?.fees).toEqual(
      expect.objectContaining({ totalDue: 5000, totalPaid: 0, outstanding: 5000 })
    );
  });

  test("a real fee record keeps its own month", async () => {
    const service = makeService([
      { id: "fee-2", amount: 5000, amountPaid: 5000, status: "paid", feeMonth: "December 2026" },
    ]);
    const aggregate = await service.student360("tenant-a", "student-1");

    expect(aggregate?.fees.records[0].feeMonth).toBe("December 2026");
    expect(aggregate?.fees).toEqual(
      expect.objectContaining({ totalDue: 5000, totalPaid: 5000, outstanding: 0 })
    );
  });
});
