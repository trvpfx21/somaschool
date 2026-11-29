"use client";

/**
 * React bindings for the AppStore. The provider restores the cached snapshot,
 * keeps synchronization running in the background and exposes enqueue/flush/
 * retry to the feature pages through hooks.
 */

import {
  createContext,
  useContext,
  useCallback,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { filterStateToBranch } from "@/lib/domain/branch-view";
import type { Actor } from "@/lib/domain/types";
import type { ClientState } from "@/lib/server/public-state";
import { AppStore, type AppSnapshot, type EnqueueInput, type SyncView } from "./store";

interface AppContextValue {
  actor: Actor;
  state: ClientState | null;
  sync: SyncView;
  loading: boolean;
  /** The whole authorized school, ignoring the branch switcher. Only for
   * computing things that must be globally consistent (like the next
   * registration number) — screens must render `state`. */
  rawState: ClientState | null;
  /** `null` = the whole school; otherwise the branch the user switched to. */
  branchFilter: string | null;
  setBranchFilter: (branchId: string | null) => void;
  enqueue: (input: EnqueueInput) => Promise<Awaited<ReturnType<AppStore["enqueue"]>>>;
  flush: (force?: boolean) => Promise<void>;
  refresh: () => Promise<ClientState | null>;
  retry: (id?: string, options?: { dropVersionCheck?: boolean }) => Promise<void>;
  discardQueued: (id: string) => Promise<void>;
  togglePause: () => Promise<void>;
}

const AppContext = createContext<AppContextValue | null>(null);

function branchStorageKey(userId: string) {
  return `somaschool:branch-filter:${userId}`;
}

export function AppProvider({ actor, children }: { actor: Actor; children: ReactNode }) {
  // Lazy state initialisation: the store is created once per provider mount
  // without touching a ref during render.
  const [store] = useState(() => new AppStore(actor));
  const snapshot = useSyncExternalStore<AppSnapshot>(store.subscribe, store.getSnapshot, store.getSnapshot);
  const [loading, setLoading] = useState(true);
  // Always `null` during SSR so server and client markup match; the remembered
  // choice is restored after hydration and validated against the branches the
  // server actually sent.
  const [branchFilter, setBranchFilterState] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    void (async () => {
      await store.init();
      if (!alive) return;
      // Restore the remembered branch *after* hydration, and only if the
      // server still lists it as one this actor may open.
      const remembered = window.localStorage.getItem(branchStorageKey(actor.userId));
      if (remembered) {
        const current = store.getSnapshot().state;
        if (current?.branches.some((item) => item.id === remembered)) setBranchFilterState(remembered);
        else window.localStorage.removeItem(branchStorageKey(actor.userId));
      }
      setLoading(false);
    })();
    return () => {
      alive = false;
      store.stop();
    };
  }, [store, actor.userId]);

  const serverState = snapshot.state;
  // Derived, never stored: a remembered branch the server no longer offers
  // simply falls back to the school-wide view.
  const effectiveBranchFilter =
    branchFilter && serverState?.branches.some((item) => item.id === branchFilter) ? branchFilter : null;

  const setBranchFilter = useCallback(
    (next: string | null) => {
      setBranchFilterState(next);
      if (typeof window === "undefined") return;
      if (next) window.localStorage.setItem(branchStorageKey(actor.userId), next);
      else window.localStorage.removeItem(branchStorageKey(actor.userId));
    },
    [actor.userId],
  );

  const value = useMemo<AppContextValue>(
    () => ({
      actor,
      state: serverState ? filterStateToBranch(serverState, effectiveBranchFilter) : null,
      rawState: serverState,
      sync: snapshot.sync,
      loading,
      branchFilter: effectiveBranchFilter,
      setBranchFilter,
      enqueue: (input) => store.enqueue(input),
      flush: (force) => store.flush(force),
      refresh: () => store.refresh(),
      retry: (id, options) => store.retry(id, options),
      discardQueued: (id) => store.discard(id),
      togglePause: () => store.togglePause(),
    }),
    [actor, serverState, snapshot, loading, effectiveBranchFilter, setBranchFilter, store],
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppContextValue {
  const context = useContext(AppContext);
  if (!context) throw new Error("useApp must be used inside <AppProvider>");
  return context;
}
