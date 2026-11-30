import { Pool } from "pg";
import { afterAll, describe, expect, it } from "vitest";
import { createPostgresStore } from "./postgres-store";
import type { GlobalStore } from "./store-shape";

/**
 * Runs only against a real Postgres. Point DATABASE_URL (or
 * SOMASCHOOL_TEST_DATABASE_URL) at a throwaway database:
 *   DATABASE_URL=postgres://postgres@127.0.0.1:5544/somaschool npm test
 * Every test uses its own table, so an existing store is never touched.
 */
const url = process.env.SOMASCHOOL_TEST_DATABASE_URL ?? process.env.DATABASE_URL;
const table = `somaschool_test_${process.pid}_${Date.now().toString(36)}`;

const pools: Pool[] = [];
function pool() {
  const created = new Pool({ connectionString: url, max: 2 });
  pools.push(created);
  return created;
}

afterAll(async () => {
  if (url) await pool().query(`DROP TABLE IF EXISTS ${table}`).catch(() => undefined);
  await Promise.all(pools.map((item) => item.end().catch(() => undefined)));
});

describe.skipIf(!url)("Postgres store", () => {
  it("writes schools, users and sessions and reads them from another pool", async () => {
    const writer = createPostgresStore({ pool: pool(), table });
    const reader = createPostgresStore({ pool: pool(), table });

    await writer.withStore((store) => {
      store.users.push({
        id: "usr_1",
        email: "owner@school.example",
        fullName: "Owner One",
        passwordHash: "hash",
        createdAt: "2026-01-01T00:00:00.000Z",
      } as GlobalStore["users"][number]);
      store.sessions.push({
        token: "ses_1",
        userId: "usr_1",
        schoolId: "sch_1",
        createdAt: "2026-01-01T00:00:00.000Z",
      });
      store.schools["sch_1"] = { users: [] } as unknown as GlobalStore["schools"][string];
    });

    const seen = await reader.withStore((store) => ({
      users: store.users.map((user) => user.email),
      sessions: store.sessions.map((session) => session.token),
      schools: Object.keys(store.schools),
    }));

    expect(seen).toEqual({
      users: ["owner@school.example"],
      sessions: ["ses_1"],
      schools: ["sch_1"],
    });
  });

  it("fills collections a document was written without", async () => {
    const store = createPostgresStore({ pool: pool(), table: `${table}_shape` });
    await store.withStore((s) => {
      s.schools["sch_old"] = {} as GlobalStore["schools"][string];
    });
    const loaded = await store.withStore((s) => s.schools["sch_old"]);
    expect(Array.isArray(loaded.students)).toBe(true);
    expect(Array.isArray(loaded.memberships)).toBe(true);
    expect(Array.isArray(loaded.auditLogs)).toBe(true);
    await pool().query(`DROP TABLE IF EXISTS ${table}_shape`);
  });

  it("serializes concurrent read-modify-write across two store instances", async () => {
    const a = createPostgresStore({ pool: pool(), table });
    const b = createPostgresStore({ pool: pool(), table });
    const writes = 10;

    await Promise.all([
      ...Array.from({ length: writes }, (_, index) =>
        a.withStore((store) => {
          store.sessions.push({
            token: `ses_a_${index}`,
            userId: "usr_1",
            schoolId: "sch_1",
            createdAt: new Date().toISOString(),
          });
        }),
      ),
      ...Array.from({ length: writes }, (_, index) =>
        b.withStore((store) => {
          store.sessions.push({
            token: `ses_b_${index}`,
            userId: "usr_1",
            schoolId: "sch_1",
            createdAt: new Date().toISOString(),
          });
        }),
      ),
    ]);

    const tokens = await a.withStore((store) => store.sessions.map((session) => session.token));
    expect(tokens.filter((token) => token.startsWith("ses_a_")).length).toBe(writes);
    expect(tokens.filter((token) => token.startsWith("ses_b_")).length).toBe(writes);
  });

  it("deletes rows for records removed from the store", async () => {
    const store = createPostgresStore({ pool: pool(), table });
    await store.withStore((s) => {
      s.sessions = s.sessions.filter((session) => session.token !== "ses_1");
    });
    const sessions = await store.withStore((s) => s.sessions.map((session) => session.token));
    expect(sessions).not.toContain("ses_1");
    expect(sessions).toContain("ses_a_0");
    expect(await store.withStore((s) => s.users.length)).toBe(1);
  });
});
