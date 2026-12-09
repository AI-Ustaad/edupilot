# Transcripts, GPA, Certificates & ID Cards (Top 10 #5)

## What was built

- **Transcripts + GPA** — pure builder `lib/utils/transcript.ts` (per-term subject
  grades, per-term GPA, cumulative GPA, totals, PASS/FAIL) + read-only
  `services/transcript.service.ts` + A4 transcript PDF.
- **Certificates** — fixed the "Class Class 10" defect in
  `services/certificate.service.ts` (class label now goes through
  `formatClassLabel`, which strips duplicate "Class" prefixes).
- **Admit cards** — new single-student endpoint; the bulk route is unchanged
  and was deliberately NOT widened.
- **ID cards** — `services/id-card.service.ts`, CR80 size (85.6 × 54 mm,
  ISO/IEC 7810 ID-1), front + back per student, single + bulk (whole class section).
- **Parent access** — `/parent/documents` page + parent APIs for transcripts
  (JSON + PDF), certificates, admit card, ID card. Every parent route checks
  `isParentOf` and returns 403 for other children.

## API routes

| Route | Access |
| --- | --- |
| `GET /api/v1/transcripts?studentId=&term=&format=json\|pdf` | `transcripts.view` |
| `GET /api/v1/certificate?studentId=&type=degree\|transfer` | `certificates.generate` (pre-existing) |
| `GET /api/v1/admit-cards?studentId=&examTerm=` | `exams.generate` |
| `POST /api/v1/admit-cards/bulk` | unchanged |
| `GET /api/v1/id-cards?studentId=` / `POST /api/v1/id-cards` | `idCards.generate` |
| `GET /api/v1/parents/transcripts?studentId=&term=&format=json\|pdf` | parent, own children only |
| `GET /api/v1/parents/certificates|admit-card|id-card?studentId=` | parent, own child only (403 otherwise) |

## UI

- Admin: `/transcripts` (student search, transcript view + GPA, download
  transcript PDF / degree / transfer certificate / admit card / ID card,
  bulk ID cards per class section). Linked in the sidebar under "Exams & Results".
- Parent: `/parent/documents` (per-child transcript + all downloads).
  Linked in the parent nav.

## GPA scale — ⚠️ OWNER CONFIRMATION REQUIRED

`lib/utils/grading.ts` had the grade scale (A+ ≥90 … F <50, pass 50%) but
**no GPA mapping anywhere in the repo** (no grade-point seed in grading code,
marks, or report cards). The scale used here is a PROPOSED mapping only:

| Grade | A+ | A | B | C | D | F |
| --- | --- | --- | --- | --- | --- | --- |
| Points | 4.0 | 3.5 | 3.0 | 2.0 | 1.0 | 0.0 |

Each subject counts equally (no credit-hour weighting exists in the app).
Every GPA surface (UI + PDF) labels the scale "provisional — pending school
confirmation". **Confirm or replace this scale at the owner session before
transcripts are treated as official.** If the owner changes it, only
`GRADE_POINT_SCALE` in `lib/utils/grading.ts` needs to change.

## Read-only guarantee

`TranscriptService` reads via `MarksService.findByStudent` (a plain Firestore
read) and never calls `listMarks` / `getAggregatedResults`, whose self-healing
paths upsert canonical marks. A transcript never re-seeds or changes marks;
a student with no marks gets an empty transcript. Covered by test
(`__tests__/services/transcript.service.test.ts` asserts the self-healing
methods are never called).

## Live-verification checklist (parent-login session)

1. Admin `/transcripts`: search "Ahmed Shah" → transcript shows 1st Term
   English 88 (A, 3.5) + Mathematics 92 (A+, 4.0), GPA 3.75, PASS.
2. Download Transcript PDF — opens, header + GPA line present, no errors.
3. Download Degree Certificate for a Class 10 student — text reads
   "completed Class 10", NEVER "Class Class 10".
4. Admit card (single student, Final Exams) downloads; bulk admit cards
   route still works unchanged.
5. ID card downloads; print at 100% measures 85.6 × 54 mm (credit-card size).
6. Bulk ID cards for Class 10-A downloads one card per student.
7. TEST parent `/parent/documents`: own child's transcript + GPA visible;
   all four downloads work.
8. Other-child access: parent transcript/certificate/admit-card/id-card with
   another student's ID → 403 (check via direct URL with the TEST parent session).
9. Student with no marks: transcript page shows "No marks recorded yet",
   no crash, GPA "—".
10. GPA scale: owner confirms (or replaces) the A+ 4.0 / A 3.5 / B 3.0 /
    C 2.0 / D 1.0 / F 0.0 mapping — until then it stays labelled provisional.
