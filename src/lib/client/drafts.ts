/**
 * Local drafts for in-progress work (attendance sheets, marks grids). They are
 * saved to IndexedDB on every change so the work survives a refresh or a
 * browser restart while offline, and are cleared once the real change has been
 * synchronized.
 */

import { defaultStorage, type KeyValueStorage } from "./storage";

export interface DraftEnvelope<T> {
  value: T;
  savedAt: string;
}

export async function loadDraft<T>(
  key: string,
  storage: KeyValueStorage = defaultStorage(),
): Promise<DraftEnvelope<T> | null> {
  const raw = await storage.getItem(`somaschool:draft:${key}`);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as DraftEnvelope<T>;
    if (!parsed || typeof parsed.savedAt !== "string") return null;
    return parsed;
  } catch {
    return null;
  }
}

export async function saveDraft(
  key: string,
  value: unknown,
  storage: KeyValueStorage = defaultStorage(),
): Promise<void> {
  const envelope: DraftEnvelope<unknown> = { value, savedAt: new Date().toISOString() };
  await storage.setItem(`somaschool:draft:${key}`, JSON.stringify(envelope));
}

export async function clearDraft(key: string, storage: KeyValueStorage = defaultStorage()): Promise<void> {
  await storage.removeItem(`somaschool:draft:${key}`);
}
