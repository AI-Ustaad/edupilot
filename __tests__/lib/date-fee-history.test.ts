import { formatFeeHistoryDate } from "@/lib/date";

describe("formatFeeHistoryDate (Student 360 Fee History)", () => {
  it("formats a flat paidAt as en-GB '22 Nov 2026'", () => {
    expect(formatFeeHistoryDate({ paidAt: "2026-11-22T12:00:00.000Z" })).toBe("22 Nov 2026");
  });

  it("falls back to financial.paidAt when flat paidAt is absent", () => {
    expect(
      formatFeeHistoryDate({ financial: { paidAt: "2026-11-22T12:00:00.000Z" } })
    ).toBe("22 Nov 2026");
  });

  it("falls back to createdAt when no paidAt exists", () => {
    expect(formatFeeHistoryDate({ createdAt: "2026-11-05T12:00:00.000Z" })).toBe("05 Nov 2026");
  });

  it("returns 'N/A' when no date fields exist", () => {
    expect(formatFeeHistoryDate({})).toBe("N/A");
  });

  it("returns 'N/A' for an invalid date string", () => {
    expect(formatFeeHistoryDate({ paidAt: "not-a-date" })).toBe("N/A");
  });

  it("formats an Ahmed Shah-shaped paid record as '22 Nov 2026'", () => {
    expect(
      formatFeeHistoryDate({
        paidAt: "2026-11-22T12:00:00.000Z",
        financial: { paidAt: "2026-11-22T12:00:00.000Z" },
        createdAt: "2026-11-01T12:00:00.000Z",
      })
    ).toBe("22 Nov 2026");
  });
});
