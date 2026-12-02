import { computeDailyCollected } from '@/lib/aggregations/shared-metrics';

// B28 — Analytics "Revenue & Enrollment Trend" repeated the CURRENT total
// collected on every bar (three Rs 10,000 bars for Rs 10,000 total collected
// across 11-22, 11-24 and 11-26). Bars must show the amount collected ON each
// date, so the bars sum to the Collected total and every bar's date is a real
// payment date. Live scenario from the 26 Nov audit: Ahmed Shah paid
// Rs 5,000 on 22 Nov 2026 (receipt RCP-202611-UWW1LV) and the TEST student
// paid Rs 5,000 on 26 Nov 2026 (receipt RCP-202611-EOIO2P).

describe('B28 — computeDailyCollected', () => {
  test('live scenario: two Rs 5,000 payments on two dates give two Rs 5,000 bars summing to Rs 10,000', () => {
    const points = computeDailyCollected([
      { id: 'fee_ahmed_nov', studentName: 'Ahmed Shah', amount: 5000, amountPaid: 5000, amountDue: 0, status: 'paid', paidAt: '2026-11-22T10:30:00.000Z', createdAt: '2026-11-22T10:30:00.000Z' },
      { id: 'fee_test_nov', studentName: 'TEST — Add Student', amount: 5000, amountPaid: 5000, amountDue: 0, status: 'paid', paidAt: '2026-11-26T14:00:00.000Z', createdAt: '2026-11-26T14:00:00.000Z' },
    ]);
    expect(points).toEqual([
      { date: '11-22', fullDate: '2026-11-22', revenue: 5000 },
      { date: '11-26', fullDate: '2026-11-26', revenue: 5000 },
    ]);
    expect(points.reduce((sum, p) => sum + p.revenue, 0)).toBe(10000);
  });

  test('same-day payments merge into one bar', () => {
    const points = computeDailyCollected([
      { amountPaid: 5000, status: 'paid', paidAt: '2026-11-22T10:30:00.000Z' },
      { amountPaid: 3000, status: 'paid', paidAt: '2026-11-22T15:00:00.000Z' },
    ]);
    expect(points).toEqual([{ date: '11-22', fullDate: '2026-11-22', revenue: 8000 }]);
  });

  test('unpaid and zero-amount records never produce a bar', () => {
    const points = computeDailyCollected([
      { amountPaid: 0, status: 'Pending', paidAt: '2026-11-23T10:00:00.000Z' },
      { amountPaid: 5000, status: 'paid', paidAt: '2026-11-24T10:00:00.000Z' },
      { amount: 5000, amountPaid: 0, status: 'Pending', createdAt: '2026-11-25T10:00:00.000Z' },
    ]);
    expect(points).toEqual([{ date: '11-24', fullDate: '2026-11-24', revenue: 5000 }]);
  });

  test('paid records without paidAt fall back to createdAt; undated or undatable records are skipped', () => {
    const points = computeDailyCollected([
      { amountPaid: 5000, status: 'paid', createdAt: '2026-11-20T09:00:00.000Z' },
      { amountPaid: 5000, status: 'paid' },
      // paidAt present but unparseable: skipped, createdAt is NOT consulted.
      { amountPaid: 5000, status: 'paid', paidAt: 'not-a-date', createdAt: '2026-11-21T09:00:00.000Z' },
    ]);
    expect(points).toEqual([{ date: '11-20', fullDate: '2026-11-20', revenue: 5000 }]);
  });

  test('dates are Asia/Karachi calendar dates', () => {
    const points = computeDailyCollected([
      // 01:00 PKT on 22 Nov = 20:00 UTC on 21 Nov — still 11-22 in PKT.
      { amountPaid: 5000, status: 'paid', paidAt: '2026-11-21T20:00:00.000Z' },
    ]);
    expect(points).toEqual([{ date: '11-22', fullDate: '2026-11-22', revenue: 5000 }]);
  });

  test('empty or non-array input returns []', () => {
    expect(computeDailyCollected([])).toEqual([]);
    expect(computeDailyCollected(undefined as any)).toEqual([]);
    expect(computeDailyCollected(null as any)).toEqual([]);
  });

  test('points sort ascending by date regardless of input order', () => {
    const points = computeDailyCollected([
      { amountPaid: 5000, status: 'paid', paidAt: '2026-11-26T14:00:00.000Z' },
      { amountPaid: 5000, status: 'paid', paidAt: '2026-11-22T10:30:00.000Z' },
    ]);
    expect(points.map((p) => p.date)).toEqual(['11-22', '11-26']);
  });

  test('null entries are skipped', () => {
    const points = computeDailyCollected([
      null as any,
      { amountPaid: 5000, status: 'paid', paidAt: '2026-11-22T10:30:00.000Z' },
    ]);
    expect(points).toEqual([{ date: '11-22', fullDate: '2026-11-22', revenue: 5000 }]);
  });
});
