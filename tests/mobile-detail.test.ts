import assert from 'node:assert/strict';
import { test } from 'node:test';
import { historySchema } from '../packages/contracts/src/index.ts';
import { artifactParam, historyPage, historyQuery, revisionMarks } from '../apps/mobile/src/detail.ts';

test('the first history page asks for revision summaries, and each later page starts below the oldest one loaded', () => {
  const first = historyQuery('a1');
  assert.deepEqual(historySchema.parse(first), { artifactId: 'a1', response: 'summary', limit: 10 });
  const page = historyPage({ items: [], nextBeforeSequence: 7 });
  assert.equal(page.nextCursor, '7');
  assert.deepEqual(historySchema.parse(historyQuery('a1', page.nextCursor ?? undefined)), { artifactId: 'a1', response: 'summary', limit: 10, beforeSequence: 7 });
});

test('the last history page ends the list', () => {
  assert.equal(historyPage({ items: [], nextBeforeSequence: null }).nextCursor, null);
});

test('a revision is marked when it is published, the most recent, both, or neither', () => {
  const pending = { headRevisionId: 'r3', publication: { revisionId: 'r1', version: 2, url: 'https://example.com/p' } };
  assert.deepEqual(['r3', 'r2', 'r1'].map((id) => revisionMarks(id, pending)), [['Más reciente'], [], ['Publicada']]);
  const current = { headRevisionId: 'r3', publication: { revisionId: 'r3', version: 3, url: 'https://example.com/p' } };
  assert.deepEqual(revisionMarks('r3', current), ['Publicada', 'Más reciente']);
  assert.deepEqual(revisionMarks('r3', { headRevisionId: 'r3', publication: null }), ['Más reciente']);
});

test('the artifact route parameter takes the first value', () => {
  assert.equal(artifactParam('a1'), 'a1');
  assert.equal(artifactParam(['a1', 'a2']), 'a1');
  assert.equal(artifactParam(undefined), '');
});
