# SomaSchool

Offline-first school management PWA for schools in Uganda. One installable app for
student records, academic structure, attendance, marks with an approval workflow
(draft → submitted → approved → published), fees in UGX, audit trail, reports and
role-based staff access — with an offline mutation queue that synchronizes safely
when connectivity returns.

Product name, logo, branding colour, currency and timezone are per-school
configuration, so the product can be rebranded and offered to multiple schools.

## Stack

- **Next.js 16** (App Router, Turbopack) + TypeScript + Tailwind CSS 4
- **Domain engine** (`src/lib/domain/`) — every mutation is validated and
  authorized server-side in one place, whether it arrives online or from the
  offline queue
- **Offline-first client** — IndexedDB-backed mutation queue and per-sheet drafts
  (`src/lib/client/`), HTTP sync through `POST /api/sync`
- **Storage** — Cloudflare D1 when running as a Worker, Postgres when
  `DATABASE_URL` is set, otherwise the JSON file at
  `.data/authoritative-store.json` (single process; see *Storage*)
- **PWA** — manifest, service worker, generated icons, `/offline` fallback

## Getting started

```bash
npm install
npm run dev
```

Open http://localhost:3000, sign up for an owner account, then either load
demonstration data (`POST /api/demo` as the owner, or the demo button) or create
staff accounts from the **Staff** page — each new account is shown a one-time
temporary password.

No API keys or external services are required for local development.

### Environment variables (optional, unconfigured)

| Variable | Effect when set |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Reported as the `supabase` backend; **not implemented or tested in this build** |
| `NEXT_PUBLIC_POWERSYNC_URL` | Reported as PowerSync configured; **not implemented or tested in this build** |
| `DATABASE_URL` | PostgreSQL connection string; switches the store from the JSON file to Postgres (see *Storage*) |

Without them the app runs on the file store + HTTP queue.

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Development server |
| `npm run build` | Production build (type-checks first) |
| `npm start` | Serve the production build |
| `npm test` | Vitest unit suite (engine security, finance idempotency, conflicts, reporting, offline queue) |
| `npm run lint` | ESLint (flat config, react-hooks rules) |
| `npm run db:import` | Copy `.data/authoritative-store.json` into the database in `DATABASE_URL` |
| `npx tsc --noEmit` | Typecheck |
| `node scripts/acceptance.mjs` | Live HTTP acceptance tests — run a server first, e.g. `npx next start -p 3001`, then `node scripts/acceptance.mjs` |

## Roles and permissions

Owner · Headteacher · Director of Studies · Teacher · Bursar · Cashier · Secretary.

Permissions are enforced **in the engine on the server**, not just in the UI:

- Teachers only record attendance/assessments for their assigned class + subject
  and only edit their own marks; approve/publish is DOS/owner only and requires a
  live connection.
- Cashiers cannot verify/reverse payments, configure fees or read the audit log;
  verification is bursar/owner only.
- Staff management and school settings are owner-only; deactivation requires a
  reason and cannot target yourself. Deactivated members can be **restored**
  (reactivated) or **removed** (reason required, only after deactivation) from
  the Staff page.
- Every mutation is scoped to the actor's school (`school_mismatch` otherwise)
  and every sensitive change is written to the audit log.

## Offline behaviour

1. Changes are written to the local queue first (client-generated id doubles as
   the idempotency key) and mirrored into IndexedDB drafts — they survive
   refreshes and browser restarts.
2. On reconnect, `POST /api/sync` replays pending mutations through the same
   engine; the server validates permissions and business rules every time.
3. Confirmed mutations leave the queue only after server acknowledgement;
   rejected ones stay visible with the server's message; stale-version writes
   become **conflicts** for review in *Audit* (retry keeps your change, or
   discard).
4. Replays are deduplicated (`Already processed`, payment idempotency keys and
   receipt references), so retries can never double-charge.

Sensitive steps (approve/publish results, verify payments, staff changes) are
marked *requires-online* and are never applied from a stale offline queue.

## Storage

Persistence sits behind one interface — `withStore` in
`src/lib/server/store.ts` — with two interchangeable backends:

| `DATABASE_URL` | Backend | Use |
| --- | --- | --- |
| unset | `.data/authoritative-store.json` | Local development, one process |
| set | Postgres (`somaschool_documents`, `somaschool_library_files`) | A Node server with more than one process |
| (D1 binding) | Cloudflare D1 (`somaschool_documents`, `somaschool_meta`) | The deployed Worker |

On Postgres every app process reads and writes the same database, and each
read-modify-write cycle takes a transaction-scoped advisory lock, so two servers
can never overwrite each other's changes. Digital Library files move into
Postgres as well, so any instance can serve an upload.

```bash
createdb somaschool
export DATABASE_URL=postgres://postgres:secret@localhost:5432/somaschool
npm run db:import   # copy .data/authoritative-store.json into Postgres
npm start
```

`db:import` is idempotent (documents are upserted by id) and refuses to touch a
database that already holds documents unless you pass `--overwrite`. Tables are
created on first use, so there is no separate migration step. Without
`DATABASE_URL` the app keeps using the JSON file exactly as before.

### Cloudflare Workers (D1 + R2)

The deployed build runs the same routes on `workerd` through the OpenNext
adapter, so the Node-only pieces are chosen at runtime instead of being imported
into the Worker bundle:

- Store: D1 (`DB` binding), still one row per record. D1 has no advisory locks,
  so each write is one atomic batch that bumps a version row only if it still
  matches the version that was read; a batch that loses the race is rolled back
  and retried.
- Digital Library files: R2 (`FILES` binding), behind the same
  permission-checked download route — the bucket is never public.
- Passwords: PBKDF2-SHA256 through Web Crypto (Workers has no `scrypt`). Hashes
  carry a `pbkdf2:<iterations>:<salt>:<key>` prefix; older `salt:hash` scrypt
  records are still verified on Node, where `scrypt` exists.

```bash
npx wrangler dev --config freebuff.wrangler.jsonc --port 8788   # local D1 + R2
```

Deployment runs through Freebuff Sites (`sites_prepare_next`, then
`sites_deploy`); `freebuff.wrangler.jsonc` and `freebuff.open-next.config.ts`
are generated and should not be edited by hand. On a fresh database the first
sign-up creates the owner account, and `POST /api/demo` as that owner loads the
demonstration records.

## Testing

```bash
npm test                          # unit tests (adds Postgres store tests when DATABASE_URL is set)
npx next start -p 3001 &          # fresh production build
node scripts/acceptance.mjs       # 52 HTTP checks: signup/login/logout,
                                  # teacher login with the temporary password,
                                  # forced password change + gate, permission
                                  # enforcement, idempotency, conflicts,
                                  # staff deactivate/reactivate, multi-school
                                  # isolation, logout button, PWA assets
```

In the browser, every page header has a **Sign out** button, and the account
menu offers **Change password**. Accounts created with a temporary password are
redirected to `/change-password` and must set their own password before any
dashboard renders.

## Limitations

- The JSON file store is **single-process**: with no `DATABASE_URL` two server
  processes race on `.data/authoritative-store.json`. Set `DATABASE_URL` for any
  multi-process deployment (see *Storage*).
- No email delivery: temporary passwords are shown once in the UI.
- CSV import/export works; XLSX (`exceljs` is installed) is not implemented.
- No login rate limiting yet.

See [PROJECT_AUDIT.md](./PROJECT_AUDIT.md) for the full audit: root causes,
fixes, test results and remaining risks.

## Troubleshooting

- **Port in use** — `npm run dev -- -p 3001` or `npx next start -p 3001`.
- **Reset development data** — stop the server and delete
  `.data/authoritative-store.json` (a `.bak-*` copy may exist next to it);
  sign up again to start clean.
- **A staff member cannot log in** — their membership may be deactivated
  (login is blocked by design); use **Restore** on the Staff page, or re-invite
  them, which issues a fresh temporary password they must replace at next
  sign-in. Check the email matches exactly — accounts cannot be edited after
  creation.
- **Redirected to "Change your password" after login** — that account still
  uses a temporary password; set a new one (at least 10 characters) to continue.
  Owners can issue a fresh temporary password by deactivating and re-inviting
  the member.
- **Queued change stuck** — *Audit → This device* shows pending/failed/conflicted
  mutations with the server's message, plus retry and discard actions.
