/**
 * Persistent offline mutation queue. Every change the user makes is stored
 * here first (with a client-generated id that doubles as the idempotency key),
 * then sent to POST /api/sync. The server applies mutations through the same
 * authorization engine regardless of whether they arrived online or offline,
 * so replaying the queue can never bypass a permission check.
 */

import { createId, nowIso } from "@/lib/domain/ids";
import type { SyncItemStatus } from "@/lib/domain/types";
import type { KeyValueStorage } from "./storage";

export interface QueuedMutation {
  id: string;
  type: string;
  payload: Record<string, unknown>;
  createdAt: string;
  status: SyncItemStatus;
  attempts: number;
  error?: string;
  warning?: string;
  requiresOnline?: boolean;
}

export interface MutationOutcome {
  id: string;
  ok: boolean;
  warning?: string;
  code?: string;
  message?: string;
  conflict?: boolean;
}

export const MAX_SYNC_ATTEMPTS = 5;

export class MutationQueue {
  private items: QueuedMutation[] = [];
  private loaded = false;

  constructor(
    private storage: KeyValueStorage,
    private key: string,
  ) {}

  async load() {
    if (this.loaded) return;
    const raw = await this.storage.getItem(this.key);
    try {
      this.items = raw ? (JSON.parse(raw) as QueuedMutation[]) : [];
    } catch {
      this.items = [];
    }
    this.loaded = true;
  }

  private async commit(next: QueuedMutation[]) {
    this.items = next;
    await this.storage.setItem(this.key, JSON.stringify(next));
  }

  list(): QueuedMutation[] {
    return this.items;
  }

  async enqueue(input: {
    type: string;
    payload: Record<string, unknown>;
    requiresOnline?: boolean;
  }): Promise<QueuedMutation> {
    await this.load();
    const item: QueuedMutation = {
      id: createId("mut"),
      type: input.type,
      payload: input.payload,
      createdAt: nowIso(),
      status: "pending",
      attempts: 0,
      requiresOnline: input.requiresOnline,
    };
    await this.commit([...this.items, item]);
    return item;
  }

  /** Items eligible to be sent right now. */
  sendable(retryFailed: boolean): QueuedMutation[] {
    return this.items.filter(
      (item) =>
        item.status === "pending" ||
        (retryFailed && item.status === "failed" && item.attempts < MAX_SYNC_ATTEMPTS),
    );
  }

  async markSyncing(ids: string[]) {
    const idSet = new Set(ids);
    await this.commit(
      this.items.map((item) => (idSet.has(item.id) ? { ...item, status: "syncing" as const } : item)),
    );
  }

  /** Items that were in-flight when the network died go back to pending. */
  async requeueSyncing() {
    await this.commit(
      this.items.map((item) => (item.status === "syncing" ? { ...item, status: "pending" as const } : item)),
    );
  }

  async applyOutcomes(outcomes: MutationOutcome[]) {
    const byId = new Map(outcomes.map((outcome) => [outcome.id, outcome]));
    const next = this.items.map((item) => {
      const outcome = byId.get(item.id);
      if (!outcome) {
        // Server did not report this mutation; leave it for a later attempt.
        return item.status === "syncing" ? { ...item, status: "pending" as const } : item;
      }
      if (outcome.ok) {
        return { ...item, status: "synced" as const, warning: outcome.warning, error: undefined };
      }
      if (outcome.conflict) {
        return { ...item, status: "conflict" as const, error: outcome.message ?? "This change conflicts with newer data." };
      }
      return {
        ...item,
        status: "failed" as const,
        attempts: item.attempts + 1,
        error: outcome.message ?? "The server rejected this change.",
      };
    });
    // Successful items leave the queue; failures stay visible for review.
    await this.commit(next.filter((item) => item.status !== "synced"));
  }

  /** Move failed/conflict items back to pending, optionally dropping the version check. */
  async retry(id?: string, options: { dropVersionCheck?: boolean } = {}) {
    await this.commit(
      this.items.map((item) => {
        if (id && item.id !== id) return item;
        if (item.status !== "failed" && item.status !== "conflict") return item;
        const payload = options.dropVersionCheck
          ? Object.fromEntries(
              Object.entries(item.payload).filter(
                ([key]) => key !== "expectedVersion" && key !== "expectedVersions",
              ),
            )
          : item.payload;
        return { ...item, status: "pending" as const, attempts: 0, error: undefined, payload };
      }),
    );
  }

  async discard(id: string) {
    await this.commit(this.items.filter((item) => item.id !== id));
  }
}
