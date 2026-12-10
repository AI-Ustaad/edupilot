import { formatFeeHistoryDate } from "@/lib/date";

// en-GB short month names, in calendar order.
const MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/**
 * Expected "22 Nov 2026" rendering of an instant in the RUNNER's local
 * timezone — the same zone formatFeeHistoryDate renders in, since it
 * passes no `timeZone` to toLocaleDateString. Built from the Date's local
 * components instead of hardcoding a UTC calendar date, so the expectation
 * holds under any TZ. It still pins the format exactly: 2-digit day,
 * short month, year.
 */
function expectedLocalDate(value: string): string {
  const d = new Date(value);
  return `${String(d.getDate()).padStart(2, "0")} ${MONTHS_SHORT[d.getMonth()]} ${d.getFullYear()}`;
}

describe("formatFeeHistoryDate (Student 360 Fee History)", () => {
  it("formats a flat paidAt as en-GB '22 Nov 2026'", () => {
    expect(formatFeeHistoryDate({ paidAt: "2026-11-22T12:00:00.000Z" })).toBe(
      expectedLocalDate("2026-11-22T12:00:00.000Z")
    );
  });

  it("falls back to financial.paidAt when flat paidAt is absent", () => {
    expect(
      formatFeeHistoryDate({ financial: { paidAt: "2026-11-22T12:00:00.000Z" } })
    ).toBe(expectedLocalDate("2026-11-22T12:00:00.000Z"));
  });

  it("falls back to createdAt for a paid record when no paidAt exists", () => {
    expect(
      formatFeeHistoryDate({ status: "paid", createdAt: "2026-11-05T12:00:00.000Z" })
    ).toBe(expectedLocalDate("2026-11-05T12:00:00.000Z"));
  });

  it("returns 'N/A' for a pending record even when createdAt exists", () => {
    expect(
      formatFeeHistoryDate({ status: "pending", createdAt: "2026-12-05T12:00:00.000Z" })
    ).toBe("N/A");
  });

  it("returns 'N/A' for a pending record with zero collected and a createdAt", () => {
    expect(
      formatFeeHistoryDate({ status: "pending", amountPaid: 0, createdAt: "2026-12-05T12:00:00.000Z" })
    ).toBe("N/A");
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
    ).toBe(expectedLocalDate("2026-11-22T12:00:00.000Z"));
  });

  it("falls back to createdAt for a paid record with only amountPaid and createdAt", () => {
    expect(
      formatFeeHistoryDate({ amountPaid: 5000, createdAt: "2026-11-05T12:00:00.000Z" })
    ).toBe(expectedLocalDate("2026-11-05T12:00:00.000Z"));
  });
});
