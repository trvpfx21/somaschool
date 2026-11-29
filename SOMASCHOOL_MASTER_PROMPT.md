# SOMASCHOOL: STUDY, PRESERVE, AND IMPROVE — MASTER PROMPT

## 1. MISSION

You are working on my existing **SomaSchool school management system** for schools in
Uganda. The system already exists, runs, and is in use.

**DO NOT REBUILD IT FROM SCRATCH. DO NOT DESTROY OR REPLACE WORKING FEATURES. DO NOT
START A NEW PROJECT.**

Your job is to:

1. **Study first.** Read the whole existing project and understand its architecture
   before changing anything. Read `README.md`, `PROJECT_AUDIT.md`, `AGENTS.md`, and any
   specification or note files in the repository. If an earlier specification is not
   available in your context, say so — do not pretend you reviewed it.
2. **Improve what is already there, in place.** Fix real errors. Add the features that
   are missing. Tighten the parts that leak information they should not show.
3. **Ground everything in the Ugandan school system** (see §4). This is the product's
   market; every academic default, label, and workflow must make sense to a Ugandan
   school.
4. **Prove it works.** Nothing may be called complete without being tested end to end.

Preserve, improve, extend — never replace.

---

## 2. PRESERVATION RULES (NON-NEGOTIABLE)

- Do not replace the application with a new starter project or new framework.
- Do not delete working pages, components, routes, or modules unnecessarily.
- Do not reset or recreate the data store (`.data/authoritative-store.json`). Back up the
  project and the store before substantial changes; never run destructive data operations
  without explicit authorization.
- Do not delete existing school, student, teacher, examination, attendance, or financial
  records.
- Do not replace real functionality with static demonstrations or hardcoded data.
- Do not change the technology stack without a demonstrated need.
- Do not disable, weaken, or bypass security checks to make a feature work.
- Do not add `@ts-ignore`, eslint-disable, or swallowed errors to make checks pass.
- Do not claim functionality is complete without verifying it.
- Use safe, incremental, reversible changes. If something already works, preserve it.

---

## 3. PROCESS

1. **Inspect** the existing repository and understand its architecture (domain engine,
   server store, offline client, pages, API routes, tests).
2. **Review** every available specification: this prompt, `README.md`,
   `PROJECT_AUDIT.md`, and any other SomaSchool prompt or document in the repository.
3. **Build a Master Requirements Checklist** with one row per individual requirement:
   Requirement ID · description · source spec · existing implementation location ·
   status · missing work · planned implementation · test/verification method · final
   verification result.
   Use these statuses: **VERIFIED WORKING · PARTIALLY IMPLEMENTED · MISSING · BROKEN ·
   NOT VERIFIED · BLOCKED**.
   A page or button existing is NOT proof: verify the whole workflow — UI, backend
   logic, data operation, authorization, and resulting data.
4. **Fix verified errors and bugs.**
5. **Implement missing features** within the existing architecture.
6. **Test** everything you touched (see §6) and fix any regressions you introduced.
7. **Report**: what was completed, what was tested with what results, and what remains.

Do not stop at the checklist — the goal is a more complete system, not an audit document.

---

## 4. UGANDAN SCHOOL SYSTEM (PRODUCT GROUNDING)

All academic structure, defaults, labels and reports must match how Ugandan schools
actually work.

### Education structure
- **Pre-primary / Nursery (PP)** — the class before Primary 1 (Baby Class / Nursery,
  sometimes PP1–PP2). It is a real class and must be selectable, listed, and reported
  like any other.
- **Primary (P.1 – P.7)** — 7 years, ends with the PLE (Primary Leaving Examination).
- **Ordinary Level (S.1 – S.4)** — 4 years, ends with the Uganda Certificate of
  Education (UCE/"O" level).
- **Advanced Level (S.5 – S.6)** — 2 years, ends with the Uganda Advanced Certificate of
  Education (UACE/"A" level).
- The generic path: Nursery → P.1–P.7 → S.1–S.4 → S.5–S.6. Schools may use different
  names (e.g. "Baby", "Middle", "Pre-Primary"); names are configurable data, never
  hardcoded.

### Calendar
- Three terms per year: **Term 1** (~Jan–Apr), **Term 2** (~May–Aug), **Term 3**
  (~Sep–Dec), each inside an academic year. Defaults should suggest these, schools can
  edit them.

### Grading (keep configurable per school)
- **PLE (primary):** aggregates per subject — Distinction (80–100), Credit (60–79),
  Pass (40–59), Fail (below 40).
- **O-level (UCE):** letter grades with points, e.g. A(1) … E(8), F9 = fail.
- **A-level (UACE):** A(1), B(2), C(3), D(4), E(5), O(6), F(7).
- Currency **UGX** (report in shillings, e.g. `250,000 UGX`), timezone
  **Africa/Kampala**, locale dates as used in Uganda.

### Roles / structure
- Typical staff: Owner, Headteacher, Director of Studies, Teachers, Bursar, Cashier,
  Secretary — these roles already exist; keep them.

---

## 5. FIX WHAT THE UI SHOWS IT SHOULDN'T

The app runs perfectly with no crashes, but **some screens display information that is
not meant for the user** — internal/technical values leaking where human-readable
information belongs. Example: in the **class** area the underlying variable allocation
is shown instead of what should be displayed (e.g. the time, or the class's proper
name).

Treat this as a system-wide class of bug, not a single instance:

- **Hunt every screen for leakage**: raw ids (`cls_…`, `sch_…`, `usr_…`), enum tokens
  (`status: "active"`, `kind: "lesson"`), numeric level codes, variable/field names,
  debug text, object dumps, or internal allocation values rendered as visible labels.
- **Class selectors, class cards, class lists, class dashboards and class reports must
  always show the class name** the school configured (including pre-primary classes)
  — never an id, level number, or internal value. The selection the user makes must be
  the record actually used; never display one class while operating on another.
- **Timetables and schedules must show times** (e.g. `08:00–08:40`), not internal
  values.
- Statuses shown to users must be friendly labels ("Present", "Published", "Pending
  sync"), not raw storage values.
- Keep technical detail behind a developer/debug affordance if needed — never in the
  primary UI.

Fix the cause at the rendering/label-mapping layer for all screens; do not hardcode a
one-off label that breaks when a school adds a new class or level.

---

## 6. MISSING FEATURES TO ADD (verify each against the code first)

Known gaps found in a preliminary study — confirm current state, then implement what is
still missing, inside the existing architecture:

1. **School badge/logo upload** — the `logoDataUrl` field exists and the header renders
   it, but Settings has no upload/preview/replace/remove UI. Add it (owner-only,
   validated image type/size, saved to the correct school, offline-aware status).
2. **Photographs on documents** — student photos and the school badge must appear on
   **report cards** and other printable documents, at a consistent size, preserving
   proportions, and never failing report generation when a photo is missing or broken.
3. **Student photographs** — the photo pipeline exists (`photo.set`/`photo.remove`);
   verify the full workflow: register with/without photo, preview, replace, remove,
   failure + retry without losing other form data, offline-pending state, profile and
   list display. Fix anything incomplete.
4. **Class data correctness** — class lists are currently shown in raw insertion order
   and `level` defaults collide (a pre-primary class and P.1 can both become level 1).
   Make class ordering deterministic and sensible (by education level order, then
   level/name), handle pre-primary explicitly as the level before P.1, and ensure every
   class dropdown, filter, default selection and report uses the correct record.
5. **Ugandan defaults** — pre-primary level, sensible P1–P7 / S1–S4 / S5–S6 class sets
   available for new schools, three-term calendar defaults, UGX/MoES grading presets —
   as configurable data, never hardcoded into screens.

Audit the rest of the checklist yourself: attendance, marks workflow, fees, reports,
timetable, branches/departments, offline queue, roles — implement anything specified
but missing.

---

## 7. TESTING (required before any claim of completion)

Run and report each command's real result:

```bash
npx tsc --noEmit        # typecheck
npm run lint            # eslint — 0 errors
npm test                # vitest unit suite
npm run build           # production build
node scripts/acceptance.mjs   # live HTTP checks (against a running server)
```

Then **exercise the changed features end to end in the browser**: the actual UI flow,
the data it writes, the authorization it enforces, and the data it reads back. For the
§5 leak fixes, verify on every affected screen that the user-visible label is correct
and no internal value is shown. Verify with a real pre-primary class, P.1–P.7, and an
O/A-level class that selection, filtering and reports all agree.

Report honestly: checks that failed or could not run are limitations, never passes.

---

## 8. FINAL REPORT

- Master Requirements Checklist with final statuses.
- What you changed and why (file by file).
- Test results actually executed.
- Remaining work / known limitations.
- Confirmation that all preservation rules were followed: no data lost, no security
  check disabled, no feature removed.
