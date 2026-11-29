/**
 * Pluggable key/value storage used for the offline cache, mutation queue and
 * local drafts. IndexedDB in the browser (survives refreshes and restarts),
 * an in-memory fallback for tests and non-browser environments.
 */

export interface KeyValueStorage {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}

export function memoryStorage(): KeyValueStorage {
  const map = new Map<string, string>();
  return {
    async getItem(key) {
      return map.has(key) ? (map.get(key) as string) : null;
    },
    async setItem(key, value) {
      map.set(key, value);
    },
    async removeItem(key) {
      map.delete(key);
    },
  };
}

export function createIndexedDbStorage(dbName = "somaschool", storeName = "kv"): KeyValueStorage {
  let dbPromise: Promise<IDBDatabase> | null = null;
  const open = () => {
    if (!dbPromise) {
      dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open(dbName, 1);
        request.onupgradeneeded = () => {
          if (!request.result.objectStoreNames.contains(storeName)) {
            request.result.createObjectStore(storeName);
          }
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
    }
    return dbPromise;
  };
  const run = async <T>(mode: IDBTransactionMode, fn: (store: IDBObjectStore) => IDBRequest): Promise<T> => {
    const db = await open();
    return new Promise<T>((resolve, reject) => {
      const tx = db.transaction(storeName, mode);
      const request = fn(tx.objectStore(storeName));
      request.onsuccess = () => resolve(request.result as T);
      request.onerror = () => reject(request.error);
    });
  };
  return {
    async getItem(key) {
      try {
        const value = await run<unknown>("readonly", (store) => store.get(key));
        return typeof value === "string" ? value : null;
      } catch {
        return null;
      }
    },
    async setItem(key, value) {
      await run("readwrite", (store) => store.put(value, key));
    },
    async removeItem(key) {
      await run("readwrite", (store) => store.delete(key));
    },
  };
}

let shared: KeyValueStorage | null = null;

export function defaultStorage(): KeyValueStorage {
  if (shared) return shared;
  if (typeof indexedDB !== "undefined") {
    try {
      shared = createIndexedDbStorage();
      return shared;
    } catch {
      // fall through to memory storage
    }
  }
  shared = memoryStorage();
  return shared;
}
