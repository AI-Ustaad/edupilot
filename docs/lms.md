# LMS — Assignment Grading + Timed Online Exams (Top 10 #6)

## What it is

- **Assignment grading** — teachers grade submissions (marks + feedback) on
  Teacher → Assignments → Submissions. Per-student status:
  `assigned → submitted → graded` (late flag when submitted after the due
  date). A teacher can re-grade, or `reopen` a graded submission back to
  `assigned` so the student can resubmit. A second submit while
  `submitted`/`graded` is rejected.
- **Marks rollup** — grading recomputes the student's mean percentage across
  ALL graded submissions for that subject and upserts ONE marks row
  (term `Assignments`, out of 100), so it surfaces in results/report cards
  without breaking the one-mark-per-student+term+subject rule.
- **Timed exams** — quizzes gain `mode: 'exam'` with `durationMinutes`
  (1–180), `term`, per-question `marks` and `type` (`single` | `multi`,
  partial credit), and stable question ids (grading resolves answers by id,
  never by positional index). One attempt per student per exam; the window
  (`startedAt + duration`) is enforced server-side — the client countdown is
  display-only. An expired attempt is marked `expired` and blocks a new
  start; a second submit is rejected. Results are auto-graded instantly
  (earned/total/percentage/grade + per-question review) and written into
  marks under the exam term.
- **Parent portal** — Parent → Assignments (own child's status, text/file
  submit, grade + feedback) and Parent → Exams (start timed exam, answer,
  instant result). Every parent-facing read/write validates `studentId`
  against the parent's linked children (`ParentsService.isParentOf`); an
  unlinked child returns 403. Correct answers are never sent to the parent
  client.

## Auth design

No student login exists (the `student` role is a type only). Submissions are
recorded per student via the parent portal (parent acts for a linked child)
or by the teacher. No new auth system was built.

## Key files

- `lib/utils/lms-grading.ts` — pure grading maths (single/multi, partial
  credit, state machine, attempt window).
- `lib/lms/parent-scope.ts` — `assertParentLinkedToStudent`.
- `services/assignment.service.ts` — `gradeSubmission`, `reopenSubmission`,
  `submitAssignmentContent`, `listAssignmentsForStudent`, rollup.
- `services/quiz.service.ts` — `startExam`, reworked `submitQuiz`, `createQuiz`
  (question ids + `totalMarks`).
- `repositories/assignment.repository.ts` — `findSubmissionById`,
  `findSubmissionsByStudent`, `updateSubmission`.
- `repositories/quiz.repository.ts` — `quiz_attempts` collection
  (`createAttempt`, `findAttemptById`, `findAttemptsByQuizStudent`,
  `updateAttempt`) + `findSubmissionsByStudent`.
- API: `POST /api/v1/assignments/[id]/grade`, `POST
  /api/v1/assignments/[id]/reopen`, `POST /api/v1/quizzes/[id]/start`,
  `POST /api/v1/parents/assignments` (GET list + POST submit),
  `GET /api/v1/parents/exams`, `POST /api/v1/parents/exams/start`,
  `POST /api/v1/parents/exams/submit`. The teacher file-submit route also
  accepts `textContent`.
- Events: `assignment.graded`, `exam.started`, `exam.submitted`.

## Tests

`__tests__/lms/` — grading maths, state machine, attempt window, parent
scoping, assignment-grading service, quiz-exam service. Run with
`TZ=UTC npx jest __tests__/lms`.

## Live verification

See the 12-step checklist in `~/workspace/gh-analysis/edupilot-lms-plan.md`
(run after merge + Vercel deploy, with a staff/admin sign-in — NOT the TEST
parent, NOT apple5).
