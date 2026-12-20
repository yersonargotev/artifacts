import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HttpError } from '../packages/client/src/index.ts';
import { createLastSeenCache, type KeyValueStorage } from '../apps/mobile/src/cache.ts';
import { failure, next, type ReadEvent, type Screen } from '../apps/mobile/src/screen.ts';
import { notices, refreshNotice, SessionEnded, signInNotice } from '../apps/mobile/src/session-state.ts';
import { createSessionStore, type SecretStorage, type Tokens } from '../apps/mobile/src/session-store.ts';

type List = { titles: string[] };
const run = (events: ReadEvent<List>[], from: Screen<List> = { kind: 'loading' }) => events.reduce(next<List>, from);
const offline = new HttpError(0, 'network_error', 'The server request failed');
const loaded: ReadEvent<List> = { kind: 'succeeded', data: { titles: ['A'] }, fetchedAt: 1000 };

function memoryStorage(): KeyValueStorage & { items: Map<string, string> } {
  const items = new Map<string, string>();
  return {
    items,
    getItem: async (key) => items.get(key) ?? null,
    setItem: async (key, value) => { items.set(key, value); },
    getAllKeys: async () => [...items.keys()],
    multiRemove: async (keys) => { for (const key of keys) items.delete(key); },
  };
}

test('a read that succeeds is ready with its data and fetch time', () => {
  assert.deepEqual(run([{ kind: 'started' }, loaded]), { kind: 'ready', data: { titles: ['A'] }, fetchedAt: 1000 });
});

test('a first read without network fails with the client error, since nothing was seen before', () => {
  assert.deepEqual(run([{ kind: 'started' }, { kind: 'unreachable', error: offline }]), { kind: 'failed', error: offline });
});

test('without network a screen loaded before is offline with its last data', () => {
  const refreshed = run([{ kind: 'started' }, loaded, { kind: 'started' }]);
  assert.deepEqual(refreshed, { kind: 'loading', cached: { data: { titles: ['A'] }, fetchedAt: 1000 } });
  assert.deepEqual(run([{ kind: 'unreachable', error: offline }], refreshed), { kind: 'offline', cached: { data: { titles: ['A'] }, fetchedAt: 1000 } });
});

test('a read that starts from the persisted cache keeps it through loading and offline', () => {
  const cached = { data: { titles: ['Persisted'] }, fetchedAt: 500 };
  assert.deepEqual(run([{ kind: 'started', cached }]), { kind: 'loading', cached });
  assert.deepEqual(run([{ kind: 'started', cached }, { kind: 'unreachable', error: offline }]), { kind: 'offline', cached });
  assert.deepEqual(run([{ kind: 'started', cached }, loaded]), { kind: 'ready', data: { titles: ['A'] }, fetchedAt: 1000 });
});

test('a server error keeps the last data beside the error, and an offline screen stays offline on another network failure', () => {
  const rejected = new HttpError(500, 'internal_error', 'Internal error');
  assert.deepEqual(run([loaded, { kind: 'started' }, { kind: 'rejected', error: rejected }]), { kind: 'failed', error: rejected, cached: { data: { titles: ['A'] }, fetchedAt: 1000 } });
  const stale = run([loaded, { kind: 'unreachable', error: offline }]);
  assert.deepEqual(run([{ kind: 'started' }, { kind: 'unreachable', error: offline }], stale), stale);
});

test('an auth failure signs the screen out and drops its data', () => {
  assert.deepEqual(run([loaded, { kind: 'started' }, { kind: 'unauthorized', notice: notices.expired }]), { kind: 'signed-out' });
  assert.deepEqual(run([{ kind: 'started' }], { kind: 'signed-out' }), { kind: 'loading' });
});

test('read failures are classified by what the user can do about them', () => {
  assert.deepEqual(failure(offline), { kind: 'unreachable', error: offline });
  const timeout = new HttpError(0, 'timeout', 'The server request timed out');
  assert.deepEqual(failure(timeout), { kind: 'unreachable', error: timeout });
  assert.deepEqual(failure(new SessionEnded()), { kind: 'unauthorized' });
  assert.deepEqual(failure(new SessionEnded(notices.refused)), { kind: 'unauthorized', notice: notices.refused });
  assert.deepEqual(failure(new HttpError(401, 'unauthenticated', 'A valid bearer token is required')), { kind: 'unauthorized', notice: notices.expired });
  const forbidden = new HttpError(403, 'forbidden', 'Required scope is missing');
  assert.deepEqual(failure(forbidden), { kind: 'rejected', error: forbidden });
  const unexpected = failure(new TypeError('boom'));
  assert.equal(unexpected.kind, 'rejected');
  assert(unexpected.kind === 'rejected' && unexpected.error instanceof HttpError && unexpected.error.code === 'unexpected_error' && unexpected.error.message === 'boom');
});

test('the last-seen cache returns the last response saved for the same request key', async () => {
  const cache = createLastSeenCache(memoryStorage());
  assert.equal(await cache.get(['artifacts.list', { limit: 25 }]), undefined);
  await cache.put(['artifacts.list', { limit: 25 }], { data: { titles: ['A'] }, fetchedAt: 1 });
  await cache.put(['artifacts.list', { limit: 25 }], { data: { titles: ['B'] }, fetchedAt: 2 });
  await cache.put(['artifacts.list', { limit: 50 }], { data: { titles: ['C'] }, fetchedAt: 3 });
  assert.deepEqual(await cache.get(['artifacts.list', { limit: 25 }]), { data: { titles: ['B'] }, fetchedAt: 2 });
  assert.deepEqual(await cache.get(['artifacts.list', { limit: 50 }]), { data: { titles: ['C'] }, fetchedAt: 3 });
});

test('the last-seen cache survives a new instance over the same storage and ignores corrupt entries', async () => {
  const storage = memoryStorage();
  await createLastSeenCache(storage).put(['identity'], { data: { userId: 'u1' }, fetchedAt: 9 });
  assert.deepEqual(await createLastSeenCache(storage).get(['identity']), { data: { userId: 'u1' }, fetchedAt: 9 });
  for (const value of ['{', 'null', '{"data":1}', '{"data":1,"fetchedAt":"9"}']) {
    storage.items.set('last-seen:["corrupt"]', value);
    assert.equal(await createLastSeenCache(storage).get(['corrupt']), undefined, value);
  }
});

test('clearing the last-seen cache removes every cached read and leaves other storage alone', async () => {
  const storage = memoryStorage();
  storage.items.set('other', 'kept');
  const cache = createLastSeenCache(storage);
  await cache.put(['a'], { data: 1, fetchedAt: 1 });
  await cache.put(['b'], { data: 2, fetchedAt: 2 });
  await cache.clear();
  assert.equal(await cache.get(['a']), undefined);
  assert.equal(await cache.get(['b']), undefined);
  assert.deepEqual([...storage.items], [['other', 'kept']]);
});

test('a refused or failed sign-in explains itself', () => {
  assert.equal(signInNotice({ kind: 'refused', code: 'invalid_grant', description: 'Account access is disabled' }), notices.refused);
  assert.equal(signInNotice({ kind: 'refused', code: 'access_denied' }), notices.refused);
  assert.equal(signInNotice({ kind: 'dismissed' }), notices.incomplete);
  assert.match(notices.incomplete, /solo por invitación/);
  assert.equal(signInNotice({ kind: 'unreachable' }), notices.unreachable);
  assert.equal(signInNotice({ kind: 'refused', code: 'invalid_request' }), notices.failed);
  assert.equal(refreshNotice({ code: 'invalid_grant', description: 'Account access is disabled' }), notices.refused);
  assert.equal(refreshNotice({ code: 'invalid_grant', description: 'invalid refresh token' }), notices.expired);
});

function memorySecrets(entries: Record<string, string> = {}): SecretStorage & { items: Map<string, string> } {
  const items = new Map(Object.entries(entries));
  return {
    items,
    getItemAsync: async (key) => items.get(key) ?? null,
    setItemAsync: async (key, value) => { items.set(key, value); },
    deleteItemAsync: async (key) => { items.delete(key); },
  };
}

function gate() {
  let open!: () => void;
  const opened = new Promise<void>((resolve) => { open = resolve; });
  return { open, opened };
}

const tick = () => new Promise((resolve) => setImmediate(resolve));
const expired = (refreshToken: string) => JSON.stringify({ accessToken: 'old', refreshToken, expiresAt: 0 } satisfies Tokens);
const renewed = (): Tokens => ({ accessToken: 'new', refreshToken: 'r2', expiresAt: Date.now() + 3_600_000 });

function installedStorage() {
  const storage = memoryStorage();
  storage.items.set('installed', 'true');
  return storage;
}

test('signing out while a refresh is in flight keeps the session ended after the refresh returns', async () => {
  const secrets = memorySecrets({ tokens: expired('r1') });
  const storage = installedStorage();
  const answer = gate();
  const store = createSessionStore({ secrets, storage, cache: createLastSeenCache(storage), refresh: async () => { await answer.opened; return renewed(); }, revoke: async () => {} });
  await store.restore();
  const token = store.accessToken();
  await tick();
  await store.end();
  answer.open();
  await assert.rejects(token, SessionEnded);
  assert.equal(secrets.items.has('tokens'), false, 'the refreshed tokens are not saved');
  const relaunched = createSessionStore({ secrets, storage, cache: createLastSeenCache(storage), refresh: async () => renewed(), revoke: async () => {} });
  await relaunched.restore();
  assert.deepEqual(relaunched.session(), { kind: 'signed-out' });
});

test('signing out revokes the refresh token on the server and ends the session even when revocation fails', async () => {
  const secrets = memorySecrets({ tokens: JSON.stringify(renewed()) });
  const storage = installedStorage();
  const revoked: string[] = [];
  const store = createSessionStore({
    secrets, storage, cache: createLastSeenCache(storage), refresh: async () => renewed(),
    revoke: async (refreshToken) => { revoked.push(refreshToken); throw new TypeError('Network request failed'); },
  });
  await store.restore();
  await store.end();
  assert.deepEqual(revoked, ['r2'], 'the refresh token is sent for revocation');
  assert.deepEqual(store.session(), { kind: 'signed-out' });
  assert.equal(secrets.items.has('tokens'), false, 'the tokens are deleted although the server could not be reached');
});

test('a new install starts signed out even when the platform kept the old tokens and registration', async () => {
  const secrets = memorySecrets({ tokens: JSON.stringify(renewed()), registration: '{"issuer":"https://auth.example.test","clientId":"c1"}' });
  const storage = memoryStorage();
  const store = createSessionStore({ secrets, storage, cache: createLastSeenCache(storage), refresh: async () => renewed(), revoke: async () => {} });
  await store.restore();
  assert.deepEqual(store.session(), { kind: 'signed-out' });
  assert.deepEqual([...secrets.items], []);
  await store.signedIn(renewed());
  const relaunched = createSessionStore({ secrets, storage, cache: createLastSeenCache(storage), refresh: async () => renewed(), revoke: async () => {} });
  await relaunched.restore();
  assert.deepEqual(relaunched.session(), { kind: 'signed-in' });
});

test('a read that resolves while sign-out clears the cache is not cached for the next account', async () => {
  const storage = installedStorage();
  const cache = createLastSeenCache(storage);
  const store = createSessionStore({ secrets: memorySecrets({ tokens: JSON.stringify(renewed()) }), storage, cache, refresh: async () => renewed(), revoke: async () => {} });
  await store.restore();
  await store.remember()(['identity'], { data: 'owner', fetchedAt: 1 });
  assert.deepEqual(await cache.get(['identity']), { data: 'owner', fetchedAt: 1 }, 'a read during the session is cached');
  const remember = store.remember();
  const listKeys = storage.getAllKeys;
  storage.getAllKeys = async () => {
    const keys = await listKeys();
    await remember(['artifacts.list'], { data: 'previous owner', fetchedAt: 2 });
    return keys;
  };
  await store.end();
  assert.equal(await cache.get(['artifacts.list']), undefined);
  assert.equal(await cache.get(['identity']), undefined);
});

test('a token request that began before sign-out starts no refresh, so sign-out leaves no tokens behind', async () => {
  const secrets = memorySecrets({ tokens: expired('r1') });
  const firstRead = gate();
  let hold = false;
  const read = secrets.getItemAsync;
  secrets.getItemAsync = async (key) => {
    const value = await read(key);
    if (hold) { hold = false; await firstRead.opened; }
    return value;
  };
  // The secure store runs its calls in order, so a read queued before sign-out's delete still sees the tokens: hold the delete to replay that order.
  const deleting = gate();
  const remove = secrets.deleteItemAsync;
  secrets.deleteItemAsync = async (key) => { await deleting.opened; await remove(key); };
  const storage = installedStorage();
  const answer = gate();
  const sent: string[] = [];
  const store = createSessionStore({ secrets, storage, cache: createLastSeenCache(storage), refresh: async (refreshToken) => { sent.push(refreshToken); await answer.opened; return renewed(); }, revoke: async () => {} });
  await store.restore();
  hold = true;
  const token = assert.rejects(store.accessToken(), SessionEnded);
  await tick();
  const ended = store.end();
  await tick();
  firstRead.open();
  await tick();
  await tick();
  deleting.open();
  await ended;
  answer.open();
  await token;
  assert.deepEqual(sent, [], 'no refresh token is sent for an ended session');
  assert.equal(secrets.items.has('tokens'), false, 'no tokens are saved after sign-out');
  const relaunched = createSessionStore({ secrets, storage, cache: createLastSeenCache(storage), refresh: async () => renewed(), revoke: async () => {} });
  await relaunched.restore();
  assert.deepEqual(relaunched.session(), { kind: 'signed-out' });
});

test('a caller that read the tokens before another refresh rotated them does not send the old refresh token', async () => {
  const secrets = memorySecrets({ tokens: expired('r1') });
  const paused: (() => void)[] = [];
  let pause = false;
  const read = secrets.getItemAsync;
  secrets.getItemAsync = async (key) => {
    const value = await read(key);
    if (pause) await new Promise<void>((resolve) => paused.push(resolve));
    return value;
  };
  const storage = installedStorage();
  const answer = gate();
  const sent: string[] = [];
  const store = createSessionStore({
    secrets, storage, cache: createLastSeenCache(storage),
    refresh: async (refreshToken) => {
      sent.push(refreshToken);
      if (sent.filter((token) => token === refreshToken).length > 1) throw new SessionEnded(notices.expired);
      await answer.opened;
      return renewed();
    },
    revoke: async () => {},
  });
  await store.restore();
  const first = store.accessToken();
  await tick();
  pause = true;
  const second = store.accessToken();
  await tick();
  answer.open();
  assert.equal(await first, 'new');
  pause = false;
  for (const resume of paused) resume();
  assert.equal(await second, 'new');
  assert.deepEqual(sent, ['r1']);
});
