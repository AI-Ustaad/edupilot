# Extreme toolchain — 27 Dec 2026 (branch chore/extreme-toolchain-20261227)

Source: `~/workspace/github-repos-research-2026-12-27.md` List 2 (EduPilot).
Zero budget, no paid keys. All changes additive; no page rewrites.
Versions pinned to Next 14.2 / React 18 / Tailwind 3.4-compatible majors.

## Installed (npm)

Runtime: @tanstack/react-table 8, @tanstack/react-virtual 3,
react-hook-form 7 + @hookform/resolvers 3 (zod), Radix dialog /
dropdown-menu / select / tabs / slot / label / separator / tooltip,
class-variance-authority + clsx + tailwind-merge (shadcn/ui pattern:
`components.json`, `lib/utils.ts` cn, copied-in
`components/ui/{button,card,input}.tsx`), @serwist/next 9 + serwist 9
(replaces next-pwa 5.6 — removed; it was never wired in next.config,
the live shell was hand-written public/sw.js, now generated from
`app/sw.ts`, untracked + gitignored; `public/sw.js.disabled` kept as backup),
exceljs 4, dexie 4, @fullcalendar/* 6 (core/react/daygrid/timegrid/
interaction, MIT core only), react-day-picker 9 + date-fns 4,
nuqs 2, echarts 5, sonner 2, @tremor/react 3.

Dev: @playwright/test (+ Chromium headless shell downloaded),
axe-core + @axe-core/playwright, @lhci/cli, knip 6, msw 2,
@faker-js/faker, storybook 8 + @storybook/react +
@storybook/experimental-nextjs-vite + addon-essentials
+ addon-interactions + @storybook/test (manual minimal config in
`.storybook/`, one story `components/ui/button.stories.tsx`;
`storybook build` verified OK — the webpack5 @storybook/nextjs
framework fails against Next 14.2.3's compiled webpack, hence Vite;
Serwist is disabled when STORYBOOK env is set).

Proof surface: `components/toolchain/ToolchainProof.tsx` (NOT mounted
on any page) exercises table/virtual/RHF+zod/Radix/FullCalendar/
DayPicker/nuqs/sonner/Tremor/Dexie/ExcelJS/ECharts at type level.
Sonner Toaster is proof-only; existing react-hot-toast stays wired.
MSW stubs in `mocks/` are test-only, not wired into production.

## Security binaries (outside repo: ~/workspace/tools/bin)

- trivy 0.77.0 (official release tarball) — `--version` OK
- gitleaks 8.30.1 (official release tarball) — `version` OK
- semgrep 1.190.0 (pip, `~/workspace/tools/semgrep-venv`, LGPL) — `--version` OK

## Reference-only repos (~/workspace/tools/repos, never copy code)

- frappe/education — shallow-cloned (`frappe-education`, 27 MB, GPL-3,
  ideas only). Not executed/imported.
- GibbonEdu/core — SKIPPED: GPL-3 school platform, 340 MB repo,
  guidance-only value; read online if needed.
- vercel/ai — SKIPPED: 523 MB monorepo, Copilot models are paid /
  B27 owner decision; guidance only.
- novuhq/novu — SKIPPED: 554 MB, heavy notifications infra, overkill.
- better-auth/better-auth — SKIPPED: low relevance (4/10), Firebase
  auth works.
- trpc/trpc — SKIPPED: low relevance (4/10), 121 API routes exist.

## Known blockers / findings

- Playwright smoke spec + axe written and listed (7 tests incl.
  pre-existing suite), but local run needs Firebase env
  (NEXT_PUBLIC_FIREBASE_* are build-time inlined; /login 500s
  locally without them). Run against a local build with real env,
  never prod.
- Knip runs; it reports 107 pre-existing unused files and duplicate
  YAML keys in .github/workflows/ci.yml (line 81) and
  firestore-backup.yml (line 35) — pre-existing, not fixed here.
- Jest: 324/325 suites, 3087/3088 tests. The 1 failure is the
  pre-existing library date-bomb (dueDate 2026-12-22 now overdue),
  already fixed on the separate unmerged
  fix/pwa-icons-library-test-date-20261226 branch — not duplicated here.
- @serwist/next is ESM-only (import.meta); Jest stubs it via
  `__mocks__/serwist-next.js` moduleNameMapper. Real wrapping is
  exercised by `next build` (service worker bundled to /sw.js).
- Serwist update flow must be live-tested before merge/deploy.
