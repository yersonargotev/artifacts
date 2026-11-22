import type { Cached } from './screen.ts';

export interface KeyValueStorage {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  getAllKeys(): Promise<readonly string[]>;
  multiRemove(keys: readonly string[]): Promise<void>;
}

export type ReadKey = readonly unknown[];

const prefix = 'last-seen:';

export function createLastSeenCache(storage: KeyValueStorage) {
  const entry = (key: ReadKey) => prefix + JSON.stringify(key);
  return {
    async get<T>(key: ReadKey): Promise<Cached<T> | undefined> {
      const raw = await storage.getItem(entry(key));
      if (raw === null) return undefined;
      try {
        const value: unknown = JSON.parse(raw);
        if (typeof value !== 'object' || value === null || !('data' in value) || !('fetchedAt' in value) || typeof value.fetchedAt !== 'number') return undefined;
        return value as Cached<T>;
      } catch {
        return undefined;
      }
    },
    put<T>(key: ReadKey, cached: Cached<T>): Promise<void> {
      return storage.setItem(entry(key), JSON.stringify(cached));
    },
    async clear(): Promise<void> {
      const keys = (await storage.getAllKeys()).filter((key) => key.startsWith(prefix));
      if (keys.length) await storage.multiRemove(keys);
    },
  };
}

export type LastSeenCache = ReturnType<typeof createLastSeenCache>;
