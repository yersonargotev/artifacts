import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HttpError } from '../packages/client/src/index.ts';
import { firstPage, nextPages, type Pages, type PagesEvent } from '../apps/mobile/src/pages.ts';
import { projectParam, publicationLabels, publicationState } from '../apps/mobile/src/library.ts';

const run = (from: Pages<string>, events: PagesEvent<string>[]) => events.reduce(nextPages<string>, from);
const offline = new HttpError(0, 'network_error', 'The server request failed');
const first = firstPage({ items: ['a', 'b'], nextCursor: 'b' });

test('a first page with a cursor offers more, and one without reaches the end', () => {
  assert.deepEqual(first, { items: ['a', 'b'], tail: { kind: 'more', cursor: 'b' } });
  assert.deepEqual(firstPage({ items: [], nextCursor: null }), { items: [], tail: { kind: 'end' } });
});

test('loading more appends each page with its cursor until the list ends', () => {
  const loading = run(first, [{ kind: 'requested' }]);
  assert.deepEqual(loading, { items: ['a', 'b'], tail: { kind: 'loading', cursor: 'b' } });
  const second = run(loading, [{ kind: 'loaded', cursor: 'b', page: { items: ['c', 'd'], nextCursor: 'd' } }]);
  assert.deepEqual(second, { items: ['a', 'b', 'c', 'd'], tail: { kind: 'more', cursor: 'd' } });
  assert.deepEqual(run(second, [{ kind: 'requested' }, { kind: 'loaded', cursor: 'd', page: { items: ['e'], nextCursor: null } }]), { items: ['a', 'b', 'c', 'd', 'e'], tail: { kind: 'end' } });
});

test('a request while one is in flight or after the end changes nothing', () => {
  const loading = run(first, [{ kind: 'requested' }]);
  assert.equal(run(loading, [{ kind: 'requested' }]), loading);
  const ended = firstPage({ items: ['a'], nextCursor: null });
  assert.equal(run(ended, [{ kind: 'requested' }]), ended);
});

test('a failed page keeps the loaded items and retries the same cursor', () => {
  const failed = run(first, [{ kind: 'requested' }, { kind: 'failed', cursor: 'b', error: offline }]);
  assert.deepEqual(failed, { items: ['a', 'b'], tail: { kind: 'failed', cursor: 'b', error: offline } });
  assert.deepEqual(run(failed, [{ kind: 'requested' }]), { items: ['a', 'b'], tail: { kind: 'loading', cursor: 'b' } });
  assert.deepEqual(run(failed, [{ kind: 'requested' }, { kind: 'loaded', cursor: 'b', page: { items: ['c'], nextCursor: null } }]), { items: ['a', 'b', 'c'], tail: { kind: 'end' } });
});

test('a response for a cursor that is no longer loading is ignored', () => {
  const loading = run(first, [{ kind: 'requested' }]);
  assert.equal(run(loading, [{ kind: 'loaded', cursor: 'z', page: { items: ['x'], nextCursor: null } }]), loading);
  assert.equal(run(loading, [{ kind: 'failed', cursor: 'z', error: offline }]), loading);
  assert.equal(run(first, [{ kind: 'loaded', cursor: 'b', page: { items: ['x'], nextCursor: null } }]), first);
});

test('a row names its publication state the way the panel does', () => {
  const states = [
    { headRevisionId: 'r2', publication: null },
    { headRevisionId: 'r2', publication: { revisionId: 'r2' } },
    { headRevisionId: 'r2', publication: { revisionId: 'r1' } },
  ].map((item) => publicationLabels[publicationState(item)]);
  assert.deepEqual(states, ['Sin publicar', 'Publicado', 'Cambios pendientes']);
});

test('the project route parameter filters only by a name the API accepts', () => {
  assert.equal(projectParam(' Mi-Wiki '), 'Mi-Wiki');
  assert.equal(projectParam(['Alpha', 'Beta']), 'Alpha');
  for (const value of [undefined, '', '   ', 'x'.repeat(81), `bad${String.fromCharCode(7)}name`]) assert.equal(projectParam(value), undefined, JSON.stringify(value));
});
