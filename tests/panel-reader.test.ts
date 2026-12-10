import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/libsql';
import * as schema from '../packages/db/src/schema.ts';
import { createArtifactStore } from '../packages/artifacts/src/index.ts';
import type { Actor, Snapshot } from '../packages/contracts/src/index.ts';
import { createPanel, panelLibraryQuerySchema } from '../packages/artifacts/src/panel/index.ts';
import { revisionMetadata } from '../packages/artifacts/src/revision.ts';
import { readDetailUrl, detailQuery, detailHref, previewHref, exportHref, scopeHref, readReaderUrl, readerHref, pageOffset, nextOffset, loginHref, deleteHref } from '../apps/dashboard/src/urls.ts';
import { detachedRow, initials, readerRows, readingStrip } from '../apps/dashboard/src/components/reader/rows.ts';
import { projectTones } from '../packages/palette/src/index.ts';
import { artifact, artifactShare, session } from '../packages/db/src/schema.ts';
import { groupCards } from '../apps/dashboard/src/components/reader/groups.ts';
import { emptyList } from '../apps/dashboard/src/components/reader/list-state.ts';
import { listStates, listToggle, readListState } from '../apps/dashboard/src/components/reader/list-toggle.ts';
import type { ArtifactCard, LibraryPage, ProjectName, Workspace } from '../packages/artifacts/src/panel/model.ts';
import { fixture } from './helpers.ts';

const snapshot = (title: string): Snapshot => ({ metadata: { title, description: `Description for ${title}` }, content: { kind: 'text', text: title }, files: [] });
const options = { access: { ownerEmail: 'owner@example.test', allowGuests: true }, publishOrigin: 'https://published.example.test/nested' };
const actorFor = async (app: Awaited<ReturnType<typeof fixture>>): Promise<Actor> => {
  const signedIn = await app.auth.api.getSession({ headers: new Headers({ cookie: app.cookie }) });
  assert(signedIn);
  return { userId: app.ownerId, sessionId: signedIn.session.id, clientId: 'panel-reader-test', scopes: ['artifacts:read', 'artifacts:write', 'artifacts:publish'] };
};

test('panel snapshot resolves every scope, partitions status counts, and retains published revision references', async () => {
  const app = await fixture({ allowGuests: true });
  try {
    const actor = await actorFor(app);
    const store = createArtifactStore(app.db, options);
    const panel = createPanel(app.db, options);
    const draft = await store.create(actor, { requestId: randomUUID(), snapshot: snapshot('Alpha draft'), project: 'Álpha' });
    const pending = await store.create(actor, { requestId: randomUUID(), snapshot: snapshot('Alpha pending'), project: 'álpha', slug: 'alpha/pending' });
    await store.publish(actor, { requestId: randomUUID(), artifactId: pending.artifactId, revisionId: pending.revision.id, expectedPublicationVersion: 0 });
    const updated = await store.update(actor, { requestId: randomUUID(), artifactId: pending.artifactId, expectedRevisionId: pending.revision.id, snapshot: snapshot('Alpha revised') });
    const published = await store.create(actor, { requestId: randomUUID(), snapshot: snapshot('Beta published'), project: 'Beta' });
    const publishedHead = await store.update(actor, { requestId: randomUUID(), artifactId: published.artifactId, expectedRevisionId: published.revision.id, snapshot: snapshot('Beta published') });
    await store.publish(actor, { requestId: randomUUID(), artifactId: published.artifactId, revisionId: publishedHead.revision.id, expectedPublicationVersion: 0 });
    const loose = await store.create(actor, { requestId: randomUUID(), snapshot: snapshot('Loose draft') });
    const all = await panel.library(actor);
    assert.deepEqual(all.page.counts, { all: 4, published: 1, unpublished: 2, pending: 1 });
    assert.deepEqual(all.workspace.total, { count: 4, published: all.page.counts.published, pending: all.page.counts.pending });
    assert.deepEqual(all.workspace.unfiled, { count: 1, published: 0, pending: 0 });
    assert.deepEqual(all.workspace.projects.map(({ name, count, published, pending }) => ({ name, count, published, pending })), [{ name: 'Álpha', count: 2, published: 0, pending: 1 }, { name: 'Beta', count: 1, published: 1, pending: 0 }]);
    const publishedCard = all.page.cards.find(({ artifactId }) => artifactId === published.artifactId)!;
    assert.deepEqual(publishedCard.publication, { state: 'published', url: `https://published.example.test/a/${published.artifactId}`, version: 1, revision: { revisionId: publishedHead.revision.id, sequence: 2, createdAt: new Date(publishedHead.revision.createdAt) } });
    const card = all.page.cards.find(({ artifactId }) => artifactId === pending.artifactId)!;
    assert.deepEqual(card, { artifactId: pending.artifactId, title: 'Alpha revised', description: 'Description for Alpha revised', kind: 'text', project: 'Álpha', slug: 'alpha/pending', head: { revisionId: updated.revision.id, sequence: 2, createdAt: new Date(updated.revision.createdAt) }, publication: { state: 'pending', url: `https://published.example.test/a/${pending.artifactId}`, version: 1, revision: { revisionId: pending.revision.id, sequence: 1, createdAt: new Date(pending.revision.createdAt) } } });
    const alpha = await panel.library(actor, { scope: { kind: 'project', name: 'ÁLPHA' } });
    assert.deepEqual(alpha.page.scope, { kind: 'project', project: all.workspace.projects[0] });
    assert.deepEqual(alpha.page.counts, { all: 2, published: 0, unpublished: 1, pending: 1 });
    assert.deepEqual(alpha.page.cards.map(({ artifactId }) => artifactId).sort(), [draft.artifactId, pending.artifactId].sort());
    for (const [status, ids] of [['published', [published.artifactId]], ['pending', [pending.artifactId]], ['unpublished', [draft.artifactId, loose.artifactId]]] as const) {
      const filtered = await panel.library(actor, { status });
      assert.deepEqual(filtered.page.cards.map(({ artifactId }) => artifactId).sort(), [...ids].sort());
      assert.deepEqual(filtered.page.counts, all.page.counts);
      assert.deepEqual(filtered.workspace, all.workspace);
    }
    const unfiled = await panel.library(actor, { scope: { kind: 'unfiled' } });
    assert.deepEqual(unfiled.page.scope, { kind: 'unfiled', tally: { count: 1, published: 0, pending: 0 } });
    assert.deepEqual(unfiled.page.cards.map(({ artifactId }) => artifactId), [loose.artifactId]);
    assert.deepEqual(unfiled.page.counts, { all: 1, published: 0, unpublished: 1, pending: 0 });
    const vanished = await panel.library(actor, { scope: { kind: 'project', name: 'Gone' }, q: 'draft', status: 'published' });
    assert.deepEqual(vanished, { workspace: all.workspace, page: { scope: { kind: 'vanishedProject', name: 'Gone' }, q: 'draft', status: 'published', sort: 'updated', direction: 'desc', cards: [], counts: { all: 0, published: 0, unpublished: 0, pending: 0 }, next: null, continued: false } });
    await store.move(actor, { requestId: randomUUID(), artifactId: draft.artifactId, project: null });
    const removed = await panel.library(actor, { scope: { kind: 'project', name: 'Álpha' } });
    assert.deepEqual(removed.page.counts, { all: 1, published: 0, unpublished: 0, pending: 1 });
  } finally { await app.close(); }
});

test('recent cursor orders equal-millisecond heads by descending ID without gaps and ignores move or publish time', async (t) => {
  const app = await fixture({ allowGuests: true });
  try {
    const actor = await actorFor(app);
    const store = createArtifactStore(app.db, options);
    const panel = createPanel(app.db, options);
    const timestamp = Date.now();
    t.mock.timers.enable({ apis: ['Date'], now: timestamp });
    const created = [];
    for (let index = 0; index < 30; index++) created.push(await store.create(actor, { requestId: randomUUID(), snapshot: snapshot(`Tied ${index}`) }));
    const ordered = created.map(({ artifactId }) => artifactId).sort().reverse();
    const first = await panel.library(actor);
    assert.deepEqual(first.page.cards.map(({ artifactId }) => artifactId), ordered.slice(0, 25));
    assert.equal(first.page.next, `${timestamp}:${ordered[24]}`);
    const second = await panel.library(actor, { cursor: first.page.next! });
    assert.deepEqual(second.page.cards.map(({ artifactId }) => artifactId), ordered.slice(25));
    assert.deepEqual(second.page.counts, { all: 30, published: 0, unpublished: 30, pending: 0 });
    assert.equal(second.page.continued, true);
    assert.equal(second.page.next, null);
    const target = created.find(({ artifactId }) => artifactId === ordered[29])!;
    t.mock.timers.setTime(timestamp + 1_000);
    await store.publish(actor, { requestId: randomUUID(), artifactId: target.artifactId, revisionId: target.revision.id, expectedPublicationVersion: 0 });
    await store.move(actor, { requestId: randomUUID(), artifactId: target.artifactId, project: 'Moved' });
    assert.deepEqual((await panel.library(actor)).page.cards.map(({ artifactId }) => artifactId), ordered.slice(0, 25));
    await store.update(actor, { requestId: randomUUID(), artifactId: target.artifactId, expectedRevisionId: target.revision.id, snapshot: snapshot('Most recent') });
    assert.deepEqual((await panel.library(actor)).page.cards.map(({ artifactId }) => artifactId), [target.artifactId, ...ordered.slice(0, 24)]);
    const exact = await panel.library(actor, { q: 'Tied', cursor: `${timestamp}:${ordered[3]}` });
    assert.equal(exact.page.cards.length, 25);
    assert.equal(exact.page.next, null);
    const empty = await panel.library(actor, { cursor: `${timestamp}:0` });
    assert.deepEqual(empty.page.cards, []);
    assert.equal(empty.page.next, null);
    assert.deepEqual(empty.page.counts, { all: 30, published: 0, unpublished: 29, pending: 1 });
  } finally { t.mock.timers.reset(); await app.close(); }
});

test('workspace and pages isolate owners even for empty searches, status filters, and same-name projects', async () => {
  const app = await fixture({ allowGuests: true });
  try {
    const actor = await actorFor(app);
    const store = createArtifactStore(app.db, options);
    const panel = createPanel(app.db, options);
    await store.create(actor, { requestId: randomUUID(), snapshot: snapshot('Private owner title'), project: 'Alpha' });
    const outsider = await app.auth.api.signUpEmail({ body: { name: 'Other owner', email: 'panel-other@example.test', password: app.password } });
    await app.db.insert(artifactShare).values({ id: randomUUID(), artifactId: (await app.db.select({ id: artifact.id }).from(artifact).where(eq(artifact.ownerId, app.ownerId)).limit(1))[0]!.id, kind: 'email', value: 'panel-other@example.test', createdBy: app.ownerId, createdAt: new Date() }).onConflictDoNothing();
    await app.auth.api.signInEmail({ body: { email: 'panel-other@example.test', password: app.password } });
    const [otherSession] = await app.db.select().from(session).where(eq(session.userId, outsider.user.id));
    const other = { ...actor, userId: outsider.user.id, sessionId: otherSession.id };
    const otherStore = createArtifactStore(app.db, { ...options, access: { ...options.access, ownerEmail: 'panel-other@example.test' } });
    await otherStore.create(other, { requestId: randomUUID(), snapshot: snapshot('Other title'), project: 'alpha' });
    await otherStore.create(other, { requestId: randomUUID(), snapshot: snapshot('Other loose') });
    const own = await panel.library(actor);
    for (const query of [{ q: 'Other' }, { status: 'published' as const }, { scope: { kind: 'unfiled' as const } }]) {
      const result = await panel.library(actor, query);
      assert.deepEqual(result.workspace, own.workspace);
      assert.deepEqual(result.page.cards, []);
      assert.equal(result.workspace.total.count, 1);
      assert.equal(result.workspace.projects[0].name, 'Alpha');
    }
    const otherPage = await panel.library(other, { scope: { kind: 'project', name: 'ALPHA' } });
    assert.deepEqual(otherPage.page.cards.map(({ title }) => title), ['Other title']);
    assert.deepEqual(otherPage.page.counts, { all: 1, published: 0, unpublished: 1, pending: 0 });
    assert.deepEqual(otherPage.workspace.total, { count: 2, published: 0, pending: 0 });
    assert.equal(otherPage.workspace.projects[0].name, 'alpha');
    await assert.rejects(panel.library({ ...actor, scopes: [] }), { code: 'forbidden' });
    await assert.rejects(panel.library({ ...actor, sessionId: other.sessionId }), { code: 'forbidden' });
    await app.db.delete(session).where(eq(session.id, actor.sessionId));
    await assert.rejects(panel.library(actor), { code: 'forbidden' });
  } finally { await app.close(); }
});

test('read mode groups a page by workspace project order', () => {
  const card = (title: string, project: string | null) => ({ artifactId: title, title, project: project as ProjectName | null }) as ArtifactCard;
  const projects: Workspace['projects'] = ['Alpha', 'Beta'].map((name) => ({ name: name as ProjectName, updatedAt: new Date(0), count: 0, published: 0, pending: 0 }));
  const groups = groupCards([card('b1', 'beta'), card('u1', null), card('g1', 'Gamma'), card('a1', 'Alpha'), card('b2', 'Beta')], projects);
  assert.deepEqual(groups.map(({ project, cards }) => [project, cards.map(({ title }) => title)]), [['Alpha', ['a1']], ['Beta', ['b1', 'b2']], ['Gamma', ['g1']], [null, ['u1']]]);
  assert.deepEqual(groupCards([], projects), []);
});

test('an empty reading list says why, preferring the end of the results, then the filters, then an owner with no artifacts', () => {
  const projects: Workspace['projects'] = [{ name: 'Alpha' as ProjectName, updatedAt: new Date(0), count: 2, published: 0, pending: 0 }];
  const tally = { count: 0, published: 0, pending: 0 };
  const workspace = (count: number): Workspace => ({ total: { ...tally, count }, unfiled: tally, projects: count ? projects : [] });
  const page = (patch: Partial<LibraryPage> = {}): LibraryPage => ({ status: 'all', counts: { all: 0, published: 0, unpublished: 0, pending: 0 }, cards: [], continued: false, next: null, scope: { kind: 'all' }, q: '', sort: 'updated', direction: 'desc', ...patch });
  assert.equal(emptyList(page({ cards: [{ artifactId: 'a1' } as ArtifactCard] }), workspace(2)), undefined, 'a page with rows is not empty');
  assert.deepEqual(emptyList(page({ continued: true, q: 'x' }), workspace(0)), { kind: 'continued' });
  assert.deepEqual(emptyList(page({ q: 'x' }), workspace(0)), { kind: 'filtered' });
  assert.deepEqual(emptyList(page({ status: 'published', scope: { kind: 'vanishedProject', name: 'Gone' } }), workspace(2)), { kind: 'filtered' });
  assert.deepEqual(emptyList(page(), workspace(0)), { kind: 'noArtifacts' });
  assert.deepEqual(emptyList(page({ scope: { kind: 'vanishedProject', name: 'Gone' } }), workspace(0)), { kind: 'noArtifacts' }, 'an owner with no artifacts learns to connect tools before anything about a project');
  assert.deepEqual(emptyList(page({ scope: { kind: 'vanishedProject', name: 'Gone' } }), workspace(2)), { kind: 'emptyProject', project: 'Gone' });
  assert.deepEqual(emptyList(page({ scope: { kind: 'project', project: projects[0]! } }), workspace(2)), { kind: 'emptyProject', project: 'Alpha' });
  assert.deepEqual(emptyList(page({ scope: { kind: 'unfiled', tally } }), workspace(2)), { kind: 'empty' });
});

test('the reading list is pinned unless its cookie says rail or the older closed, and each state names the other', () => {
  assert.deepEqual([undefined, '', 'pinned', 'open', 'rail', 'closed', 'RAIL', 'sideways'].map(readListState), ['pinned', 'pinned', 'pinned', 'pinned', 'rail', 'rail', 'pinned', 'pinned']);
  assert.deepEqual(listStates.map((state) => [listToggle[state].next, listToggle[state].label]), [['rail', 'Contraer a riel'], ['pinned', 'Fijar lista']]);
});

test('a row favicon takes the initials of its first two telling words, else its first letter, else a question mark', () => {
  const cases = { 'Prompts para agentes': 'PP', 'TanStack Start y Next.js · Laboratorio': 'TS', 'La cocina de agentes · Poteto × Matt': 'LC', 'Outer loop, en simple': 'OL', 'Archivo 00': 'A', 'el ok': 'E', 'Ñandú ártico': 'ÑÁ', '日本 語': '日', '· — ·': '?', '': '?' };
  assert.deepEqual(Object.keys(cases).map(initials), Object.values(cases));
});

test('a delete link carries the page to return to only when one is given', () => {
  assert.equal(deleteHref('a/1'), '/artifacts/a%2F1/delete');
  assert.equal(deleteHref('a1', '/?project=Beta&sort=title'), '/artifacts/a1/delete?return=%2F%3Fproject%3DBeta%26sort%3Dtitle');
});

test('panel URLs validate explicit scopes and cursors and reset cursors when filters change', () => {
  const read = (query: string) => readReaderUrl(new URL(`https://panel.example.test/${query}`));
  assert.deepEqual(read('?unfiled=1&q=%20draft%20&status=unknown'), { scope: { kind: 'unfiled' }, q: 'draft', status: 'all' });
  assert.deepEqual(read('?project=%20Beta%20'), { scope: { kind: 'project', name: 'Beta' }, q: '', status: 'all' });
  assert.equal(scopeHref({ kind: 'unfiled' }), '/?unfiled=1');
  assert.equal(scopeHref({ kind: 'all' }), '/');
  const query = { scope: { kind: 'unfiled' as const }, q: 'draft', status: 'pending' as const, cursor: '1:abc' };
  assert.equal(readerHref(query), '/?unfiled=1&q=draft&status=pending');
  assert.equal(readerHref(query, { status: 'published' }), '/?unfiled=1&q=draft&status=published');
  assert.equal(readerHref(query, { cursor: '2:def' }), '/?unfiled=1&q=draft&status=pending&cursor=2%3Adef');
  for (const value of ['?project=Beta&unfiled=1', '?project=', '?unfiled=0', '?q=' + 'x'.repeat(257), '?cursor=1', '?cursor=-1:abc', '?cursor=01:abc', '?cursor=1.5:abc', '?cursor=8640000000000001:abc', '?cursor=1:']) assert.throws(() => read(value), { name: 'ZodError' }, value);
  assert.deepEqual(panelLibraryQuerySchema.parse({}), { scope: { kind: 'all' }, status: 'all', q: '' });
  assert.deepEqual(read('?project=Beta&sort=title&dir=desc'), { scope: { kind: 'project', name: 'Beta' }, q: '', status: 'all', sort: 'title', direction: 'desc' });
  assert.deepEqual(read('?sort=unknown&dir=sideways'), { scope: { kind: 'all' }, q: '', status: 'all' });
  assert.equal(readerHref({ ...query, sort: 'title', direction: 'asc' }, { status: 'all' }), '/?unfiled=1&q=draft&sort=title');
  assert.equal(readerHref({ ...query, sort: 'updated', direction: 'asc' }, { cursor: '2:def' }), '/?unfiled=1&q=draft&status=pending&dir=asc&cursor=2%3Adef');
  assert.equal(readerHref({ ...query, sort: 'revision', direction: 'desc' }, { scope: { kind: 'project', name: 'Beta' } }), '/?project=Beta&q=draft&status=pending&sort=revision');
  for (const value of ['?sort=title&cursor=1:abc', '?cursor=MQ.1:abc', '?sort=state&cursor=3.1:abc', '?sort=revision&cursor=0.1:abc', '?sort=title&cursor=_w.1:abc']) assert.throws(() => read(value), { name: 'ZodError' }, value);
  assert.deepEqual(read('?sort=state&cursor=2.1:abc').cursor, '2.1:abc');
  assert.equal(panelLibraryQuerySchema.safeParse({ status: 'unknown' }).success, false);
});

test('reader URLs round-trip scope, filters, cursor, and selection, and filter links restart the selection', () => {
  const read = (href: string) => readReaderUrl(new URL(href, 'https://panel.example.test'));
  const query = { scope: { kind: 'project' as const, name: 'Beta' }, q: 'draft', status: 'pending' as const, sort: 'state' as const, direction: 'desc' as const, cursor: '2.1:abc', artifactId: 'artifact-one' };
  const href = readerHref(query, { cursor: query.cursor, artifactId: query.artifactId });
  assert.equal(href, '/?project=Beta&q=draft&status=pending&sort=state&dir=desc&cursor=2.1%3Aabc&artifact=artifact-one');
  assert.deepEqual(read(href), query);
  assert.deepEqual(read(readerHref({ scope: { kind: 'unfiled' }, status: 'published', q: '' }, { artifactId: 'artifact-two' })), { scope: { kind: 'unfiled' }, q: '', status: 'published', artifactId: 'artifact-two' });
  assert.equal(readerHref(query, { status: 'all' }), '/?project=Beta&q=draft&sort=state&dir=desc');
  assert.equal(readerHref({ scope: { kind: 'all' }, status: 'all', q: '' }), '/');
  assert.deepEqual(read('/'), { scope: { kind: 'all' }, q: '', status: 'all' });
  for (const value of ['/?project=Beta&unfiled=1', '/?cursor=1']) assert.throws(() => read(value), { name: 'ZodError' }, value);
  assert.equal(readerHref(query, { cursor: '3.1:def', offset: 25, artifactId: 'artifact-one' }), '/?project=Beta&q=draft&status=pending&sort=state&dir=desc&cursor=3.1%3Adef&offset=25&artifact=artifact-one');
  assert.equal(readerHref(query, { offset: 25 }), '/?project=Beta&q=draft&status=pending&sort=state&dir=desc', 'an offset travels only with its cursor');
  assert.equal(readerHref(query, { at: 'last' }), '/?project=Beta&q=draft&status=pending&sort=state&dir=desc&at=last');
  assert.equal(readerHref(query, { at: 'last', artifactId: 'artifact-one' }), '/?project=Beta&q=draft&status=pending&sort=state&dir=desc&artifact=artifact-one', 'a named artifact wins over at=last');
  assert.deepEqual(read('/?cursor=1%3Aabc&offset=25&at=last&group=none&view=cards'), { scope: { kind: 'all' }, q: '', status: 'all', cursor: '1:abc', offset: 25, at: 'last' }, 'view and group are no longer read');
  for (const offset of ['0', '-25', '25.0', '025', 'x', '']) assert.equal(read(`/?cursor=1%3Aabc&offset=${offset}`).offset, undefined, offset);
  assert.equal(readerHref({ scope: { kind: 'all' }, status: 'all', q: '' }, { cursor: '1:abc', offset: 50 }), '/?cursor=1%3Aabc&offset=50');
});

test('signing in from the welcome page returns to the URL the owner asked for, without the sign-in notices', () => {
  const login = (href: string) => new URL(loginHref(new URL(href, 'https://panel.example.test')), 'https://panel.example.test');
  assert.equal(login('/').pathname, '/auth/login');
  assert.equal(login('/').searchParams.get('returnTo'), '/');
  assert.equal(login('/?project=Beta&artifact=a1').searchParams.get('returnTo'), '/?project=Beta&artifact=a1');
  assert.equal(login('/?login=failed&project=Beta').searchParams.get('returnTo'), '/?project=Beta');
  assert.equal(login('/?revoked').searchParams.get('returnTo'), '/');
});

test('read mode numbers rows from an offset that the page counts confirm and links each row to its neighbors', () => {
  const card = (artifactId: string) => ({ artifactId }) as ArtifactCard;
  const page = (cards: number, { continued, next, total }: { continued: boolean; next: boolean; total: number }) => ({ status: 'pending', counts: { all: 99, published: 0, unpublished: 0, pending: total }, cards: Array.from({ length: cards }, (_, index) => card(`c${index}`)), continued, next: next ? 'n' : null, scope: { kind: 'all' }, q: '', sort: 'updated', direction: 'desc' }) satisfies LibraryPage;
  const first = page(25, { continued: false, next: true, total: 60 });
  const middle = page(25, { continued: true, next: true, total: 60 });
  const last = page(10, { continued: true, next: false, total: 60 });
  assert.deepEqual([pageOffset(undefined, first), pageOffset(50, first)], [0, 0], 'the first page starts at zero whatever the URL says');
  assert.deepEqual([pageOffset(25, middle), pageOffset(undefined, middle), pageOffset(7, middle), pageOffset(50, middle)], [25, undefined, undefined, undefined], 'an offset that would run past the total shows no position');
  assert.deepEqual([pageOffset(50, last), pageOffset(25, last), pageOffset(75, last)], [50, undefined, undefined], 'the last page must end at the total');
  assert.equal(pageOffset(undefined, page(3, { continued: false, next: false, total: 4 })), undefined, 'a first page that disagrees with its total shows no position');
  assert.deepEqual([nextOffset(0, first), nextOffset(undefined, first), nextOffset(25, middle), nextOffset(undefined, middle)], [25, 25, 50, undefined]);
  const rows = readerRows(middle.cards.slice(0, 3), middle, 25, { row: (item) => `/${item.artifactId}`, before: '/before', after: '/after' });
  assert.deepEqual(rows.map(({ href, position, previous, next }) => [href, position, previous, next]), [['/c0', '26 de 60', '/before', '/c1'], ['/c1', '27 de 60', '/c0', '/c2'], ['/c2', '28 de 60', '/c1', '/after']]);
  assert.deepEqual(readerRows([card('c0')], middle, undefined, { row: (item) => `/${item.artifactId}`, before: undefined, after: undefined }).map(({ position, previous, next }) => [position, previous, next]), [[undefined, undefined, undefined]]);
  assert.deepEqual(detachedRow(card('far'), '/far'), { card: card('far'), href: '/far', position: undefined, previous: undefined, next: undefined });
});

test('the reading strip has one segment per row in display order, toned by project, with a gap where the project changes', () => {
  const card = (title: string, project: string | null) => ({ artifactId: `id-${title}`, title, project: project as ProjectName | null }) as ArtifactCard;
  const projects: Workspace['projects'] = ['Alpha', 'Beta'].map((name) => ({ name: name as ProjectName, updatedAt: new Date(0), count: 0, published: 0, pending: 0 }));
  const tone = projectTones(projects);
  const page = { status: 'all', counts: { all: 5, published: 0, unpublished: 5, pending: 0 }, cards: [], continued: false, next: null, scope: { kind: 'all' }, q: '', sort: 'updated', direction: 'desc' } satisfies LibraryPage;
  const cards = groupCards([card('b1', 'beta'), card('u1', null), card('a1', 'Alpha'), card('b2', 'Beta'), card('u2', null)], projects).flatMap((group) => group.cards);
  const rows = readerRows(cards, page, 0, { row: (item) => `/?artifact=${item.artifactId}`, before: undefined, after: undefined });
  const strip = readingStrip(rows, tone);
  assert.deepEqual(strip.map(({ artifactId, href }) => [artifactId, href]), rows.map(({ card: { artifactId }, href }) => [artifactId, href]), 'segments follow the rows and link where they link');
  assert.deepEqual(strip.map(({ title, tone: segmentTone, gap }) => [title, segmentTone, gap]), [['a1', tone('Alpha'), false], ['b1', tone('Beta'), true], ['b2', tone('Beta'), false], ['u1', undefined, true], ['u2', undefined, false]], 'Sin proyecto has no tone, and project spelling does not open a gap');
  assert.deepEqual(readingStrip([], tone), []);
});

test('the workspace counts every publication state and dates each project by its newest head revision', async (t) => {
  const app = await fixture({ allowGuests: true });
  try {
    const actor = await actorFor(app);
    const store = createArtifactStore(app.db, options);
    const panel = createPanel(app.db, options);
    const workspace = async () => (await panel.library(actor)).workspace;
    assert.deepEqual(await workspace(), { total: { count: 0, published: 0, pending: 0 }, unfiled: { count: 0, published: 0, pending: 0 }, projects: [] });
    const timestamp = Date.now();
    t.mock.timers.enable({ apis: ['Date'], now: timestamp });
    const alpha: Awaited<ReturnType<typeof store.create>>[] = [];
    const loose: Awaited<ReturnType<typeof store.create>>[] = [];
    for (let index = 0; index < 4; index++) {
      alpha.push(await store.create(actor, { requestId: randomUUID(), snapshot: snapshot(`Alpha ${index}`), project: index ? 'álpha' : 'Álpha' }));
      loose.push(await store.create(actor, { requestId: randomUUID(), snapshot: snapshot(`Loose ${index}`) }));
    }
    const beta = await store.create(actor, { requestId: randomUUID(), snapshot: snapshot('Beta draft'), project: 'Beta' });
    await store.publish(actor, { requestId: randomUUID(), artifactId: alpha[0].artifactId, revisionId: alpha[0].revision.id, expectedPublicationVersion: 0 });
    await store.publish(actor, { requestId: randomUUID(), artifactId: alpha[1].artifactId, revisionId: alpha[1].revision.id, expectedPublicationVersion: 0 });
    t.mock.timers.setTime(timestamp + 1_000);
    await store.update(actor, { requestId: randomUUID(), artifactId: alpha[1].artifactId, expectedRevisionId: alpha[1].revision.id, snapshot: snapshot('Newest Alpha') });
    const result = await workspace();
    assert.deepEqual(result.total, { count: 9, published: 1, pending: 1 });
    assert.deepEqual(result.unfiled, { count: 4, published: 0, pending: 0 });
    assert.deepEqual(result.projects, [
      { name: 'Álpha', count: 4, published: 1, pending: 1, updatedAt: new Date(timestamp + 1_000) },
      { name: 'Beta', count: 1, published: 0, pending: 0, updatedAt: new Date(timestamp) },
    ]);
    t.mock.timers.setTime(timestamp + 2_000);
    await store.update(actor, { requestId: randomUUID(), artifactId: beta.artifactId, expectedRevisionId: beta.revision.id, snapshot: snapshot('Newest Beta') });
    assert.deepEqual((await workspace()).projects.map(({ name, updatedAt }) => ({ name, updatedAt })), [{ name: 'Álpha', updatedAt: new Date(timestamp + 1_000) }, { name: 'Beta', updatedAt: new Date(timestamp + 2_000) }], 'Projects keep name order while their update times change');
    t.mock.timers.setTime(timestamp + 3_000);
    await store.publish(actor, { requestId: randomUUID(), artifactId: loose[0].artifactId, revisionId: loose[0].revision.id, expectedPublicationVersion: 0 });
    await store.move(actor, { requestId: randomUUID(), artifactId: loose[0].artifactId, project: 'Beta' });
    assert.deepEqual((await workspace()).projects[1], { name: 'Beta', count: 2, published: 1, pending: 0, updatedAt: new Date(timestamp + 2_000) }, 'Move and publication times do not become update time');
  } finally { t.mock.timers.reset(); await app.close(); }
});

test('detail reads one selected snapshot, light history and real client names', async () => {
  const app = await fixture({ allowGuests: true });
  try {
    const actor = await actorFor(app);
    await app.db.insert(schema.oauthClient).values({ id: 'different-primary-key', clientId: actor.clientId, name: 'Authoring client', redirectUris: [] });
    await app.db.insert(schema.oauthClient).values({ id: 'nullable-name-key', clientId: 'nullable-name-client', name: null, redirectUris: [] });
    const store = createArtifactStore(app.db, options);
    const first = await store.create(actor, { requestId: randomUUID(), snapshot: snapshot('First'), project: 'Alpha' });
    const revisions = [first.revision];
    for (let sequence = 2; sequence <= 7; sequence++) {
      const next = await store.update({ ...actor, clientId: sequence === 7 ? 'unregistered-client' : sequence === 6 ? 'nullable-name-client' : actor.clientId }, { requestId: randomUUID(), artifactId: first.artifactId, expectedRevisionId: revisions.at(-1)!.id, snapshot: snapshot(`Revision ${sequence}`) });
      revisions.push(next.revision);
    }
    await store.publish(actor, { requestId: randomUUID(), artifactId: first.artifactId, revisionId: first.revision.id, expectedPublicationVersion: 0 });
    const queries: string[] = [];
    const db = drizzle(app.client, { schema, logger: { logQuery(query) { queries.push(query); } } });
    const panel = createPanel(db, options);
    const input = { artifactId: first.artifactId, revisionId: revisions[1].id, includeComparison: false };
    const result = await panel.artifact(actor, input);
    assert.equal(queries.filter((query) => query.startsWith('select') && query.includes('"snapshot"')).length, 1);
    assert.deepEqual(result.workspace.total, { count: 1, published: 0, pending: 1 });
    assert.deepEqual(result.detail.selected, { revision: revisions[1], author: { clientId: actor.clientId, name: 'Authoring client' } });
    assert.equal(result.detail.createdAt.toISOString(), first.revision.createdAt);
    assert.equal(result.detail.slug, null);
    assert.equal(result.detail.head.revisionId, revisions[6].id);
    assert.deepEqual(result.detail.publication, { revision: { revisionId: first.revision.id, sequence: 1, createdAt: new Date(first.revision.createdAt) }, version: 1, url: `https://published.example.test/a/${first.artifactId}` });
    assert.deepEqual(result.detail.history.entries.map(({ sequence }) => sequence), [7, 6, 5, 4, 3]);
    assert.deepEqual(result.detail.history.entries[0].author, { clientId: 'unregistered-client', name: null });
    assert.deepEqual(result.detail.history.entries[1].author, { clientId: 'nullable-name-client', name: null });
    assert.equal(result.detail.history.olderBefore, 3);
    assert.equal(result.detail.history.before, null);
    assert.equal(result.detail.compared?.revisionId, first.revision.id);
    assert.equal(result.detail.comparison, null);
    assert.deepEqual(result.detail.choices.map(({ sequence }) => sequence), [7, 6, 5, 4, 3, 2, 1]);
    assert(result.detail.history.entries.every((entry) => !('snapshot' in entry)));
    queries.length = 0;
    const explicit = await panel.artifact(actor, { ...input, compareTo: revisions[5].id });
    assert.equal(explicit.detail.compared?.sequence, 6);
    assert.equal(explicit.detail.comparison, null);
    assert.equal(queries.filter((query) => query.startsWith('select') && query.includes('"snapshot"')).length, 1);
    queries.length = 0;
    const compared = await panel.artifact(actor, { ...input, compareTo: revisions[5].id, includeComparison: true });
    assert.equal(queries.filter((query) => query.startsWith('select') && query.includes('"snapshot"')).length, 2);
    assert.equal(compared.detail.comparison?.content.before.text, 'Revision 6');
    assert.equal(compared.detail.comparison?.content.after.text, 'Revision 2');
    const older = await panel.artifact(actor, { ...input, before: 3, compareTo: revisions[1].id });
    assert.deepEqual(older.detail.history.entries.map(({ sequence }) => sequence), [2, 1]);
    assert.equal(older.detail.history.olderBefore, null);
    assert.equal(older.detail.compared?.sequence, 1);
    assert.deepEqual(older.detail.choices.map(({ sequence }) => sequence), [7, 2, 1]);
  } finally { await app.close(); }
});

test('detail comparison falls through self, publication, head, parent, and the current history page', async () => {
  const app = await fixture({ allowGuests: true });
  try {
    const actor = await actorFor(app);
    const store = createArtifactStore(app.db, options);
    const panel = createPanel(app.db, options);
    const first = await store.create(actor, { requestId: randomUUID(), snapshot: snapshot('One') });
    const input = { artifactId: first.artifactId, includeComparison: true };
    const single = await panel.artifact(actor, input);
    assert.equal(single.detail.compared, null);
    assert.equal(single.detail.comparison, null);
    const second = await store.update(actor, { requestId: randomUUID(), artifactId: first.artifactId, expectedRevisionId: first.revision.id, snapshot: snapshot('Two') });
    const head = await panel.artifact(actor, { ...input, revisionId: first.revision.id, compareTo: first.revision.id });
    assert.equal(head.detail.compared?.sequence, 2);
    const parent = await panel.artifact(actor, { ...input, before: 1, compareTo: second.revision.id });
    assert.deepEqual(parent.detail.history.entries, []);
    assert.equal(parent.detail.compared?.sequence, 1);
    assert.equal(parent.detail.comparison?.content.before.text, 'One');
    const detachedId = randomUUID();
    await app.db.insert(schema.artifactRevision).values({ id: detachedId, artifactId: first.artifactId, parentRevisionId: null, sequence: 3, authorUserId: actor.userId, authorClientId: actor.clientId, createdAt: new Date(), sha256: second.revision.sha256, ...revisionMetadata(second.revision.snapshot), snapshot: JSON.stringify(second.revision.snapshot) });
    await app.db.update(schema.artifact).set({ headRevisionId: detachedId }).where(eq(schema.artifact.id, first.artifactId));
    const history = await panel.artifact(actor, input);
    assert.equal(history.detail.compared?.sequence, 2);
    await store.publish(actor, { requestId: randomUUID(), artifactId: first.artifactId, revisionId: detachedId, expectedPublicationVersion: 0 });
    const selfPublication = await panel.artifact(actor, input);
    assert.equal(selfPublication.detail.compared?.sequence, 2);
  } finally { await app.close(); }
});

test('detail rejects invalid IDs, another artifact or owner, missing scope, and revoked sessions', async () => {
  const app = await fixture({ allowGuests: true });
  try {
    const actor = await actorFor(app);
    const store = createArtifactStore(app.db, options);
    const panel = createPanel(app.db, options);
    const own = await store.create(actor, { requestId: randomUUID(), snapshot: snapshot('Own') });
    const otherArtifact = await store.create(actor, { requestId: randomUUID(), snapshot: snapshot('Other artifact') });
    const input = { artifactId: own.artifactId, includeComparison: false };
    for (const patch of [{ revisionId: '' }, { compareTo: '' }, { before: 0 }, { before: 1.5 }]) await assert.rejects(panel.artifact(actor, { ...input, ...patch }), { name: 'ZodError' });
    for (const patch of [{ artifactId: 'missing' }, { revisionId: 'missing' }, { compareTo: 'missing' }, { revisionId: otherArtifact.revision.id }, { compareTo: otherArtifact.revision.id }]) await assert.rejects(panel.artifact(actor, { ...input, ...patch }), { code: 'not_found' });
    const outsider = await app.auth.api.signUpEmail({ body: { name: 'Other owner', email: 'detail-other@example.test', password: app.password } });
    await app.db.insert(artifactShare).values({ id: randomUUID(), artifactId: (await app.db.select({ id: artifact.id }).from(artifact).where(eq(artifact.ownerId, app.ownerId)).limit(1))[0]!.id, kind: 'email', value: 'detail-other@example.test', createdBy: app.ownerId, createdAt: new Date() }).onConflictDoNothing();
    await app.auth.api.signInEmail({ body: { email: 'detail-other@example.test', password: app.password } });
    const [otherSession] = await app.db.select().from(session).where(eq(session.userId, outsider.user.id));
    const other = { ...actor, userId: outsider.user.id, sessionId: otherSession.id };
    await assert.rejects(panel.artifact(other, input), { code: 'not_found' });
    await assert.rejects(panel.artifact({ ...actor, sessionId: other.sessionId }, input), { code: 'forbidden' });
    await assert.rejects(panel.artifact({ ...actor, scopes: [] }, input), { code: 'forbidden' });
    await app.db.delete(session).where(eq(session.id, actor.sessionId));
    await assert.rejects(panel.artifact(actor, input), { code: 'forbidden' });
  } finally { await app.close(); }
});

test('detail URLs preserve selection and cursors without rewriting the default preview URL', () => {
  const read = (query: string) => readDetailUrl('artifact-one', new URL(`https://panel.example.test/artifacts/artifact-one${query}`));
  assert.equal(read('').tab, 'preview');
  assert.equal(read('?tab=unknown').tab, 'preview');
  const state = read('?revisionId=second&compareTo=first&before=3&tab=files');
  assert.deepEqual(detailQuery(state), { artifactId: 'artifact-one', revisionId: 'second', compareTo: 'first', before: 3, includeComparison: false });
  assert.equal(detailQuery(read('?tab=compare')).includeComparison, true);
  assert.equal(detailHref(state, { tab: 'compare' }), '/artifacts/artifact-one?revisionId=second&compareTo=first&before=3&tab=compare');
  assert.equal(detailHref(state, { revisionId: 'first', before: undefined, tab: 'preview' }), '/artifacts/artifact-one?revisionId=first');
  assert.equal(previewHref('artifact-one', 'second'), '/artifacts/artifact-one/preview?revisionId=second');
  assert.equal(exportHref('artifact-one', 'second'), '/artifacts/artifact-one/export?revisionId=second');
  for (const query of ['?revisionId=', '?compareTo=', '?before=', '?before=invalid']) assert.throws(() => read(query), { name: 'ZodError' });
});
