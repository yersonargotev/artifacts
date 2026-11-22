import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HttpError } from '../packages/client/src/index.ts';
import { createLastSeenCache, type KeyValueStorage } from '../apps/mobile/src/cache.ts';
import { failure, next, type ReadEvent, type Screen } from '../apps/mobile/src/screen.ts';
import { notices, refreshNotice, SessionEnded, signInNotice } from '../apps/mobile/src/session-state.ts';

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
