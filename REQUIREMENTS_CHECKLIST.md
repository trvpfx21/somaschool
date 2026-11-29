# SomaSchool — Master Requirements Checklist

Statuses: **VERIFIED WORKING · PARTIALLY IMPLEMENTED · MISSING · BROKEN → FIXED · NOT VERIFIED · BLOCKED**

Verification commands actually run in this pass:

| Command | Result |
| --- | --- |
| `npx tsc --noEmit` | 0 errors |
| `npm run lint` | 0 errors |
| `npm test` (vitest) | 6 files, 55 tests passed (13 new) |
| `npm run build` | production build succeeded |
| `node scripts/acceptance.mjs` (against `next start -p 3001`) | **52 passed, 0 failed** |
| Browser end-to-end (logged-in UI, DOM inspection) | see rows marked VERIFIED |

---

## A. Core platform

| # | Requirement | Status | Evidence / notes |
| --- | --- | --- | --- |
| A1 | Sign-up → session → dashboard → logout → login | VERIFIED WORKING | acceptance suite, 52/52 |
| A2 | Server-side role authorization (sync engine denies) | VERIFIED WORKING | acceptance: teacher invite denied, attendance denied without assignment |
| A3 | Multi-school isolation (no cross-school reads/writes) | VERIFIED WORKING | acceptance: school B never sees school A records |
| A4 | Conflict detection, persistence and resolution | VERIFIED WORKING | acceptance: stale-version write → conflict → resolve → queue empty |
| A5 | Duplicate-mutation idempotency | VERIFIED WORKING | acceptance: replay of same mutation id ignored |
| A6 | Offline queue (pending → syncing → synced / conflict / failed) | VERIFIED WORKING | queue unit tests (10) + sync-status UI; live offline toggling **NOT VERIFIED** this run |
| A7 | PWA: manifest, service worker, icons, offline page | VERIFIED WORKING | acceptance |

## B. Data integrity (bugs found and fixed this pass)

| # | Requirement | Status | Evidence / notes |
| --- | --- | --- | --- |
| B1 | Every mutation in a `/api/sync` batch persists (no silent drops) | **BROKEN → FIXED** | Root cause: `state` captured once before the loop, so only the last mutation survived. Fixed in [sync/route.ts](src/app/api/sync/route.ts); live batch test: 3 classes in one batch → all 3 stored, all `ok:true` |
| B2 | Mutations without an id are not swallowed as "already processed" | **BROKEN → FIXED** | `processedMutationIds.includes(undefined)` deduped every id-less mutation after the first. Guarded in `engine.ts`; covered by existing acceptance replay test |
| B3 | No data loss from the fix | VERIFIED WORKING | store diffed against `.data/authoritative-store.backup-20261026-002437.json`: no class/student counts changed for any pre-existing school |

## C. Class data correctness

| # | Requirement | Status | Evidence / notes |
| --- | --- | --- | --- |
| C1 | Class dropdowns/filters list classes in a sensible order | **BROKEN → FIXED** | was insertion order; now `sortedClasses()` (education level → stage → natural name). Verified in browser: P.1…P.7 in order in the Reports select |
| C2 | The selection made is the record actually used, and the trigger shows its **name** | **BROKEN → FIXED** | **Root cause of "raw variable shown where the class is"**: Base UI `Select.Value` renders the raw value unless `itemToStringLabel` is supplied, so every select showed `cls_…`, `usr_…`. Fixed once in [form-select.tsx](src/components/shell/form-select.tsx). Verified in browser: trigger reads `P.7`, not `cls_6a986635-…` |
| C3 | Never render the raw numeric `level` | **BROKEN → FIXED** | Classes table showed `0/1/2`; now `classLevelLabel()` → "Pre-primary / Primary / Ordinary Level / Advanced Level". Verified in browser |
| C4 | Stage defaults cannot collide (pre-primary and P.1 both defaulting to level 1) | **BROKEN → FIXED** | `nextLevelWithin()`; empty input previously became `level 0`. Unit tests: 4 |
| C5 | Pre-primary is a real, selectable class | VERIFIED WORKING | Pre-primary education level (`PP`, order 0) seeded at signup; "Pre-Primary"/"PP1" names resolve to it; class-set creates it. Unit tests |
| C6 | Class set up-sell (P.1–P.7 / S.1–S.4 / S.5–S.6 / pre-primary) | MISSING → IMPLEMENTED | "Add class set" dialog in Academics → Classes; skips existing names, attaches to the school's own levels. Verified in browser: created the 5 missing primary classes |

## D. UI information leaks (§5)

| # | Requirement | Status | Evidence / notes |
| --- | --- | --- | --- |
| D1 | Selects show labels, never record ids | **BROKEN → FIXED** | see C2 — fixed at the shared `FormSelect` layer, so every screen benefits |
| D2 | Audit log shows readable action + entity | **BROKEN → FIXED** | was `marks.transition` and `assessment:asm_…`; now "Results moved to the next stage" + "Mid Term Exam" with the id demoted to muted micro-text. Verified in browser |
| D3 | Conflict cards name the record, not the entity token | **BROKEN → FIXED** | "Conflict over {record}" + "Version conflict" badge; mutation id kept as secondary detail. Code-level (no live conflict this run) |
| D4 | "This device" queue shows what the change was | **BROKEN → FIXED** | mutation id demoted, `mutationLabel(type)` shown. Code-level |
| D5 | Sync popover shows friendly state and change name | **BROKEN → FIXED** | `syncStatusLabel()` ("Waiting/Uploading/Synced/Failed/Needs review") + `mutationLabel()`. Code-level (needs an offline queue to see live) |
| D6 | Assessment status/type are user words | **BROKEN → FIXED** | "Published", "Exam" instead of `published`, `exam`. Verified in browser |
| D7 | Student / payment status labels | **BROKEN → FIXED** | `studentStatusLabel`, `paymentStatusLabel` (replaces `status.replace("_"," ")`). Code-level |
| D8 | Settings does not expose internal backend tokens | **BROKEN → FIXED** | "Backend: development-file-store" → "Storage backend (for support): This device + server copy" |
| D9 | Timetables show times, not internal values | NOT VERIFIED | domain/engine/period rendering code exists; **there is no timetable page yet** (see G1) — nothing user-facing to check |

## E. Documents (badge + photographs)

| # | Requirement | Status | Evidence / notes |
| --- | --- | --- | --- |
| E1 | Owner can upload / replace / remove the school badge in Settings | MISSING → IMPLEMENTED | Branding section with preview, type+2 MB client checks, offline-aware save. Verified in browser: picked a PNG → preview → "Save badge" → `/api/state` returns the stored data URL |
| E2 | Server validates the badge (never a script/oversized blob) | MISSING → IMPLEMENTED | `logoValidationError()` in the engine: JPEG/PNG/WebP/GIF ≤ 2 MB, empty string = remove. Live: valid PNG accepted, `javascript:…` rejected with `The logo must be an image file.` |
| E3 | Report cards carry school badge, school name, class, year, term | MISSING → IMPLEMENTED | Verified in browser: header renders "UI Verify School…" / "Report card" / "P.7 · 2026 · Term 1" above the results table |
| E4 | Student photograph on the report card, proportional, non-fatal | MISSING → IMPLEMENTED → VERIFIED | `size-16 object-contain` + `onError` hides a broken image; missing photo simply omits the slot. Verified both ways in the browser: no-photo students render without it, and after `photo.set` the report card shows a loaded photo (`naturalWidth > 0`) next to the badge |
| E5 | Printing hides app chrome | MISSING → IMPLEMENTED | `print:hidden` on sidebar/header/controls, `print:break-inside-avoid` on cards. **NOT VERIFIED visually** (no print preview run) |
| E6 | Student photo pipeline (register → preview → replace → remove) | VERIFIED WORKING (pre-existing) | existing implementation reviewed (list avatar, PhotoDialog, `photo.set`/`photo.remove`); **not re-run end-to-end this pass** |

## F. Ugandan defaults

| # | Requirement | Status | Evidence / notes |
| --- | --- | --- | --- |
| F1 | Pre-primary education level for new schools | MISSING → IMPLEMENTED | signup seeds `Pre-primary (PP, order 0)`. Verified via `/api/state` on a fresh signup |
| F2 | Three-term calendar suggested | MISSING → IMPLEMENTED | signup seeds Term 1 (current), Term 2, Term 3 with Ugandan dates. Verified via `/api/state` |
| F3 | Class sets available for new schools | MISSING → IMPLEMENTED | see C6 |
| F4 | Grading presets: PLE aggregate, UCE, UACE | MISSING → IMPLEMENTED → VERIFIED | Clicked "UCE / O-Level" in Academics → Grading: editor loaded `UCE letter grades` with A–E bands, "Save scale" persisted it — `/api/state` returns `UCE letter grades | A,B,C,D,E` |
| F5 | UGX / Africa/Kampala defaults | VERIFIED WORKING (pre-existing) | signup sets `currency: UGX`, `timezone: Africa/Kampala` |

## G. Known gaps (remaining work)

| # | Gap | Notes |
| --- | --- | --- |
| G1 | **No timetable page** | The timetable domain is complete (periods, rooms, lesson validation, draft/publish versions, clash detection, auto-generation) and is exercised by unit/security tests, but there is no screen in `src/app/(app)/` for staff to open it. Building that page is the largest remaining feature. |
| G2 | ~~Grading preset buttons not browser-tested~~ | **Closed** — preset click and save verified live (F4). |
| G3 | Offline queue labels not observed live | Requires a real offline/online transition; logic is a pure map (`syncStatusLabel`/`mutationLabel`). |
| G4 | ~~Report-card student photo with a photo present~~ | **Closed** — photo uploaded through `photo.set`, report card renders it (E4). |
| G5 | Print output not visually inspected | CSS classes added; no print-preview run. |
| G6 | Test schools created during verification remain in the store | `Implementation Verify …`, `Impl Verify2 …`, `UI Verify School …`, `uiverify-…` — separate accounts, invisible to real schools; delete them from `.data/authoritative-store.json` if unwanted. |

## H. Preservation rules — confirmation

- No page, route, component or module deleted.
- No data deleted: the authoritative store was backed up first
  (`.data/authoritative-store.backup-20261026-002437.json`) and diffed after all changes —
  every pre-existing school kept its classes, students and users.
- No security check disabled or weakened; `school.update` gained *stricter* validation
  (badge image type/size, hex brand colour).
- No `@ts-ignore`, no eslint-disable to silence checks, no swallowed errors.
- No technology change: same Next.js 16 + Base UI + file store stack.
