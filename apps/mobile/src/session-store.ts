import type { KeyValueStorage, LastSeenCache, ReadKey } from './cache.ts';
import type { Cached } from './screen.ts';
import { refreshNotice, SessionEnded, type Session } from './session-state.ts';

export type Tokens = { accessToken: string; refreshToken?: string; expiresAt: number };

export interface SecretStorage {
  getItemAsync(key: string): Promise<string | null>;
  setItemAsync(key: string, value: string): Promise<void>;
  deleteItemAsync(key: string): Promise<void>;
}

// iOS keeps Keychain items after the app is deleted, but not AsyncStorage, so a missing marker means a new install.
const installed = 'installed';

export function createSessionStore({ secrets, storage, cache, refresh, revoke, now = Date.now }: {
  secrets: SecretStorage;
  storage: Pick<KeyValueStorage, 'getItem' | 'setItem'>;
  cache: LastSeenCache;
  refresh: (refreshToken: string) => Promise<Tokens>;
  revoke: (refreshToken: string) => Promise<void>;
  now?: () => number;
}) {
  let current: Session = { kind: 'checking' };
  const listeners = new Set<() => void>();
  // Ending a session starts a new generation. Work that began in an older one may not write tokens or cached reads.
  let generation = 0;
  let refreshing: Promise<Tokens> | undefined;

  const become = (next: Session) => {
    current = next;
    for (const listener of listeners) listener();
  };

  const readTokens = async (): Promise<Tokens | undefined> => {
    const value = await secrets.getItemAsync('tokens');
    return value === null ? undefined : JSON.parse(value);
  };

  // Reads the tokens inside the single flight, so a caller that read them before another refresh rotated them cannot send the old refresh token.
  const renew = async (): Promise<Tokens> => {
    const started = generation;
    const tokens = await readTokens();
    if (!tokens || started !== generation) throw new SessionEnded();
    if (tokens.expiresAt > now() + 30_000) return tokens;
    if (!tokens.refreshToken) throw new SessionEnded(refreshNotice({ code: 'invalid_grant' }));
    const renewed = await refresh(tokens.refreshToken);
    if (started !== generation) throw new SessionEnded();
    await secrets.setItemAsync('tokens', JSON.stringify(renewed));
    return renewed;
  };

  const startRefresh = () => {
    const flight: Promise<Tokens> = renew().finally(() => { if (refreshing === flight) refreshing = undefined; });
    refreshing = flight;
    return flight;
  };

  return {
    session: (): Session => current,
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    async restore(): Promise<void> {
      if ((await storage.getItem(installed)) === null) {
        await secrets.deleteItemAsync('tokens');
        await secrets.deleteItemAsync('registration');
        await storage.setItem(installed, 'true');
      }
      become((await readTokens()) ? { kind: 'signed-in' } : { kind: 'signed-out' });
    },
    async signedIn(tokens: Tokens): Promise<void> {
      await secrets.setItemAsync('tokens', JSON.stringify(tokens));
      become({ kind: 'signed-in' });
    },
    // The screens leave at once; nothing that started in this session can write after this line.
    async end(notice?: string): Promise<void> {
      generation += 1;
      refreshing = undefined;
      become(notice === undefined ? { kind: 'signed-out' } : { kind: 'signed-out', notice });
      const tokens = await readTokens().catch(() => undefined);
      await secrets.deleteItemAsync('tokens');
      await cache.clear();
      // Sign-out never waits on the network or fails with it. An unreachable server leaves the refresh token valid until it expires.
      if (tokens?.refreshToken) void revoke(tokens.refreshToken).catch(() => {});
    },
    // One refresh at a time: the provider rotates refresh tokens.
    // A call that began before the session ended starts no refresh, because its refresh would belong to the next generation and save tokens after sign-out.
    async accessToken(): Promise<string> {
      if (!refreshing) {
        const started = generation;
        const tokens = await readTokens();
        if (!tokens || started !== generation) throw new SessionEnded();
        if (tokens.expiresAt > now() + 30_000) return tokens.accessToken;
      }
      return (await (refreshing ?? startRefresh())).accessToken;
    },
    // Binds a cache write to the session that started the read, so a read that resolves after sign-out is dropped.
    remember() {
      const started = generation;
      return <T>(key: ReadKey, cached: Cached<T>): Promise<void> => started === generation ? cache.put(key, cached) : Promise.resolve();
    },
  };
}
