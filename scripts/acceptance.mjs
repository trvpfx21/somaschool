/**
 * Live HTTP acceptance tests for SomaSchool.
 *
 * Run the production server first:  npx next start -p 3001
 * Then:                             node scripts/acceptance.mjs
 *
 * Covers the required authentication acceptance flow end to end over real
 * HTTP (signup → role assignment → logout → login → dashboard → refresh →
 * unauthorized rejection), server-side permission enforcement through the
 * sync endpoint, duplicate-mutation idempotency, conflict handling, the
 * multi-school account regression that broke login, and the PWA assets.
 */

const BASE = process.env.BASE_URL ?? "http://localhost:3001";
const STAMP = Date.now().toString(36);

let passed = 0;
let failed = 0;

function check(name, condition, extra = "") {
  if (condition) {
    passed += 1;
    console.log(`  ok  - ${name}`);
  } else {
    failed += 1;
    console.log(`  FAIL- ${name}${extra ? `  [${extra}]` : ""}`);
  }
}

class Client {
  constructor(label) {
    this.label = label;
    this.cookies = new Map();
  }

  cookieHeader() {
    return [...this.cookies.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
  }

  captureCookies(res) {
    const setCookies = typeof res.headers.getSetCookie === "function" ? res.headers.getSetCookie() : [];
    for (const raw of setCookies) {
      const [pair] = raw.split(";");
      const idx = pair.indexOf("=");
      const name = pair.slice(0, idx).trim();
      const value = pair.slice(idx + 1).trim();
      if (!value) this.cookies.delete(name);
      else this.cookies.set(name, value);
    }
  }

  async request(path, { method = "GET", body, redirect } = {}) {
    const headers = {};
    const cookie = this.cookieHeader();
    if (cookie) headers.cookie = cookie;
    if (body !== undefined) headers["content-type"] = "application/json";
    const res = await fetch(BASE + path, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      redirect,
    });
    this.captureCookies(res);
    const text = await res.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      /* HTML or non-JSON */
    }
    return { status: res.status, json, text, headers: res.headers };
  }
}

function mutation(client, type, payload, extra = {}) {
  return {
    id: `mut_${Math.random().toString(36).slice(2)}_${Date.now()}`,
    schoolId: "server-assigned",
    actorUserId: "server-assigned",
    type,
    payload,
    createdAt: new Date().toISOString(),
    status: "pending",
    ...extra,
  };
}

async function sync(client, mutations) {
  return client.request("/api/sync", { method: "POST", body: { mutations } });
}

const OWNER_EMAIL = `accept.owner.${STAMP}@somaschool.test`;
const TEACHER_EMAIL = `accept.teacher.${STAMP}@somaschool.test`;
const OTHER_EMAIL = `accept.owner2.${STAMP}@somaschool.test`;
const OWNER_PASSWORD = "OwnerPass2026!";
const OTHER_PASSWORD = "OtherPass2026!";
const TEACHER_NEW_PASSWORD = "TeacherNewPass2026!";

const owner = new Client("ownerA");
const ownerFresh = new Client("ownerA-fresh");
const teacher = new Client("teacher");
const otherOwner = new Client("ownerB");

console.log(`\nSomaSchool acceptance run against ${BASE}\n`);

/* ── 1. Unauthenticated access ─────────────────────────────────────────── */
console.log("Unauthenticated access");
{
  const res = await owner.request("/api/state");
  check("GET /api/state without session is 401", res.status === 401, `got ${res.status}`);

  const dash = await fetch(`${BASE}/dashboard`, { redirect: "manual" });
  check(
    "GET /dashboard without session redirects to /login",
    dash.status === 307 && (dash.headers.get("location") ?? "").includes("/login"),
    `got ${dash.status}`,
  );

  const weak = await owner.request("/api/auth/signup", {
    method: "POST",
    body: {
      email: `weak.${STAMP}@somaschool.test`,
      password: "short",
      fullName: "Weak",
      schoolName: "Weak School",
    },
  });
  check("signup rejects short passwords with 400", weak.status === 400, `got ${weak.status}`);

  const wrong = await owner.request("/api/auth/login", {
    method: "POST",
    body: { email: OWNER_EMAIL, password: "definitely-wrong" },
  });
  check("login with unknown account is 401", wrong.status === 401, `got ${wrong.status}`);
}

/* ── 2. Registration, session, dashboard, logout ───────────────────────── */
console.log("Owner registration and session");
{
  const signup = await owner.request("/api/auth/signup", {
    method: "POST",
    body: {
      email: OWNER_EMAIL,
      password: OWNER_PASSWORD,
      fullName: "Acceptance Owner",
      schoolName: "Acceptance Primary",
    },
  });
  check("signup creates the owner account", signup.status === 200 && signup.json?.ok === true, JSON.stringify(signup.json));

  const state = await owner.request("/api/state");
  check("signed-in owner reads /api/state", state.status === 200, `got ${state.status}`);
  check("state reports the owner role", state.json?.actor?.role === "owner");
  check("state shows the new school", state.json?.school?.name === "Acceptance Primary");

  const wrong = await ownerFresh.request("/api/auth/login", {
    method: "POST",
    body: { email: OWNER_EMAIL, password: "wrong-password-123" },
  });
  check("login with a wrong password is 401", wrong.status === 401, `got ${wrong.status}`);

  const login = await ownerFresh.request("/api/auth/login", {
    method: "POST",
    body: { email: OWNER_EMAIL, password: OWNER_PASSWORD },
  });
  check("login with correct credentials succeeds", login.status === 200 && login.json?.ok === true);

  const refresh = await ownerFresh.request("/api/state");
  check("session survives a fresh client (page refresh)", refresh.status === 200 && refresh.json?.actor?.email === OWNER_EMAIL);

  const dash = await owner.request("/dashboard", { redirect: "manual" });
  check("GET /dashboard with a session renders 200 HTML (no redirect)", dash.status === 200 && dash.text.includes("<html"), `got ${dash.status} -> ${dash.headers.get("location")}`);
  check("every dashboard exposes a visible Sign out button", dash.text.includes('aria-label="Sign out"'));

  // Owner-only demo data (seeds classes, students, subjects).
  const demo = await owner.request("/api/demo", { method: "POST" });
  check("owner loads demonstration data", demo.status === 200 && demo.json?.ok === true, JSON.stringify(demo.json)?.slice(0, 120));
}

/* ── 3. Staff creation → teacher login (the reported bug) ──────────────── */
console.log("Staff account creation and teacher login");
let teacherTempPassword = null;
let stateA = null;
{
  const invite = await owner.request("/api/staff", {
    method: "POST",
    body: { email: TEACHER_EMAIL, fullName: "Acceptance Teacher", role: "teacher" },
  });
  check("owner creates a teacher account", invite.status === 200 && invite.json?.ok === true, JSON.stringify(invite.json));
  teacherTempPassword = invite.json?.temporaryPassword;
  check("a one-time temporary password is returned", typeof teacherTempPassword === "string" && teacherTempPassword.length > 8);

  const login = await teacher.request("/api/auth/login", {
    method: "POST",
    body: { email: TEACHER_EMAIL, password: teacherTempPassword },
  });
  check("NEW TEACHER LOGS IN WITH THE SHOWN TEMPORARY PASSWORD", login.status === 200 && login.json?.ok === true, `got ${login.status}`);

  const state = await teacher.request("/api/state");
  check("teacher session resolves the teacher role", state.status === 200 && state.json?.actor?.role === "teacher");
  check("teacher state contains no audit logs", Array.isArray(state.json?.auditLogs) && state.json.auditLogs.length === 0);

  // Forced password-change gate for temporary passwords.
  const gate = await teacher.request("/dashboard", { redirect: "manual" });
  check(
    "teacher with a temporary password is redirected to /change-password",
    gate.status === 307 && (gate.headers.get("location") ?? "").includes("/change-password"),
    `got ${gate.status} -> ${gate.headers.get("location")}`,
  );

  const badCurrent = await teacher.request("/api/auth/change-password", {
    method: "POST",
    body: { currentPassword: "not-the-password", newPassword: TEACHER_NEW_PASSWORD },
  });
  check("password change rejects a wrong current password", badCurrent.status === 400, `got ${badCurrent.status}`);

  const shortPassword = await teacher.request("/api/auth/change-password", {
    method: "POST",
    body: { currentPassword: teacherTempPassword, newPassword: "short" },
  });
  check("password change rejects short new passwords", shortPassword.status === 400, `got ${shortPassword.status}`);

  const changed = await teacher.request("/api/auth/change-password", {
    method: "POST",
    body: { currentPassword: teacherTempPassword, newPassword: TEACHER_NEW_PASSWORD },
  });
  check("teacher replaces the temporary password", changed.status === 200 && changed.json?.ok === true, JSON.stringify(changed.json));

  const afterChange = await teacher.request("/dashboard", { redirect: "manual" });
  check("after changing the password the dashboard renders", afterChange.status === 200, `got ${afterChange.status}`);

  const ownerState = await owner.request("/api/state");
  stateA = ownerState.json;
}

/* ── 4. Server-side permission enforcement via sync ────────────────────── */
console.log("Server-side permissions over /api/sync");
{
  const p7 = stateA.classes.find((c) => c.name === "P.7");
  const math = stateA.subjects.find((s) => s.code === "MATH");
  const year = stateA.school.academicYearId;
  const teacherUser = stateA.users.find((u) => u.email === TEACHER_EMAIL);
  check("demo data seeded classes and subjects", Boolean(p7 && math));

  // Teacher has no assignment yet → attendance must be denied.
  const student1 = stateA.students[0]?.id;
  const early = await sync(teacher, [
    mutation(teacher, "attendance.save", {
      classId: p7.id,
      date: "2026-06-01",
      records: [{ studentId: student1, status: "present" }],
    }),
  ]);
  check(
    "teacher without an assignment is denied attendance",
    early.json?.outcomes?.[0]?.ok === false && early.json.outcomes[0].code === "forbidden",
    JSON.stringify(early.json?.outcomes?.[0]),
  );

  // Owner grants the assignment (owner may configure academics).
  const assign = await sync(owner, [
    mutation(owner, "academic.upsert", {
      kind: "assignment",
      teacherUserId: teacherUser.id,
      classId: p7.id,
      subjectId: math.id,
      academicYearId: year,
    }),
  ]);
  check("owner assigns the teacher to P.7 Mathematics", assign.json?.outcomes?.[0]?.ok === true, JSON.stringify(assign.json?.outcomes?.[0]));

  // Now attendance is allowed.
  const mut = mutation(teacher, "attendance.save", {
    classId: p7.id,
    date: "2026-06-01",
    records: [{ studentId: student1, status: "present" }],
  });
  const save = await sync(teacher, [mut]);
  check("assigned teacher records attendance", save.json?.outcomes?.[0]?.ok === true, JSON.stringify(save.json?.outcomes?.[0]));

  // Idempotency: replaying the same mutation id changes nothing.
  const replay = await sync(teacher, [mut]);
  check(
    "replaying the same mutation id is ignored as already processed",
    replay.json?.outcomes?.[0]?.ok === true && replay.json.outcomes[0].warning === "Already processed",
    JSON.stringify(replay.json?.outcomes?.[0]),
  );

  // A teacher must never gain staff privileges through the API.
  const priv = await sync(teacher, [
    mutation(teacher, "staff.invite", {
      email: `sneaky.${STAMP}@somaschool.test`,
      role: "owner",
      passwordHash: "00:00",
    }),
  ]);
  check(
    "teacher-invoked staff.invite is rejected server-side",
    priv.json?.outcomes?.[0]?.ok === false && priv.json.outcomes[0].code === "forbidden",
    JSON.stringify(priv.json?.outcomes?.[0]),
  );

  // Conflicting write: the record was created above at version 1.
  const conflictMut = mutation(teacher, "attendance.save", {
    classId: p7.id,
    date: "2026-06-01",
    records: [{ studentId: student1, status: "late" }],
    expectedVersions: { [student1]: 999 },
  });
  const conflict = await sync(teacher, [conflictMut]);
  check(
    "stale-version write returns a conflict outcome",
    conflict.json?.outcomes?.[0]?.ok === false && conflict.json.outcomes[0].conflict === true,
    JSON.stringify(conflict.json?.outcomes?.[0]),
  );

  const afterConflict = await owner.request("/api/state");
  check("the conflict is persisted for review", (afterConflict.json?.conflicts?.length ?? 0) >= 1);

  const resolve = await sync(owner, [
    mutation(owner, "conflict.resolve", {
      conflictId: afterConflict.json.conflicts[0].id,
      note: "Local edit kept after review",
    }),
  ]);
  check("owner resolves the conflict", resolve.json?.outcomes?.[0]?.ok === true, JSON.stringify(resolve.json?.outcomes?.[0]));

  const afterResolve = await owner.request("/api/state");
  check("resolved conflicts leave the active review queue", (afterResolve.json?.conflicts?.length ?? 0) === 0);
}

/* ── 5. Deactivation blocks login ──────────────────────────────────────── */
console.log("Deactivation and session revocation");
{
  const ownerState = (await owner.request("/api/state")).json;
  const teacherUser = ownerState.users.find((u) => u.email === TEACHER_EMAIL);
  const membership = ownerState.memberships.find((m) => m.userId === teacherUser.id && m.active);

  const deactivate = await sync(owner, [
    mutation(owner, "staff.deactivate", { membershipId: membership.id, reason: "Acceptance test cleanup" }),
  ]);
  check("owner deactivates the teacher with a reason", deactivate.json?.outcomes?.[0]?.ok === true, JSON.stringify(deactivate.json?.outcomes?.[0]));

  const blocked = await teacher.request("/api/state");
  check("active sessions lose access immediately after deactivation", blocked.status === 401, `got ${blocked.status}`);

  const relogin = await new Client("teacher-relogin").request("/api/auth/login", {
    method: "POST",
    body: { email: TEACHER_EMAIL, password: TEACHER_NEW_PASSWORD },
  });
  check("deactivated teacher cannot log in again", relogin.status === 401, `got ${relogin.status}`);

  const reactivate = await sync(owner, [mutation(owner, "staff.reactivate", { membershipId: membership.id })]);
  check("owner reactivates the account", reactivate.json?.outcomes?.[0]?.ok === true, JSON.stringify(reactivate.json?.outcomes?.[0]));

  const back = await new Client("teacher-reactivated").request("/api/auth/login", {
    method: "POST",
    body: { email: TEACHER_EMAIL, password: TEACHER_NEW_PASSWORD },
  });
  check("reactivated teacher can log in again", back.status === 200 && back.json?.ok === true, `got ${back.status}`);
}

/* ── 6. Multi-school account isolation (the store.users regression) ────── */
console.log("Multi-school accounts");
{
  const signupB = await otherOwner.request("/api/auth/signup", {
    method: "POST",
    body: {
      email: OTHER_EMAIL,
      password: OTHER_PASSWORD,
      fullName: "Second School Owner",
      schoolName: "Second Primary",
    },
  });
  check("second school owner registers", signupB.status === 200 && signupB.json?.ok === true, JSON.stringify(signupB.json));

  // Owner A invites the owner of school B — the account must be reused,
  // not duplicated, and B's password must stay intact.
  const invite = await owner.request("/api/staff", {
    method: "POST",
    body: { email: OTHER_EMAIL, fullName: "Second School Owner", role: "teacher" },
  });
  check("existing account is reused across schools (no duplicate)", invite.status === 200 && invite.json?.ok === true, JSON.stringify(invite.json));
  check("no new temporary password for an existing account", invite.json?.temporaryPassword === null);

  const ownerAState = (await owner.request("/api/state")).json;
  check("school A now lists the shared account", ownerAState.users.some((u) => u.email === OTHER_EMAIL));

  const reloginB = await new Client("ownerB-relogin").request("/api/auth/login", {
    method: "POST",
    body: { email: OTHER_EMAIL, password: OTHER_PASSWORD },
  });
  check("SCHOOL B OWNER STILL LOGS IN AFTER AN INVITE INTO SCHOOL A", reloginB.status === 200 && reloginB.json?.ok === true, `got ${reloginB.status}`);

  const stateB = await otherOwner.request("/api/state");
  check("school B session stays bound to school B", stateB.json?.school?.name === "Second Primary");
  check("school B sees no school A records", stateB.json?.students?.length === 0 && stateB.json?.memberships?.every((m) => m.role === "owner"));
}

/* ── 7. Logout ─────────────────────────────────────────────────────────── */
console.log("Logout");
{
  const out = await owner.request("/api/auth/logout", { method: "POST" });
  check("logout succeeds", out.status === 200, `got ${out.status}`);
  const after = await owner.request("/api/state");
  check("protected API rejects the session after logout", after.status === 401, `got ${after.status}`);
}

/* ── 8. PWA assets ─────────────────────────────────────────────────────── */
console.log("PWA assets");
{
  const manifest = await fetch(`${BASE}/manifest.webmanifest`);
  check("manifest.webmanifest serves", manifest.status === 200 && (manifest.headers.get("content-type") ?? "").includes("manifest"), `${manifest.status} ${manifest.headers.get("content-type")}`);

  const sw = await fetch(`${BASE}/sw.js`);
  check("service worker serves", sw.status === 200 && (sw.headers.get("content-type") ?? "").includes("javascript"), `${sw.status}`);

  const icon = await fetch(`${BASE}/icons/icon-512.png`);
  check("app icon serves as PNG", icon.status === 200 && (icon.headers.get("content-type") ?? "").includes("image/png"), `${icon.status}`);

  const offline = await fetch(`${BASE}/offline`);
  check("offline fallback page serves", offline.status === 200, `got ${offline.status}`);
}

console.log(`\nResult: ${passed} passed, ${failed} failed\n`);
process.exit(failed ? 1 : 0);
