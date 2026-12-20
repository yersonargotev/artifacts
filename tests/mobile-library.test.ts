import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HttpError } from '../packages/client/src/index.ts';
import { createPageRequests, firstPage, nextPages, type Page, type Pages, type PagesEvent } from '../apps/mobile/src/pages.ts';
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

// The usePages wiring: the list on screen is the stored pages of the current first page, else that first page alone.
function pagedList(first: Page<string>) {
  let source = first;
  let state: { source?: Page<string>; pages?: Pages<string> } = {};
  const calls: { cursor: string; answer: (page: Page<string>) => void }[] = [];
  const shown = () => ({ source, pages: state.source === source && state.pages ? state.pages : firstPage(source) });
  const requests = createPageRequests<Page<string>, string>({
    shown,
    load: (cursor) => new Promise((resolve) => { calls.push({ cursor, answer: (page) => resolve({ kind: 'loaded', cursor, page }) }); }),
    dispatch: (from, event) => {
      if (event.kind === 'requested') state = { source: from, pages: nextPages(state.source === from && state.pages ? state.pages : firstPage(from), event) };
      else if (state.source === from && state.pages) state = { source: from, pages: nextPages(state.pages, event) };
    },
  });
  return { requests, calls, shown, replaceFirst: (page: Page<string>) => { source = page; } };
}
const settled = () => new Promise((resolve) => setImmediate(resolve));

test('a scroll that lands while a page for an older first page loads waits for it, then loads the list on screen', async () => {
  for (const nextCursor of ['c', 'd']) {
    const list = pagedList({ items: ['a'], nextCursor: 'c' });
    list.requests.loadMore();
    list.replaceFirst({ items: ['a'], nextCursor });
    assert.deepEqual(list.shown().pages.tail, { kind: 'more', cursor: nextCursor });
    list.requests.loadMore();
    assert.deepEqual(list.calls.map((call) => call.cursor), ['c'], 'one page request at a time');
    list.calls[0]!.answer({ items: ['stale'], nextCursor: null });
    await settled();
    assert.deepEqual(list.calls.map((call) => call.cursor), ['c', nextCursor], 'the held scroll runs once the old request settles');
    assert.deepEqual(list.shown().pages.tail, { kind: 'loading', cursor: nextCursor });
    list.calls[1]!.answer({ items: ['b'], nextCursor: null });
    await settled();
    assert.deepEqual(list.shown().pages, { items: ['a', 'b'], tail: { kind: 'end' } }, 'the old answer changed nothing');
  }
});

test('a second scroll on the same list while its page loads sends nothing more', async () => {
  const list = pagedList({ items: ['a'], nextCursor: 'c' });
  list.requests.loadMore();
  list.requests.loadMore();
  list.requests.retry();
  list.calls[0]!.answer({ items: ['b'], nextCursor: 'e' });
  await settled();
  assert.deepEqual(list.calls.map((call) => call.cursor), ['c']);
  assert.deepEqual(list.shown().pages, { items: ['a', 'b'], tail: { kind: 'more', cursor: 'e' } });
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
