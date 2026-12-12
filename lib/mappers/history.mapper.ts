// lib/mappers/history.mapper.ts
//
// Batch 4 item 1: map REAL stored history docs only, in both shapes
// that exist in Firestore:
//   flat   { id, versionNumber, reason, createdBy, createdAt }
//          (addHistoryEntry on publish; also the old auto-backfill)
//   nested { id, version: { number, reason, createdBy, createdAt } }
//          (master-format snapshots)
//   wrapped{ id, versionNumber, reason, createdBy, createdAt,
//            configuration: { version: {...} } }
// No invented defaults: a missing reason/createdBy stays empty, a
// missing/invalid date renders "Not recorded" (never today), and a
// missing version number is 0 with label "Version not recorded"
// (never index+1, which fabricated a version sequence).

type HistoryDoc = Record<string, any>;

function storedVersionNumber(item: HistoryDoc): number {
  const raw =
    item.versionNumber ??
    item.version?.number ??
    item.configuration?.version?.number;
  const num = Number(raw);
  return Number.isFinite(num) && num > 0 ? num : 0;
}

function storedCreatedAt(item: HistoryDoc): string {
  const raw =
    item.createdAt ??
    item.version?.createdAt ??
    item.configuration?.version?.createdAt;
  if (raw == null) return "";
  // Firestore Timestamp-like shapes.
  if (typeof raw === "object") {
    if (typeof raw.toDate === "function") return raw.toDate().toISOString();
    const seconds = raw._seconds ?? raw.seconds;
    if (typeof seconds === "number") return new Date(seconds * 1000).toISOString();
    return "";
  }
  return String(raw);
}

export function mapHistory(historyDocs: HistoryDoc[] = []) {
  const mapped = historyDocs.map((item, index) => {
    const versionNum = storedVersionNumber(item);
    const createdAt = storedCreatedAt(item);
    const parsed = createdAt ? new Date(createdAt) : null;
    const validDate = parsed && !Number.isNaN(parsed.getTime()) ? parsed : null;

    return {
      id: item.id || `hist_${index}`,
      isLoading: false,
      hasErrors: false,
      versionNumber: versionNum,
      versionLabel: versionNum > 0 ? `Version ${versionNum}` : "Version not recorded",
      reason: item.reason ?? item.version?.reason ?? item.configuration?.version?.reason ?? "",
      createdBy: item.createdBy ?? item.version?.createdBy ?? item.configuration?.version?.createdBy ?? "",
      createdAt: validDate ? createdAt : "",
      formattedDate: validDate
        ? validDate.toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" })
        : "Not recorded",
    };
  });

  // Newest first: by stored version number, then stored date.
  return mapped.sort((a, b) => {
    if (b.versionNumber !== a.versionNumber) return b.versionNumber - a.versionNumber;
    return (b.createdAt || "").localeCompare(a.createdAt || "");
  });
}
