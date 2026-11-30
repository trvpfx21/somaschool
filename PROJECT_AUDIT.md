# SomaSchool — Project Audit & Repair Report

Date: 2026-10-23 · App: `somaschool/` (Next.js 16 App Router, TypeScript, Tailwind, offline-first PWA)

---

## 1. Project assessment

### Working (verified this session)

| Area | Status |
| --- | --- |
| Signup → owner account + school + session | ✅ HTTP-verified |
| Login / logout / session persistence / refresh | ✅ HTTP-verified, all seeded roles |
| New staff account → teacher logs in with shown temporary password | ✅ HTTP-verified (was broken) |
| Deactivated member: session revoked + login blocked | ✅ HTTP-verified |
| Multi-school: second school's owner keeps logging in after being invited into another school | ✅ HTTP-verified (was broken) |
| Server-side role enforcement on `/api/sync` (teacher invite attempt → `forbidden`) | ✅ HTTP-verified |
| School isolation (`school_mismatch`, per-school sessions) | ✅ unit + HTTP-verified |
| Duplicate-mutation idempotency (`Already processed`) | ✅ unit + HTTP-verified |
| Offline queue: persistence, outcomes, retry, attempt cap, conflict status | ✅ unit-tested |
| Conflict raise → persisted for review → resolve → queue cleared | ✅ unit + HTTP-verified |
| Payments: duplicate prevention (key + reference), verify/reverse rules | ✅ unit-tested |
| Attendance, marks workflow (draft→submitted→approved→published) with role/online checks | ✅ unit-tested |
| Reporting: subject/class/grade/report-card/finance aggregates, dashboard metrics | ✅ unit-tested |
| PWA: manifest, service worker, generated icons, offline page | ✅ HTTP-verified |
| Pages: dashboard, students, attendance, academic, exams, fees, reports, audit, settings, appearance, staff, login, signup, offline | ✅ build + lint + typecheck |

### Defects found and repaired (root causes in §2)

- Auth/creation path bugs that made created accounts unloginable.
- Conflicts raised by the sync engine were never persisted server-side.
- 12 ESLint errors + 7 warnings across the app (including ref-during-render and sync-setState-in-effect).
- **Split-brain data store**: valid sessions bounced back to `/login` on pages while APIs accepted them (§2E) — the original "created but cannot log in" failure.
- **Dropdown menus crashed on open** (Base UI error #31), which hid the sign-out action (§2D).
- Console errors reported in the browser: raw `<script>` rendered by React, hydration mismatch in the sync badge (§2D).
- Missing account features: visible logout, password change with a forced first-sign-in gate, staff restore/remove (§2F).

### Placeholder / unconfigured (by design, documented — not claimed tested)

- `backend` reports `development-file-store`; Supabase/PowerSync env vars are referenced but absent, so the app runs on the JSON file store + HTTP mutation queue. **No live Supabase or PowerSync service has been tested.**
- `exceljs` is installed but unused (CSV import/export implemented; XLSX not).
- `mustChangePassword` is stored on seeded/invited accounts but no change-password flow exists yet.

---

## 2. Root causes

### A. "Account created but cannot log in" (critical)

Four independent defects on the staff-creation path:

1. **`POST /api/staff` replaced the global user index** (`store.users = applied.state.users`). Any user belonging to another school was silently dropped from `store.users`, which is exactly what `/api/auth/login` searches — their logins then failed with "Incorrect email or password" despite valid accounts.
   *Fix:* shared `mergeUsers()` in `file-store.ts` (union by id, school copy wins), used by both `/api/staff` and `/api/sync`.

2. **Re-invite returned a password that was never set.** The route generated and displayed a fresh temporary password, but the engine found the existing user and never updated `passwordHash` — so the printed password did not work after re-inviting a deactivated member.
   *Fix:* engine `staff.invite` now re-provisions (`user.passwordHash = …`) when the mutation carries a hash. Rejected invites run on the discarded clone, so a denied duplicate invite never changes a password.

3. **Duplicate email across schools.** The engine's user lookup is school-state scoped; inviting an email that already existed globally (another school's account) created a *second* user with the same email, and login's `find(email)` resolved ambiguously.
   *Fix:* `/api/staff` seeds the existing global account into the school state on a copy, so the engine reuses it and only adds the membership. Foreign credentials are **not** reset (no `passwordHash` passed for reused accounts; response returns `temporaryPassword: null` + explanatory notice).

4. **Unloginable accounts could be created.** `staff.invite` with no `passwordHash` created a user with an empty hash.
   *Fix:* engine denies with `invalid`: "A temporary password is required to create a staff account."

Observed data note: the dev store contains `teacher@gmail.com` with `active: false` membership — a deactivated member cannot log in **by design**; re-invite now rotates the password so the shown temporary password actually works. (`teach2@gmailcom` in the dev store is a typo'd email from earlier manual testing; accounts cannot be edited after creation — see §9.)

### B. Conflicts were never persisted server-side

`applyMutation` builds conflict records on a **cloned** state and returns `ok: false` without that state; `/api/sync` only stored state on success. The conflict-review queue (`state.conflicts`) could therefore never accumulate server-side, making `conflict.resolve` effectively dead code against the authoritative store.

*Fix:* `MutationResult` failure branch now carries `conflictItem`; `/api/sync` persists it through `trackConflict()` (`src/lib/server/sync-conflicts.ts`), deduplicated by the raising `mutationId` so retries cannot spam the queue. Only the conflict record is saved — the rejected mutation's partial effects still live on the discarded clone.

### C. Build / lint / runtime errors

- **`react-hooks/refs` (6 errors)** — `AppProvider` read/wrote `useRef` during render to lazily create the store.
  *Fix:* lazy `useState(() => new AppStore(actor))` (same once-per-mount semantics, no ref access in render).
- **`react-hooks/set-state-in-effect` (4 errors)** — synchronous setState cascades in attendance (default class, draft loading), settings (form mirror) and appearance (post-hydration localStorage read).
  *Fixes:* default class **derived** from the selection + assignable list; draft loading **derived** (`loadedDraftKey !== draftKey`); settings form restructured to `baseForm` (from state) + user `overrides` with comparison-based `dirty` — which also fixed a real bug where a background sync refresh **wiped in-progress edits**; appearance defers the localStorage read one microtask with an alive-guard (runs before paint, no sync cascade in the effect commit).
- **`react/no-unescaped-entities` (2 errors)** — audit dialog copy; escaped.
- **Warnings (7)** — unused imports/params (`enqueue`, `Payment`, `Role`, `SheetTitle`, `DEFAULT_BAND_TYPE`, `publishedRequiresReason` unused arg): removed; `publishedRequiresReason` now takes `(from)` only.

### D. Console errors and the crashing dropdown menus

- **"Encountered a script tag while rendering React component"** — the appearance bootstrap was a raw `<script>` rendered by React in the root layout.
  *Fix:* `next/script` with `strategy="beforeInteractive"` — Next injects it into `<head>` outside React's tree and executes it before hydration (theme still applied before first paint).
- **Hydration mismatch in `SyncStatus`** ("Offline" on the server vs "Synced" in the browser) — the store read `navigator.onLine`, but Node 21+ exposes a `navigator` **without** `onLine`, so the server rendered the offline badge.
  *Fix:* `online` starts as `null` and renders a neutral "Connecting" badge that is byte-identical on the server and the first client render; the real status resolves after mount.
- **Base UI error #31 crashed every dropdown on open** — the kit's `DropdownMenuLabel` rendered `Menu.GroupLabel` without the required `Menu.Group`, so the account menu (which contains *Sign out*) and the sync menu threw the moment they opened. This is why there appeared to be "nowhere to log out".
  *Fix:* `DropdownMenuLabel` wraps itself in `Menu.Group` ([dropdown-menu.tsx](src/components/ui/dropdown-menu.tsx)). Verified in a browser: account menu, sync menu and the change-password dialog all open with a clean console.

### E. Split-brain store: valid sessions bounced to `/login` (the original login bug)

Next bundles route handlers and server components into separate chunks, so `lib/server/file-store.ts` was instantiated **twice per process** — each with its own in-memory cache. The page-side copy read `.data/authoritative-store.json` once and never re-read it, so every account, session or record created afterwards through the API was invisible to page renders: `getActor()` returned `null` in layouts while `/api/state` accepted the same cookie.

*Symptom:* sign-up and login succeed, then the dashboard 307s straight back to `/login` — "the account is created but logging in does not work". Proven with an ordered experiment (session created after one page render → page 307, API 200) and fixed by keying the cache **and** the write queue on `globalThis`, so all module instances share one store and one serialization. Re-tested: sessions created at any time now render pages (ordered regression in the acceptance run is the strict no-redirect dashboard check plus the teacher gate).

*Scope:* single-process by design; multi-instance hosting still needs the real database path (§9).

### F. Account features requested

- **Visible Sign out**: a header button with `aria-label="Sign out"` on every page, a *Sign out* row in the mobile nav drawer, plus *Change password* and *Sign out* entries in the account menu (which now actually opens).
- **Change password for every user**: `POST /api/auth/change-password` verifies the current password (scrypt), rejects short/identical new passwords, updates the global login index **and every school-state copy** of the account, clears the flag and writes a `password.change` audit entry. UI: dialog in the account menu + `/change-password` page. Accounts flagged `mustChangePassword` are **gated** by `(app)/layout` — they hit `/change-password` before any dashboard renders, and the forced form cannot be dismissed around it (redirect back to `/dashboard` on success).
- **Staff lifecycle**: `staff.reactivate` (owner-only, audited, notifies the user) and `staff.remove` (owner-only, reason required, only after deactivation, never yourself; keeps the account and audit trail) — wired to *Restore* / *Remove* actions on the Staff page. Re-provisioning via re-invite also sets `mustChangePassword`, so a freshly displayed temporary password must be replaced at next sign-in.

---

## 3. Files changed (this repair session)

**Auth / server**
- `src/app/api/staff/route.ts` — rewritten: account reuse by email, `mergeUsers`, temp password only when actually set.
- `src/app/api/sync/route.ts` — persists raised `conflictItem` via `trackConflict`; uses shared `mergeUsers`.
- `src/lib/server/file-store.ts` — exports `mergeUsers`.
- `src/lib/server/sync-conflicts.ts` — **new**, dedupe/append helper (unit-tested).
- `src/lib/domain/engine.ts` — conflict items returned on failure; `staff.invite` password guard + re-provisioning; `BandDraft` cleanup.
- `src/lib/domain/types.ts` — `MutationResult` failure variant gains `conflictItem?`.
- `src/lib/domain/marks.ts` — `publishedRequiresReason(from)` (unused param removed).

**Client / pages**
- `src/lib/client/app-data.tsx` — lazy `useState` store (ref-during-render fix).
- `src/app/(app)/attendance/page.tsx` — derived class selection + derived draft-loading state.
- `src/app/(app)/settings/page.tsx` — base+overrides form (no effect; preserves edits across sync refreshes).
- `src/app/(app)/appearance/page.tsx` — post-hydration storage read deferred with alive-guard.
- `src/app/(app)/audit/page.tsx`, `staff/page.tsx`, `fees/page.tsx`, `src/components/shell/app-shell.tsx` — unescaped entities + unused imports.

**Tests / tooling (new)**
- `vitest.config.ts`, `package.json` (`test` script).
- `src/lib/domain/test-support.ts` — fixtures (demo state, role actors, mutation builders).
- `src/lib/domain/engine-security.test.ts` (13), `finance-idempotency.test.ts` (5), `conflicts.test.ts` (4), `reporting.test.ts` (7), `src/lib/client/queue.test.ts` (10).
- `scripts/acceptance.mjs` — 52 live HTTP checks against a running server.
- `PROJECT_AUDIT.md` (this file), `README.md` (rewritten).

---

## 4–6. Test results (actually executed)

| Command | Result |
| --- | --- |
| `npx tsc --noEmit` | ✅ exit 0, no output |
| `npm run lint` (eslint, flat config incl. react-hooks v6 rules) | ✅ 0 errors, 0 warnings |
| `npx vitest run` | ✅ 5 files, **40/40 tests passed** |
| `npm run build` (Next 16 Turbopack) | ✅ compiled, TypeScript passed, **26 routes generated** |
| `npx next start -p 3001` + `node scripts/acceptance.mjs` | ✅ **52/52 checks passed** |
| Browser verification (Preview panel) | ✅ clean console on login + dashboard; account menu, sync menu and change-password dialog open; password change verified (old 401 / new 200); Sign out button visible in the header |

Acceptance coverage highlights: unauthenticated access (401/307-to-`/login`), signup validation, wrong-password 401, session survives fresh client (refresh), dashboard renders authenticated, demo seed, staff creation → **teacher login with shown temporary password**, teacher role resolution, assignment-gated attendance (denied before, allowed after), mutation replay idempotency, teacher `staff.invite` → `forbidden` server-side, stale-version conflict → persisted → resolved → queue empty, deactivation revokes sessions + blocks re-login, multi-school account reuse + foreign password intact, logout, PWA assets (manifest/sw/icon/offline).

---

## 7. Security findings

**Resolved**
- Server-side authorization on every mutation (engine), verified over HTTP and unit tests; UI hiding is never the only gate.
- School isolation: actor/state mismatch rejected (`school_mismatch`); sessions bound to one school; cross-school state not visible.
- Staff creation no longer risks dropping accounts from the login index or creating duplicate/unloginable accounts; password resets only inside the owner's own school.
- Duplicate-request protection: `processedMutationIds` + payment idempotency key/reference checks.
- Passwords: scrypt + per-user salt + `timingSafeEqual`; session cookie `httpOnly`, `sameSite=lax`, `secure` in production.
- Sensitive operations audited with required reasons (deactivate, reopen published results, payment reversal, conflict resolution).
- Approval/publication require `requiresOnline` (live server) — cannot be queued offline.

**Remaining risks (documented, not fixed here)**
- No login rate limiting or lockout.
- Temporary password is displayed in-app (no email delivery integration).
- `sameSite=lax` + JSON bodies; no explicit CSRF token (acceptable for same-site API usage, revisit for cross-site deployments).
- The JSON file store has no row-level security and is **single-process only** (multiple server instances sharing `.data/` race with last-writer-wins). Setting `DATABASE_URL` switches to the Postgres backend, which serializes writes with a transaction-scoped advisory lock and keeps library files in the database, so multiple processes are safe. Authorization remains enforced in the domain engine, not by row-level security in the database.

---

## 8. External requirements

- **None for local development** — no API keys needed; the file store at `.data/authoritative-store.json` is created automatically.
- **PostgreSQL** (optional, recommended beyond one process): set `DATABASE_URL` and run `npm run db:import` once to copy the JSON store in. Tables are created on first use.
- Supabase (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`) and PowerSync (`NEXT_PUBLIC_POWERSYNC_URL`) are referenced by the code but **not configured**; that path is untested and must not be considered working until implemented and tested against the live services.
- Production HTTPS required for the `secure` cookie and service-worker install in real deployments.

---

## 9. Remaining work

1. **Supabase/PowerSync integration** (realtime sync + row-level security) — database persistence itself is done (Postgres backend behind `withStore`); PowerSync realtime sync and database-enforced row-level security are not implemented.
2. **Change-password flow** — ✅ done (see §2F); accounts flagged `mustChangePassword` are gated until they replace the temporary password.
3. **XLSX import/export** — `exceljs` installed, unused; CSV import/export works.
4. **Editable staff/student records** (e.g. fix a typo'd email — currently impossible after creation).
5. **Browser-level offline test** — queue persistence and upload are unit/HTTP tested; a scripted browser offline toggle (devtools) is not automated.
6. **Email delivery** for invitations/receipts; login rate limiting.
7. **Multi-instance deployment** — the Postgres backend removes the shared-file limitation; what remains is operational (TLS, backups, connection limits).

---

## 10. How to run

```bash
cd somaschool
npm install
npm run dev            # development on http://localhost:3000
npm test               # 39 unit tests (vitest)
npm run lint           # eslint
npx tsc --noEmit       # typecheck
npm run build          # production build

npx next start -p 3001 # serve the production build
node scripts/acceptance.mjs   # 44 live HTTP checks (server must be running)
```

Sign up for a fresh owner account at `/signup`, then use **Staff** to create role accounts (a one-time temporary password is shown), or `POST /api/demo` (owner session required) to load demonstration classes, students and subjects.
