import { describe, expect, it } from "vitest";
import { clearDraft, loadDraft, saveDraft } from "./drafts";
import { MAX_SYNC_ATTEMPTS, MutationQueue } from "./queue";
import { memoryStorage } from "./storage";

const KEY = "somaschool:queue:test";

describe("mutation queue persistence", () => {
  it("persists enqueued mutations across instances (refresh or restart)", async () => {
    const storage = memoryStorage();
    const queue = new MutationQueue(storage, KEY);
    const item = await queue.enqueue({ type: "attendance.save", payload: { classId: "cls_1" } });
    expect(item.status).toBe("pending");

    const reopened = new MutationQueue(storage, KEY);
    await reopened.load();
    expect(reopened.list()).toHaveLength(1);
    expect(reopened.list()[0]).toMatchObject({
      id: item.id,
      type: "attendance.save",
      status: "pending",
      attempts: 0,
    });
  });

  it("recovers from corrupted storage instead of crashing", async () => {
    const storage = memoryStorage();
    await storage.setItem(KEY, "{not valid json");
    const queue = new MutationQueue(storage, KEY);
    await queue.load();
    expect(queue.list()).toEqual([]);
  });

  it("removes confirmed items but keeps failed and conflicted items visible", async () => {
    const storage = memoryStorage();
    const queue = new MutationQueue(storage, KEY);
    const ok = await queue.enqueue({ type: "attendance.save", payload: { a: 1 } });
    const conflicted = await queue.enqueue({ type: "marks.saveDraft", payload: { b: 2 } });
    const failed = await queue.enqueue({ type: "payment.record", payload: { c: 3 } });

    await queue.markSyncing([ok.id, conflicted.id, failed.id]);
    await queue.applyOutcomes([
      { id: ok.id, ok: true },
      { id: conflicted.id, ok: false, conflict: true, message: "Attendance conflict needs review." },
      { id: failed.id, ok: false, message: "You cannot record attendance." },
    ]);

    const byId = new Map(queue.list().map((item) => [item.id, item]));
    expect(byId.has(ok.id)).toBe(false);
    expect(byId.get(conflicted.id)?.status).toBe("conflict");
    expect(byId.get(conflicted.id)?.error).toBe("Attendance conflict needs review.");
    expect(byId.get(failed.id)?.status).toBe("failed");
    expect(byId.get(failed.id)?.attempts).toBe(1);
    expect(byId.get(failed.id)?.error).toBe("You cannot record attendance.");
  });

  it("requeues items that were in flight when the network dropped", async () => {
    const storage = memoryStorage();
    const queue = new MutationQueue(storage, KEY);
    const item = await queue.enqueue({ type: "attendance.save", payload: {} });
    await queue.markSyncing([item.id]);
    expect(queue.list()[0].status).toBe("syncing");

    await queue.requeueSyncing();
    expect(queue.list()[0].status).toBe("pending");

    // An outcome that never arrived also falls back to pending.
    await queue.markSyncing([item.id]);
    await queue.applyOutcomes([]);
    expect(queue.list()[0].status).toBe("pending");
  });

  it("sends pending items only, retrying failures up to the attempt cap", async () => {
    const storage = memoryStorage();
    const queue = new MutationQueue(storage, KEY);
    const pending = await queue.enqueue({ type: "attendance.save", payload: {} });
    const failing = await queue.enqueue({ type: "payment.record", payload: {} });

    await queue.markSyncing([failing.id]);
    await queue.applyOutcomes([{ id: failing.id, ok: false, message: "rejected" }]);

    expect(queue.sendable(false).map((item) => item.id)).toEqual([pending.id]);
    expect(queue.sendable(true).map((item) => item.id).sort()).toEqual([pending.id, failing.id].sort());

    for (let attempt = 1; attempt < MAX_SYNC_ATTEMPTS; attempt += 1) {
      await queue.applyOutcomes([{ id: failing.id, ok: false, message: "still failing" }]);
    }
    expect(queue.list().find((item) => item.id === failing.id)?.attempts).toBe(MAX_SYNC_ATTEMPTS);
    expect(queue.sendable(true).map((item) => item.id)).toEqual([pending.id]);

    // A manual retry resets the counter.
    await queue.retry(failing.id);
    expect(queue.list().find((item) => item.id === failing.id)).toMatchObject({ status: "pending", attempts: 0 });
    expect(queue.sendable(true).map((item) => item.id).sort()).toEqual([pending.id, failing.id].sort());
  });

  it("retry can drop the version check when the user keeps their change", async () => {
    const storage = memoryStorage();
    const queue = new MutationQueue(storage, KEY);
    const item = await queue.enqueue({
      type: "attendance.save",
      payload: { records: [{ studentId: "s1", status: "late" }], expectedVersions: { s1: 1 }, expectedVersion: 4 },
    });
    await queue.markSyncing([item.id]);
    await queue.applyOutcomes([{ id: item.id, ok: false, conflict: true, message: "Conflict needs review." }]);

    await queue.retry(item.id, { dropVersionCheck: true });
    const retried = queue.list()[0];
    expect(retried.status).toBe("pending");
    expect(retried.attempts).toBe(0);
    expect(retried.error).toBeUndefined();
    expect(retried.payload).toEqual({ records: [{ studentId: "s1", status: "late" }] });
  });

  it("retry without dropping the version check keeps the payload intact", async () => {
    const storage = memoryStorage();
    const queue = new MutationQueue(storage, KEY);
    const item = await queue.enqueue({ type: "marks.saveDraft", payload: { expectedVersions: { s1: 3 } } });
    await queue.markSyncing([item.id]);
    await queue.applyOutcomes([{ id: item.id, ok: false, conflict: true, message: "conflict" }]);

    await queue.retry(item.id);
    expect(queue.list()[0].payload).toEqual({ expectedVersions: { s1: 3 } });

    // Pending items are untouched by a global retry.
    await queue.enqueue({ type: "attendance.save", payload: { keep: true } });
    await queue.retry();
    expect(queue.list()[1].status).toBe("pending");
  });

  it("discards an item on request", async () => {
    const storage = memoryStorage();
    const queue = new MutationQueue(storage, KEY);
    const item = await queue.enqueue({ type: "payment.record", payload: {} });
    await queue.discard(item.id);
    expect(queue.list()).toEqual([]);

    const reopened = new MutationQueue(storage, KEY);
    await reopened.load();
    expect(reopened.list()).toEqual([]);
  });
});

describe("local drafts", () => {
  it("round-trips a draft and clears it after sync", async () => {
    const storage = memoryStorage();
    const key = "attendance:2026-06-01";
    await saveDraft(key, { records: [{ studentId: "s1", status: "present" }] }, storage);

    const loaded = await loadDraft<{ records: { studentId: string; status: string }[] }>(key, storage);
    expect(loaded?.value.records).toEqual([{ studentId: "s1", status: "present" }]);
    expect(typeof loaded?.savedAt).toBe("string");

    await clearDraft(key, storage);
    expect(await loadDraft(key, storage)).toBeNull();
  });

  it("returns null for corrupted draft data", async () => {
    const storage = memoryStorage();
    await storage.setItem("somaschool:draft:broken", "{not valid json");
    expect(await loadDraft("broken", storage)).toBeNull();
  });
});
