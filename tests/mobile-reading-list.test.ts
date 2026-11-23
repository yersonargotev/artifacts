import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ArtifactCard, ProjectName, Workspace } from '../packages/artifacts/src/panel/model.ts';
import type { LibraryResult } from '../packages/client/src/index.ts';
import { HttpError } from '../packages/client/src/index.ts';
import { projectTones } from '../packages/palette/src/index.ts';
import { groupCards } from '../apps/dashboard/src/components/library/groups.ts';
import { contentLabels, publicationStates, relativeTime as panelRelativeTime, statusTabs as panelStatusTabs } from '../apps/dashboard/src/presentation.ts';
import { createLastSeenCache, type KeyValueStorage } from '../apps/mobile/src/cache.ts';
import { publicationLabels } from '../apps/mobile/src/library.ts';
import { firstPage, nextPages } from '../apps/mobile/src/pages.ts';
import { filtersOf, joinSections, kindLabels, libraryQuery, paramsOf, queryParam, relativeTime, scopeChoices, sectionPage, statusTabs, tabCounts, type Filters, type LibraryItem, type Section } from '../apps/mobile/src/reading-list.ts';
import { next, staleNotice, type Screen } from '../apps/mobile/src/screen.ts';

type Page = LibraryResult;
const revision = { revisionId: 'r1', sequence: 1, createdAt: '2026-11-01T00:00:00.000Z' };
const item = (artifactId: string, project: string | null): LibraryItem => ({ artifactId, title: artifactId, description: '', kind: 'html', project, slug: null, head: revision, publication: { state: 'unpublished' } });
const tally = { count: 0, published: 0, pending: 0 };
const page = (items: LibraryItem[], nextCursor: string | null = null, projects = ['Alpha', 'Beta']): Page => ({
  items, nextCursor,
  counts: { all: 9, published: 2, unpublished: 5, pending: 2 },
  total: { count: 9, published: 2, pending: 2 },
  unfiled: { count: 1, published: 0, pending: 0 },
  projects: projects.map((name, index) => ({ name, ...tally, count: index + 3, updatedAt: '2026-11-01T00:00:00.000Z' })),
});
const initialFilters = filtersOf({});
const shape = (sections: readonly Section[]) => sections.map(({ project, data }) => [project, data.map(({ artifactId }) => artifactId)]);

test('each scope asks the library the way the panel read mode does, and Sin proyecto asks for unfiled', () => {
  assert.deepEqual(libraryQuery(initialFilters), { status: 'all', q: '' });
  assert.deepEqual(libraryQuery({ status: 'pending', scope: { kind: 'project', name: 'Alpha' }, q: 'plan' }), { status: 'pending', q: 'plan', project: 'Alpha' });
  assert.deepEqual(libraryQuery({ status: 'published', scope: { kind: 'unfiled' }, q: '' }), { status: 'published', q: '', unfiled: true });
});

test('the route holds the filters the way the panel /read URL does, and rejects what the API would refuse', () => {
  const filters: Filters = { status: 'pending', scope: { kind: 'project', name: 'Alpha' }, q: 'plan' };
  assert.deepEqual(paramsOf(filters), { status: 'pending', project: 'Alpha', unfiled: undefined, q: 'plan' });
  assert.deepEqual(filtersOf(paramsOf(filters)), filters);
  assert.deepEqual(filtersOf({ unfiled: '1', status: 'published' }), { status: 'published', scope: { kind: 'unfiled' }, q: '' });
  assert.deepEqual(paramsOf(initialFilters), { status: undefined, project: undefined, unfiled: undefined, q: undefined });
  assert.deepEqual(initialFilters, { status: 'all', scope: { kind: 'all' }, q: '' });
  assert.deepEqual(filtersOf({ status: 'archived', project: `bad${String.fromCharCode(7)}`, unfiled: 'yes', q: ['  plan  ', 'other'] }), { ...initialFilters, q: 'plan' });
});

test('a page of the whole library groups exactly as the panel groups it', () => {
  const items = [item('b1', 'beta'), item('u1', null), item('g1', 'Gamma'), item('a1', 'Alpha'), item('b2', 'Beta')];
  const projects: Workspace['projects'] = ['Alpha', 'Beta'].map((name) => ({ name: name as ProjectName, updatedAt: new Date(0), ...tally }));
  const cards = items.map((entry): ArtifactCard => ({ ...entry, project: entry.project as ProjectName | null, head: { ...entry.head, createdAt: new Date(entry.head.createdAt) }, publication: { state: 'unpublished' } }));
  const panel = groupCards(cards, projects).map(({ project, cards: grouped }) => [project, grouped.map(({ artifactId }) => artifactId)]);
  const mobile = sectionPage(page(items), { kind: 'all' });
  assert.deepEqual(shape(mobile.items), panel);
  assert.deepEqual(shape(mobile.items), [['Alpha', ['a1']], ['Beta', ['b1', 'b2']], ['Gamma', ['g1']], [null, ['u1']]]);
  assert.deepEqual(sectionPage(page([]), { kind: 'all' }).items, []);
});

test('inside a project or Sin proyecto the rows keep their order under no group header', () => {
  const items = [item('a2', 'Alpha'), item('a1', 'Alpha')];
  assert.deepEqual(shape(sectionPage(page(items, 'c1'), { kind: 'project', name: 'Alpha' }).items), [[undefined, ['a2', 'a1']]]);
  assert.deepEqual(sectionPage(page([], null), { kind: 'unfiled' }), { items: [], nextCursor: null });
});

test('scrolling past a page appends its groups, and a project that spans the boundary keeps one header', () => {
  const scope = { kind: 'all' } as const;
  const loaded = nextPages(nextPages(firstPage(sectionPage(page([item('a1', 'Alpha'), item('b1', 'Beta')], 'c1'), scope)), { kind: 'requested' }), {
    kind: 'loaded', cursor: 'c1', page: sectionPage(page([item('b2', 'Beta'), item('u1', null)]), scope),
  });
  assert.deepEqual(loaded.tail, { kind: 'end' });
  assert.deepEqual(shape(joinSections(loaded.items)), [['Alpha', ['a1']], ['Beta', ['b1', 'b2']], [null, ['u1']]]);
  const later = joinSections([...sectionPage(page([item('a1', 'Alpha'), item('u1', null)]), scope).items, ...sectionPage(page([item('a2', 'Alpha')]), scope).items]);
  assert.deepEqual(shape(later), [['Alpha', ['a1']], [null, ['u1']], ['Alpha', ['a2']]]);
});

test('the project picker offers every scope with its count and the panel tone', () => {
  const library = page([], null, ['Alpha', 'Beta', 'Gamma']);
  const tone = projectTones(library.projects);
  assert.deepEqual(scopeChoices(library), [
    { scope: { kind: 'all' }, label: 'Todos los proyectos', count: 9 },
    { scope: { kind: 'unfiled' }, label: 'Sin proyecto', count: 1 },
    { scope: { kind: 'project', name: 'Alpha' }, label: 'Alpha', count: 3, tone: tone('Alpha') },
    { scope: { kind: 'project', name: 'Beta' }, label: 'Beta', count: 4, tone: tone('Beta') },
    { scope: { kind: 'project', name: 'Gamma' }, label: 'Gamma', count: 5, tone: tone('Gamma') },
  ]);
});

test('the status tabs show counts only from a page of the same scope and search', () => {
  const shown = { filters: { status: 'all', scope: { kind: 'project', name: 'Alpha' }, q: 'plan' } satisfies Filters, page: page([]) };
  assert.deepEqual(tabCounts(shown, { ...shown.filters, status: 'pending', scope: { kind: 'project', name: 'alpha' } }), shown.page.counts);
  assert.equal(tabCounts(shown, { ...shown.filters, scope: { kind: 'all' } }), undefined);
  assert.equal(tabCounts(shown, { ...shown.filters, q: 'other' }), undefined);
  assert.equal(tabCounts(undefined, initialFilters), undefined);
});

test('rows and tabs use the panel words, and relative times read as the panel reads them', () => {
  assert.deepEqual(statusTabs.map(({ value, label }) => [value, label]), panelStatusTabs.map((tab) => [tab.value, 'short' in tab ? tab.short : tab.label]));
  assert.deepEqual(kindLabels, contentLabels);
  assert.deepEqual(publicationLabels, Object.fromEntries(Object.entries(publicationStates).map(([state, { label }]) => [state, label])));
  const now = new Date('2026-11-22T12:00:00.000Z');
  const minutes = [0, 1, 2, 29, 30, 59, 60, 61, 89, 90, 119, 120, 600, 1_439, 1_440, 2_159, 2_160, 2_880, 4_320, 10_080, 43_200, 525_600, 1_000_000];
  for (const offset of minutes.flatMap((value) => [value, -value])) {
    const at = new Date(now.getTime() + offset * 60_000);
    assert.equal(relativeTime(at, now), panelRelativeTime(at, now), `${offset} minutes`);
  }
});

function memoryStorage(): KeyValueStorage {
  const items = new Map<string, string>();
  return {
    getItem: async (key) => items.get(key) ?? null,
    setItem: async (key, value) => { items.set(key, value); },
    getAllKeys: async () => [...items.keys()],
    multiRemove: async (keys) => { for (const key of keys) items.delete(key); },
  };
}

test('a library page saved in the last-seen cache comes back offline with a possibly out of date notice', async () => {
  const cache = createLastSeenCache(memoryStorage());
  const key = ['artifacts.library', libraryQuery(initialFilters)];
  const library = page([item('a1', 'Alpha')]);
  await cache.put(key, { data: library, fetchedAt: Date.UTC(2026, 10, 22, 9, 30) });
  const cached = await cache.get<Page>(key);
  assert(cached);
  const offline: Screen<Page> = next(next<Page>({ kind: 'loading' }, { kind: 'started', cached }), { kind: 'unreachable', error: new HttpError(0, 'network_error', 'The server request failed') });
  assert.deepEqual(offline, { kind: 'offline', cached: { data: library, fetchedAt: cached.fetchedAt } });
  assert.match(staleNotice(offline) ?? '', /^Sin conexión\. Muestra lo que viste el .+; puede estar desactualizado\.$/);
  const rejected: Screen<Page> = { kind: 'failed', error: new HttpError(500, 'internal_error', 'Internal error'), cached };
  assert.match(staleNotice(rejected) ?? '', /^No se pudo actualizar \(Internal error\)\. Muestra lo que viste el .+; puede estar desactualizado\.$/);
  for (const current of [{ kind: 'ready', data: library, fetchedAt: 1 }, { kind: 'loading', cached }, { kind: 'failed', error: new HttpError(0, 'network_error', 'x') }] satisfies Screen<Page>[]) assert.equal(staleNotice(current), undefined, current.kind);
  assert.equal(await cache.get(['artifacts.library', libraryQuery({ ...initialFilters, status: 'pending' })]), undefined, 'another filter has its own entry');
});

test('the q route parameter is trimmed and cut to what the API accepts', () => {
  assert.equal(queryParam('  wiki pages '), 'wiki pages');
  assert.equal(queryParam(['first', 'second']), 'first');
  assert.equal(queryParam(undefined), '');
  assert.equal(queryParam('   '), '');
  assert.equal(queryParam('x'.repeat(300)).length, 256);
});
