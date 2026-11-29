/**
 * Client-side application store. Holds the last known server snapshot (fetched
 * or restored from IndexedDB for offline starts) plus the synchronization
 * lifecycle: online/offline detection, flushing the mutation queue, retry and
 * pause. Exposed to React through useSyncExternalStore.
 */

import type { Actor } from "@/lib/domain/types";
import type { ClientState } from "@/lib/server/public-state";
import { MutationQueue, type MutationOutcome, type QueuedMutation } from "./queue";
import { defaultStorage, type KeyValueStorage } from "./storage";

export interface SyncView {
  /** `null` until the browser reports its status after hydration, so the
   * server and the first client render agree (no hydration mismatch). */
  online: boolean | null;
  paused: boolean;
  syncing: boolean;
  pending: number;
  failed: number;
  conflicts: number;
  syncedRecent: number;
  lastSyncedAt: string | null;
  error: string | null;
  items: QueuedMutation[];
}

export interface AppSnapshot {
  state: ClientState | null;
  sync: SyncView;
}

export interface EnqueueInput {
  type: string;
  payload: Record<string, unknown>;
  requiresOnline?: boolean;
}

const FLUSH_INTERVAL_MS = 20_000;

export class AppStore {
  private listeners = new Set<() => void>();
  private state: ClientState | null = null;
  private queue: MutationQueue;
  private flushing = false;
  private started = false;
  private timer: ReturnType<typeof setInterval> | null = null;
  private syncedRecent = 0;
  private lastSyncedAt: string | null = null;
  private error: string | null = null;
  private paused = false;
  private online: boolean | null = null;
  private syncing = false;
  private snapshot: AppSnapshot;

  constructor(
    private actor: Actor,
    private storage: KeyValueStorage = defaultStorage(),
  ) {
    this.queue = new MutationQueue(storage, `somaschool:queue:${actor.userId}`);
    this.snapshot = { state: null, sync: this.currentSync() };
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): AppSnapshot => this.snapshot;

  private currentSync(): SyncView {
    const items = this.queue.list();
    return {
      online: this.online,
      paused: this.paused,
      syncing: this.syncing,
      pending: items.filter((item) => item.status === "pending" || item.status === "syncing").length,
      failed: items.filter((item) => item.status === "failed").length,
      conflicts: items.filter((item) => item.status === "conflict").length,
      syncedRecent: this.syncedRecent,
      lastSyncedAt: this.lastSyncedAt,
      error: this.error,
      items,
    };
  }

  private notify() {
    this.snapshot = { state: this.state, sync: this.currentSync() };
    for (const listener of this.listeners) listener();
  }

  private snapshotKey(schoolId: string) {
    // Versioned so snapshots cached by older builds (before a feature added a
    // collection like `branches`) are ignored instead of restored into code
    // that assumes today's shape. Bump when ClientState gains a collection.
    return `somaschool:snapshot:v3:${schoolId}:${this.actor.userId}`;
  }

  /** Boot: restore the cached snapshot for an instant (possibly offline) start, then refresh. */
  async init() {
    await this.queue.load();
    if (!this.state) {
      const key = this.snapshotKey(this.actor.schoolId);
      const cached = await this.storage.getItem(key);
      if (cached) {
        try {
          const parsed = JSON.parse(cached) as ClientState;
          // A snapshot missing whole collections cannot be rendered by the
          // feature screens; discard it rather than crash on it. refresh()
          // below replaces it, and staying cache-less is the designed
          // "waiting for first sync" path.
          if (parsed && typeof parsed.school?.id === "string" && Array.isArray(parsed.branches)) {
            this.state = parsed;
            this.notify();
          } else {
            await this.storage.removeItem(key);
          }
        } catch {
          // ignore an unreadable cache
        }
      }
    }
    await this.refresh();
    this.start();
  }

  start() {
    if (this.started || typeof window === "undefined") return;
    this.started = true;
    if (this.online === null) {
      this.online = navigator.onLine;
      this.notify();
    }
    window.addEventListener("online", this.handleOnline);
    window.addEventListener("offline", this.handleOffline);
    document.addEventListener("visibilitychange", this.handleVisible);
    this.timer = setInterval(() => {
      void this.flush();
    }, FLUSH_INTERVAL_MS);
  }

  stop() {
    if (!this.started || typeof window === "undefined") return;
    this.started = false;
    window.removeEventListener("online", this.handleOnline);
    window.removeEventListener("offline", this.handleOffline);
    document.removeEventListener("visibilitychange", this.handleVisible);
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  private handleOnline = () => {
    this.online = true;
    this.notify();
    void this.flush(true);
  };

  private handleOffline = () => {
    this.online = false;
    this.notify();
  };

  private handleVisible = () => {
    if (document.visibilityState === "visible") void this.flush();
  };

  private markReachable(reachable: boolean) {
    this.online = reachable;
  }

  async refresh(): Promise<ClientState | null> {
    try {
      const response = await fetch("/api/state", { headers: { accept: "application/json" } });
      if (response.status === 401) {
        this.error = "Your session ended. Sign in again to synchronize.";
        this.notify();
        return null;
      }
      if (!response.ok) throw new Error(`State request failed (${response.status})`);
      const data = (await response.json()) as ClientState;
      this.state = data;
      this.error = null;
      this.markReachable(true);
      await this.storage.setItem(this.snapshotKey(data.school.id), JSON.stringify(data));
      this.notify();
      return data;
    } catch {
      this.markReachable(typeof navigator === "undefined" ? false : navigator.onLine);
      this.error = "Working from the local copy — the server is unreachable.";
      this.notify();
      return null;
    }
  }

  async enqueue(input: EnqueueInput): Promise<QueuedMutation> {
    const item = await this.queue.enqueue(input);
    this.notify();
    void this.flush();
    return item;
  }

  async flush(force = false): Promise<void> {
    if (this.flushing) return;
    if (this.paused && !force) return;
    const sendable = this.queue.sendable(force && this.online === true);
    if (!sendable.length) return;
    if (!this.online) return;
    this.flushing = true;
    this.syncing = true;
    this.error = null;
    await this.queue.markSyncing(sendable.map((item) => item.id));
    this.notify();
    try {
      const response = await fetch("/api/sync", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          mutations: sendable.map((item) => ({
            id: item.id,
            type: item.type,
            payload: item.payload,
            createdAt: item.createdAt,
            schoolId: this.actor.schoolId,
            actorUserId: this.actor.userId,
            status: "syncing" as const,
            requiresOnline: item.requiresOnline,
          })),
        }),
      });
      if (response.status === 401) {
        this.error = "Your session ended. Sign in again to synchronize.";
        await this.queue.requeueSyncing();
        this.markReachable(true);
        return;
      }
      if (!response.ok) throw new Error(`Synchronization failed (${response.status}).`);
      const data = (await response.json()) as { outcomes: MutationOutcome[]; state: ClientState };
      await this.queue.applyOutcomes(data.outcomes);
      this.syncedRecent += data.outcomes.filter((item) => item.ok).length;
      this.lastSyncedAt = new Date().toISOString();
      this.state = data.state;
      await this.storage.setItem(this.snapshotKey(data.state.school.id), JSON.stringify(data.state));
      this.error = null;
      this.markReachable(true);
    } catch (error) {
      await this.queue.requeueSyncing();
      this.markReachable(typeof navigator === "undefined" ? false : navigator.onLine);
      this.error = error instanceof Error ? error.message : "Synchronization failed.";
    } finally {
      this.syncing = false;
      this.flushing = false;
      this.notify();
    }
  }

  /** Retry failed items; conflict items are retried without the version check when asked. */
  async retry(id?: string, options: { dropVersionCheck?: boolean } = {}): Promise<void> {
    await this.queue.retry(id, options);
    this.notify();
    await this.flush(true);
  }

  async discard(id: string): Promise<void> {
    await this.queue.discard(id);
    this.notify();
  }

  async togglePause(): Promise<void> {
    this.paused = !this.paused;
    this.notify();
    if (!this.paused) await this.flush(true);
  }
}
