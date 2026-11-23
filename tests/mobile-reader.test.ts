import assert from 'node:assert/strict';
import { test } from 'node:test';
import { eq } from 'drizzle-orm';
import { createArtifactHttpClient, HttpError, type LibraryResult } from '../packages/client/src/index.ts';
import type { Snapshot } from '../packages/contracts/src/index.ts';
import { user } from '../packages/db/src/schema.ts';
import { publicationState } from '../apps/mobile/src/library.ts';
import { firstPage, nextPages, type Tail } from '../apps/mobile/src/pages.ts';
import { publishIntent } from '../apps/mobile/src/publish.ts';
import { documentNotice, grantEvent, grantFailure, httpFailure, navigationOf, nextChrome, nextDocument, opening, positionText, previewOf, publishableOf, readerPages, readerRows, readingOrder, readingPage, sharedPreviewOf, sharedRows, wantsMore, webViewFailure, type Chrome, type DocumentEvent, type DocumentLoad, type ReaderRow } from '../apps/mobile/src/reader.ts';
import { joinSections, sectionPage, type LibraryItem } from '../apps/mobile/src/reading-list.ts';
import { notices, SessionEnded } from '../apps/mobile/src/session-state.ts';
import { fixture, grant } from './helpers.ts';

const origin = 'https://artifacts-view.yersonargotev.workers.dev';
const head = { revisionId: 'r2', sequence: 2, createdAt: '2026-11-01T00:00:00.000Z' };
const item = (artifactId: string, project: string | null, publication: LibraryItem['publication'] = { state: 'unpublished' }): LibraryItem =>
  ({ artifactId, title: artifactId, description: '', kind: 'html', project, slug: null, head, publication });
const page = (items: LibraryItem[], nextCursor: string | null = null): LibraryResult => ({
  items, nextCursor,
  counts: { all: 9, published: 2, unpublished: 5, pending: 2 },
  total: { count: 9, published: 2, pending: 2 },
  unfiled: { count: 1, published: 0, pending: 0 },
  projects: ['Alpha', 'Beta'].map((name) => ({ name, count: 3, published: 0, pending: 0, updatedAt: '2026-11-01T00:00:00.000Z' })),
});
const ids = (items: readonly { artifactId: string }[]) => items.map(({ artifactId }) => artifactId);
const navigate = (url: string, isTopFrame: boolean, navigationType = 'other') => navigationOf({ url, isTopFrame, navigationType }, origin);

test('the reader loads only the publication origin, sends tapped links and top-frame moves to a browser tab, and refuses the rest', () => {
  assert.equal(navigate(`${origin}/preview?code=abc`, true), 'load');
  assert.equal(navigate(`${origin}/p/a1/r/r2/content?view=static`, false), 'load', 'the iframe content');
  assert.equal(navigate(origin, true), 'load');
  assert.equal(navigate('about:blank', false), 'load');
  assert.equal(navigate('about:srcdoc', false), 'load');
  assert.equal(navigate('https://example.com/docs', true), 'browser');
  assert.equal(navigate('http://example.com/', false, 'click'), 'browser', 'a link tapped inside the iframe');
  assert.equal(navigate('https://tracker.example.com/frame', false), 'refuse', 'an iframe that loads another site by itself');
  for (const url of ['mailto:someone@example.com', 'tel:+34600000000', 'artifacts://open', 'javascript:alert(1)', 'data:text/html,hi', 'file:///etc/hosts']) {
    assert.equal(navigate(url, true, 'click'), 'refuse', url);
  }
  assert.equal(navigationOf({ url: 'https://example.com/docs' }, origin), 'refuse', 'Android reports neither the frame nor the navigation type');
  assert.equal(navigationOf({ url: `${origin}/p/a1/r/r2/content` }, origin), 'load', 'Android still loads the publication origin');
  for (const url of [`${origin}.evil.test/p`, `${origin}@evil.test/`, `${origin}:8443/p`, origin.replace('https:', 'http:')]) {
    assert.notEqual(navigate(url, true), 'load', url);
  }
});

test('the reader steps over the rows in the order the grouped list shows them', () => {
  const scope = { kind: 'all' } as const;
  const first = sectionPage(page([item('b1', 'Beta'), item('u1', null), item('a1', 'Alpha')], 'c1'), scope);
  const loaded = nextPages(nextPages(firstPage(first), { kind: 'requested' }), { kind: 'loaded', cursor: 'c1', page: sectionPage(page([item('u2', null), item('a2', 'Alpha')]), scope) });
  assert.deepEqual(ids(readingOrder(joinSections(loaded.items))), ['a1', 'b1', 'u1', 'a2', 'u2'], 'each page groups by project, so the order is not the raw row order');
  assert.deepEqual(readingOrder([]), []);
});

test('a library row carries what publishing needs, so the reader offers Publicar only when the head is not the published revision', () => {
  const unpublished = publishableOf(item('a1', null));
  assert.equal(publicationState(unpublished), 'unpublished');
  assert.deepEqual(publishIntent(unpublished, 'request-1'), { input: { requestId: 'request-1', artifactId: 'a1', revisionId: 'r2', expectedPublicationVersion: 0 }, sequence: 2 });

  const url = 'https://artifacts-view.yersonargotev.workers.dev/a/a1';
  const published = publishableOf(item('a1', null, { state: 'published', url, version: 3, revision: head }));
  assert.deepEqual(published.publication, { revisionId: 'r2', version: 3, url });
  assert.equal(publicationState(published), 'published');
  assert.equal(publishIntent(published, 'request-2'), undefined);

  const pending = publishableOf(item('a1', null, { state: 'pending', url, version: 3, revision: { revisionId: 'r1', sequence: 1, createdAt: head.createdAt } }));
  assert.equal(publicationState(pending), 'pending');
  assert.deepEqual(publishIntent(pending, 'request-3')?.input, { requestId: 'request-3', artifactId: 'a1', revisionId: 'r2', expectedPublicationVersion: 3 });
});

test('a document asks for a grant, loads it, and shows it; a retry asks for a new grant and the old attempt is ignored', () => {
  const run = (events: DocumentEvent[], from: DocumentLoad = opening) => events.reduce(nextDocument, from);
  const url = `${origin}/preview?code=one`;
  assert.deepEqual(run([{ kind: 'granted', attempt: 1, url }]), { kind: 'loading', attempt: 1, url });
  assert.deepEqual(run([{ kind: 'granted', attempt: 1, url }, { kind: 'loaded', attempt: 1 }]), { kind: 'shown', attempt: 1, url });

  const offline = run([{ kind: 'failed', attempt: 1, reason: 'offline', message: 'x' }]);
  assert.deepEqual(offline, { kind: 'failed', attempt: 1, reason: 'offline', message: 'x' });
  const retried = run([{ kind: 'retried' }], offline);
  assert.deepEqual(retried, { kind: 'granting', attempt: 2 });
  assert.deepEqual(run([{ kind: 'granted', attempt: 1, url }, { kind: 'failed', attempt: 1, reason: 'rejected', message: 'late' }], retried), retried, 'results of a superseded attempt change nothing');
  const second = `${origin}/preview?code=two`;
  assert.deepEqual(run([{ kind: 'granted', attempt: 2, url: second }, { kind: 'loaded', attempt: 2 }], retried), { kind: 'shown', attempt: 2, url: second });

  const shown = run([{ kind: 'granted', attempt: 1, url }, { kind: 'loaded', attempt: 1 }]);
  assert.deepEqual(run([{ ...httpFailure(401), attempt: 1 }], shown), { kind: 'failed', attempt: 1, reason: 'rejected', message: 'HTTP 401' }, 'an HTTP error after the load still fails the page');
  assert.deepEqual(run([{ ...httpFailure(403), attempt: 1 }, { kind: 'loaded', attempt: 1 }], run([{ kind: 'granted', attempt: 1, url }])).kind, 'failed', 'a load that follows an HTTP error does not hide it');
});

test('a grant off the publication origin is refused before the WebView loads it', () => {
  assert.deepEqual(grantEvent(3, `${origin}/preview?code=a`, origin), { kind: 'granted', attempt: 3, url: `${origin}/preview?code=a` });
  const refused = grantEvent(3, 'https://evil.test/preview?code=a', origin);
  assert.equal(refused.kind === 'failed' && refused.reason, 'rejected');
});

test('grant and WebView failures read as offline or rejected, and an expired session ends it', () => {
  assert.deepEqual(grantFailure(new HttpError(0, 'network_error', 'The server request failed')), { kind: 'failed', reason: 'offline', message: 'The server request failed' });
  assert.deepEqual(grantFailure(new HttpError(0, 'timeout', 'timed out')), { kind: 'failed', reason: 'offline', message: 'timed out' });
  assert.deepEqual(grantFailure(new HttpError(404, 'not_found', 'Artifact not found')), { kind: 'failed', reason: 'rejected', message: 'Artifact not found' });
  assert.deepEqual(grantFailure(new HttpError(401, 'unauthenticated', 'A valid bearer token is required')), { kind: 'unauthorized', notice: notices.expired });
  assert.deepEqual(grantFailure(new SessionEnded()), { kind: 'unauthorized' });

  assert.equal(webViewFailure({ domain: 'NSURLErrorDomain', code: -1009, description: 'd' }).reason, 'offline', 'iOS not connected');
  assert.equal(webViewFailure({ code: -2, description: 'd' }).reason, 'offline', 'Android host lookup');
  assert.deepEqual(webViewFailure({ domain: 'NSURLErrorDomain', code: -1202, description: 'The certificate is invalid' }), { kind: 'failed', reason: 'rejected', message: 'The certificate is invalid' });
  assert.equal(webViewFailure({ domain: 'WebKitErrorDomain', code: -1009, description: 'd' }).reason, 'rejected');
  assert.equal(webViewFailure({ code: -11, description: 'SSL' }).reason, 'rejected');

  assert.equal(documentNotice({ reason: 'offline', message: 'x' }), 'Sin conexión. Conéctate para leer este artefacto.');
  assert.equal(documentNotice(httpFailure(500)), 'No se pudo abrir este artefacto: HTTP 500');
});

test('the chrome hides after the finger moves up the threshold, returns after it moves down, and counts from where the finger turned', () => {
  const travel = (points: number[], from: Chrome = { shown: true, anchor: points[0]! }) => points.reduce(nextChrome, from);
  assert.equal(travel([500, 490, 480]).shown, true, 'less than 24 points up');
  assert.equal(travel([500, 476]).shown, false);
  assert.equal(travel([500, 476, 490]).shown, false, 'less than 24 points back down');
  assert.equal(travel([500, 476, 300, 320, 324]).shown, true, 'down 24 from the highest point');
  assert.equal(travel([500, 600, 580, 576]).shown, false, 'up 24 from the lowest point');
});

test('the pager shows its position, ends with a loading page while rows remain, and asks for more near the last loaded row', () => {
  const rows = readerRows([item('a1', null), item('a2', null), item('a3', null)], { kind: 'end' }).items;
  const more: Tail = { kind: 'more', cursor: 'c1' };
  assert.equal(positionText(0, 40, 3), '1 de 40');
  assert.equal(positionText(2, 0, 3), '3 de 3', 'without a count the loaded rows are the total');
  assert.equal(readerPages(rows, { kind: 'end' }).length, rows.length, 'no loading page after the last row');
  assert.equal(readerPages(rows, more).length, rows.length + 1, 'a loading page follows the loaded rows');
  assert.equal(wantsMore(2, rows.length, more), true, 'the last loaded row asks for more');
  assert.equal(wantsMore(0, rows.length, more), false, 'an earlier row does not');
  for (const tail of [{ kind: 'loading', cursor: 'c1' }, { kind: 'failed', cursor: 'c1', error: new HttpError(0, 'network_error', 'x') }, { kind: 'end' }] satisfies Tail[]) {
    assert.equal(wantsMore(2, rows.length, tail), false, tail.kind);
  }
});

test('a row loaded before the artifact was revised: the document, the header and Publicar name the row\'s revision, and a read after publishing moves all three to the head', async () => {
  const app = await fixture({ transport: 'rest' });
  try {
    const client = createArtifactHttpClient({ resource: app.config.resource, accessToken: (await grant(app, 'openid profile offline_access artifacts:read artifacts:write artifacts:publish')).access_token });
    const snapshot = (text: string): Snapshot => ({ metadata: { title: 'Plan', description: '' }, content: { kind: 'html', text }, files: [] });
    const created = await client.create({ requestId: 'reader-create', snapshot: snapshot('<h1>One</h1>') });
    const [row] = (await client.library({})).items;
    assert(row);
    const revised = await client.update({ requestId: 'reader-revise', artifactId: created.artifactId, expectedRevisionId: created.revision.id, snapshot: snapshot('<h1>Two</h1>') });

    const shown = publishableOf(row);
    assert.deepEqual(shown.revision, { sequence: 1, createdAt: created.revision.createdAt }, 'the header dates the row\'s revision');
    const document = await client.preview(previewOf(shown));
    const intent = publishIntent(shown, 'reader-publish');
    assert.equal(document.revisionId, created.revision.id, 'the document is the revision the header names, not the newer head');
    assert.deepEqual({ sequence: shown.revision.sequence, published: intent?.input.revisionId, asked: intent?.sequence }, { sequence: 1, published: document.revisionId, asked: 1 }, 'Rev. 1 is on screen and Publicar publishes it');

    await client.publish(intent!.input);
    const reread = await client.read({ artifactId: created.artifactId, response: 'compact' });
    assert.equal(reread.revision.createdAt, revised.revision.createdAt, 'after the read the header dates the head it shows');
    assert.deepEqual({ sequence: reread.revision.sequence, document: (await client.preview(previewOf(reread))).revisionId, publishes: publishIntent(reread, 'reader-publish-2')?.input.revisionId }, { sequence: 2, document: revised.revision.id, publishes: revised.revision.id });
  } finally { await app.close(); }
});

test('the reader keeps the rows it opened on when the list loads again, and loads the next page itself', () => {
  const scope = { kind: 'all' } as const;
  const order = (data: LibraryResult) => readingOrder(joinSections(firstPage(sectionPage(data, scope)).items));
  const cached = page([item('a1', 'Alpha'), item('b1', 'Beta')], 'c1');
  const rows = readerRows(order(cached), firstPage(sectionPage(cached, scope)).tail);
  const start = rows.items.findIndex(({ item }) => item.artifactId === 'b1');
  assert.deepEqual(ids(order(page([item('n1', 'Alpha'), item('a1', 'Alpha'), item('b1', 'Beta')], 'c2'))), ['n1', 'a1', 'b1'], 'the fresh list moved every row down');

  const reader = (events: Parameters<typeof nextPages<ReaderRow>>[1][]) => events.reduce(nextPages<ReaderRow>, firstPage(rows));
  const onScreen = ({ items, tail }: ReturnType<typeof reader>, at: number) => { const shown = readerPages(items, tail)[at]; return shown?.kind === 'artifact' ? shown.row.item.artifactId : shown?.kind; };
  assert.equal(onScreen(reader([]), start), 'b1', 'the artifact on screen stays the one the owner opened');
  const next = readingPage(sectionPage(page([item('u2', null), item('a2', 'Alpha')]), scope));
  const stepped = reader([{ kind: 'requested' }, { kind: 'loaded', cursor: 'c1', page: next }]);
  assert.deepEqual(ids(stepped.items.map(({ item }) => item)), ['a1', 'b1', 'a2', 'u2'], 'the next page follows in reading order');
  assert.deepEqual([onScreen(stepped, start), onScreen(stepped, start + 1)], ['b1', 'a2'], 'a swipe past the last loaded row reaches the next page');

  assert.deepEqual(readerRows([], { kind: 'loading', cursor: 'c1' }), { items: [], nextCursor: 'c1' }, 'a page the list is still loading is one the reader asks for itself');
  assert.deepEqual(readerRows([], { kind: 'failed', cursor: 'c1', error: new HttpError(0, 'network_error', 'x') }).nextCursor, 'c1');
  assert.equal(readerRows([], { kind: 'end' }).nextCursor, null);
});

test('a shared user reads the published revision through the same reader, even when the owner has a newer head', async () => {
  const app = await fixture({ transport: 'rest', allowGuests: true });
  try {
    const scope = 'openid profile offline_access artifacts:read artifacts:write artifacts:publish';
    const owner = createArtifactHttpClient({ resource: app.config.resource, accessToken: (await grant(app, scope)).access_token });
    const snapshot = (text: string): Snapshot => ({ metadata: { title: 'Plan', description: '' }, content: { kind: 'html', text }, files: [] });
    const created = await owner.create({ requestId: 'shared-create', snapshot: snapshot('<h1>One</h1>') });
    await owner.publish({ requestId: 'shared-publish', artifactId: created.artifactId, revisionId: created.revision.id, expectedPublicationVersion: 0 });
    const head = await owner.update({ requestId: 'shared-revise', artifactId: created.artifactId, expectedRevisionId: created.revision.id, snapshot: snapshot('<h1>Two</h1>') });
    await owner.share({ requestId: 'shared-share', artifactId: created.artifactId, email: 'lectora@example.test' });
    const signedUp = await app.auth.api.signUpEmail({ body: { name: 'Lectora', email: 'lectora@example.test', password: app.password } });
    await app.db.update(user).set({ emailVerified: true }).where(eq(user.id, signedUp.user.id));
    const signIn = await app.auth.api.signInEmail({ body: { email: 'lectora@example.test', password: app.password }, returnHeaders: true });
    const cookie = signIn.headers.getSetCookie().map((value) => value.split(';')[0]).join('; ');
    const guest = createArtifactHttpClient({ resource: app.config.resource, accessToken: (await grant({ ...app, cookie }, scope)).access_token });

    const rows = sharedRows((await guest.listSharedWithMe()).items);
    assert.deepEqual(rows.nextCursor, null, 'the reader never asks for another page of shared rows');
    const [page] = readerPages(rows.items, { kind: 'end' });
    assert(page?.kind === 'artifact' && page.row.access === 'shared');
    assert.equal((await guest.preview(sharedPreviewOf(page.row.item))).revisionId, created.revision.id, 'the document is the published revision');
    await assert.rejects(guest.preview({ artifactId: created.artifactId, revisionId: head.revision.id }), (error: unknown) => error instanceof HttpError && error.code === 'not_found', 'naming the head the owner reads fails for a shared user');
  } finally { await app.close(); }
});
