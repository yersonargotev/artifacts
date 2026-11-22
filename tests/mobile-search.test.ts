import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { SearchHit } from '../packages/contracts/src/index.ts';
import { HttpError } from '../packages/client/src/index.ts';
import { firstPage, nextPages } from '../apps/mobile/src/pages.ts';
import { idle, moreFailure, nextSearch, queryParam, searchFailure, snippetParts, type Search, type SearchEvent } from '../apps/mobile/src/search.ts';

const run = (events: SearchEvent[], from: Search = idle) => events.reduce(nextSearch, from);
const offline = new HttpError(0, 'network_error', 'The server request failed');
const hit = (artifactId: string): SearchHit => ({ artifactId, project: null, slug: null, title: artifactId, snippet: `about **${artifactId}**`, rank: -1 });
const page = { items: [hit('a'), hit('b')], nextCursor: '2' };

test('an empty query stays idle, so no search is requested', () => {
  assert.deepEqual(run([{ kind: 'started', query: '' }]), idle);
  assert.deepEqual(run([{ kind: 'started', query: 'wiki' }, { kind: 'started', query: '' }]), idle);
});

test('a query searches and shows its results', () => {
  const searching = run([{ kind: 'started', query: 'wiki' }]);
  assert.deepEqual(searching, { kind: 'searching', query: 'wiki' });
  assert.deepEqual(run([{ kind: 'loaded', query: 'wiki', page }], searching), { kind: 'results', query: 'wiki', page });
});

test('a query with no match has results with no items, which the screen shows as empty', () => {
  const none = { items: [], nextCursor: null };
  assert.deepEqual(run([{ kind: 'started', query: 'zzz' }, { kind: 'loaded', query: 'zzz', page: none }]), { kind: 'results', query: 'zzz', page: none });
});

test('a search without network fails with a message that says so, and its retry searches again', () => {
  const failed = run([{ kind: 'started', query: 'wiki' }, { kind: 'failed', query: 'wiki', error: offline }]);
  assert.deepEqual(failed, { kind: 'failed', query: 'wiki', error: offline });
  assert.equal(searchFailure(offline), 'Sin conexión. Conéctate para buscar en tus artefactos.');
  assert.equal(searchFailure(new HttpError(500, 'internal_error', 'Boom')), 'No se pudo buscar: Boom');
  assert.deepEqual(run([{ kind: 'started', query: 'wiki' }], failed), { kind: 'searching', query: 'wiki' });
});

test('a response for a query the user has since changed is ignored', () => {
  const searching = run([{ kind: 'started', query: 'wik' }, { kind: 'started', query: 'wiki' }]);
  assert.equal(run([{ kind: 'loaded', query: 'wik', page }], searching), searching);
  assert.equal(run([{ kind: 'failed', query: 'wik', error: offline }], searching), searching);
  const shown = run([{ kind: 'loaded', query: 'wiki', page }], searching);
  assert.equal(run([{ kind: 'loaded', query: 'wiki', page: { items: [], nextCursor: null } }], shown), shown);
});

test('more results load with the search cursor and keep the first page', () => {
  const pages = nextPages(firstPage(page), { kind: 'requested' });
  assert.deepEqual(pages.tail, { kind: 'loading', cursor: '2' });
  const more = nextPages(pages, { kind: 'loaded', cursor: '2', page: { items: [hit('c')], nextCursor: null } });
  assert.deepEqual(more.items.map((item) => item.artifactId), ['a', 'b', 'c']);
  assert.deepEqual(more.tail, { kind: 'end' });
  assert.equal(moreFailure(offline), 'Sin conexión. No se pudieron cargar más resultados.');
});

test('a snippet splits into context and the matches the store marks with **', () => {
  assert.deepEqual(snippetParts('…the **wiki** pages\nand **Wiki** links…'), [
    { text: '…the ', match: false },
    { text: 'wiki', match: true },
    { text: ' pages and ', match: false },
    { text: 'Wiki', match: true },
    { text: ' links…', match: false },
  ]);
  assert.deepEqual(snippetParts('**wiki** first'), [{ text: 'wiki', match: true }, { text: ' first', match: false }]);
  assert.deepEqual(snippetParts('no match marker'), [{ text: 'no match marker', match: false }]);
});

test('the q route parameter is trimmed and cut to what the API accepts', () => {
  assert.equal(queryParam('  wiki pages '), 'wiki pages');
  assert.equal(queryParam(['first', 'second']), 'first');
  assert.equal(queryParam(undefined), '');
  assert.equal(queryParam('   '), '');
  assert.equal(queryParam('x'.repeat(300)).length, 256);
});
