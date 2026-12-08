import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { publicationGrant, session, user } from '../packages/db/src/schema.ts';
import { createArtifactStore } from '../packages/artifacts/src/index.ts';
import { consumeGrantSchema, consumePreviewSchema, type Actor, type Snapshot } from '../packages/contracts/src/index.ts';
import { createPublicationApp } from '../apps/publication/src/http.ts';
import { documentPolicy, staticHtmlNotice } from '../apps/publication/src/document.ts';
import { artifactErrorResponse, panelActor, previewReadSchema, publicationReadSchema, publicationServiceAuthorized } from '../apps/dashboard/src/publication.ts';
import { fixture, historicalSignIn } from './helpers.ts';

const publishOrigin = 'https://published.example.test';
const first: Snapshot = { metadata: { title: 'Draft plan', description: '' }, content: { kind: 'html', text: '<h1>First</h1><script>window.ran = 1</script>' }, files: [{ path: 'notes.txt', mediaType: 'text/plain', encoding: 'utf8', data: 'notes' }] };
const second: Snapshot = { ...first, content: { kind: 'html', text: '<h1>Second</h1>' } };
const chrome = 'Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/154.0.0.0 Mobile Safari/537.36';
const iosWebView = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';
const androidWebView = 'Mozilla/5.0 (Linux; Android 15; Pixel 9; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/154.0.0.0 Mobile Safari/537.36';

async function setup() {
  const app = await fixture({ allowGuests: true });
  const signedIn = await app.auth.api.getSession({ headers: new Headers({ cookie: app.cookie }) });
  assert(signedIn);
  const owner: Actor = { userId: app.ownerId, sessionId: signedIn.session.id, clientId: 'mobile-app', scopes: ['artifacts:read', 'artifacts:write', 'artifacts:publish'] };
  const store = createArtifactStore(app.db, { access: app.config.access, publishOrigin });
  const created = await app.auth.api.signUpEmail({ body: { name: 'Guest', email: 'guest@example.test', password: app.password } });
  await app.db.update(user).set({ emailVerified: true }).where(eq(user.id, created.user.id));
  await historicalSignIn(app, 'guest@example.test');
  const [guestSession] = await app.db.select().from(session).where(eq(session.userId, created.user.id));
  const guest = panelActor({ userId: created.user.id, sessionId: guestSession!.id, name: 'Guest', clientId: 'mobile-app', scopes: [], expiresAt: guestSession!.expiresAt });
  async function artifact() {
    const one = await store.create(owner, { requestId: randomUUID(), snapshot: first });
    const two = await store.update(owner, { requestId: randomUUID(), artifactId: one.artifactId, expectedRevisionId: one.revision.id, snapshot: second });
    return { artifactId: one.artifactId, firstId: one.revision.id, headId: two.revision.id };
  }
  const publish = (artifactId: string, revisionId: string, expectedPublicationVersion = 0) => store.publish(owner, { requestId: randomUUID(), artifactId, revisionId, expectedPublicationVersion });
  const share = (artifactId: string) => store.share(owner, { requestId: randomUUID(), artifactId, email: 'guest@example.test' });
  async function redeem(actor: Actor, artifactId: string, revisionId?: string) {
    const grant = await store.issuePreviewGrant(actor, { artifactId, revisionId });
    const parameters = new URL(grant.url).searchParams;
    return { grant, viewer: await store.consumePreviewGrant(consumePreviewSchema.parse(Object.fromEntries(parameters))) };
  }
  return { ...app, owner, guest, store, artifact, publish, share, redeem };
}

test('the owner previews the head of an unpublished artifact by default and any retained revision on request', async () => {
  const app = await setup();
  try {
    const { artifactId, firstId, headId } = await app.artifact();
    const { grant, viewer } = await app.redeem(app.owner, artifactId);
    const url = new URL(grant.url);
    assert.equal(`${url.origin}${url.pathname}`, `${publishOrigin}/preview`);
    assert.deepEqual([...url.searchParams.keys()], ['artifactId', 'revisionId', 'code']);
    assert.equal(url.searchParams.get('revisionId'), headId);
    assert.equal(grant.revisionId, headId);
    assert(Date.parse(grant.expiresAt) <= Date.now() + 60_000, 'the code lives at most a minute');
    assert.deepEqual({ ...viewer, expiresAt: 0 }, { artifactId, revisionId: headId, userId: app.ownerId, sessionId: app.owner.sessionId, expiresAt: 0 });
    const head = await app.store.readPreview(viewer);
    assert.equal(head.revision.id, headId);
    assert.equal('ownerId' in head && head.publication, null, 'the owner reads an unpublished head');
    assert.equal((await app.store.readPreview((await app.redeem(app.owner, artifactId, firstId)).viewer)).revision.id, firstId);
    await assert.rejects(app.store.issuePreviewGrant(app.owner, { artifactId, revisionId: 'missing-revision' }), { code: 'not_found' });
    await assert.rejects(app.store.issuePreviewGrant(app.owner, { artifactId: 'missing-artifact' }), { code: 'not_found' });
    await assert.rejects(app.store.issuePreviewGrant({ ...app.owner, scopes: ['artifacts:write'] }, { artifactId }), { code: 'forbidden' });
  } finally { await app.close(); }
});

test('a shared user previews only the published revision and loses it when another revision is published', async () => {
  const app = await setup();
  try {
    const { artifactId, firstId, headId } = await app.artifact();
    await app.share(artifactId);
    await assert.rejects(app.store.issuePreviewGrant(app.guest, { artifactId }), { code: 'not_found' }, 'nothing is published yet');
    await app.publish(artifactId, firstId);
    const { grant, viewer } = await app.redeem(app.guest, artifactId);
    assert.equal(grant.revisionId, firstId);
    const read = await app.store.readPreview(viewer);
    assert.equal(read.revision.id, firstId);
    assert(!('ownerId' in read), 'a shared user gets the shared projection');
    await assert.rejects(app.store.issuePreviewGrant(app.guest, { artifactId, revisionId: headId }), { code: 'not_found' }, 'the unpublished head is refused');
    await assert.rejects(app.store.readPreview({ ...viewer, revisionId: headId }), { code: 'not_found' }, 'a viewer naming the unpublished head is refused');
    await app.publish(artifactId, headId, 1);
    await assert.rejects(app.store.readPreview(viewer), { code: 'not_found' }, 'the earlier revision is no longer published');
  } finally { await app.close(); }
});

test('a preview code is single-use, expires, and binds its artifact, revision and redeem URL', async () => {
  const app = await setup();
  try {
    const { artifactId, firstId, headId } = await app.artifact();
    const issue = async (revisionId = headId) => Object.fromEntries(new URL((await app.store.issuePreviewGrant(app.owner, { artifactId, revisionId })).url).searchParams) as { artifactId: string; revisionId: string; code: string };
    const once = await issue();
    await app.store.consumePreviewGrant(once);
    await assert.rejects(app.store.consumePreviewGrant(once), { code: 'invalid_grant' }, 'a redeemed code is refused');
    const other = await issue();
    await assert.rejects(app.store.consumePreviewGrant({ ...other, revisionId: firstId }), { code: 'invalid_grant' }, 'another revision is refused');
    await assert.rejects(app.store.consumePreviewGrant({ ...other, artifactId: (await app.artifact()).artifactId }), { code: 'invalid_grant' }, 'another artifact is refused');
    await assert.rejects(app.store.consumePublicationGrant(consumeGrantSchema.parse({ artifactId, state: headId, code: other.code })), { code: 'invalid_grant' }, 'a preview code does not redeem as a publication grant');
    await app.publish(artifactId, headId);
    const state = randomUUID();
    const publication = await app.store.issuePublicationGrant(app.owner, { artifactId, state });
    await assert.rejects(app.store.consumePreviewGrant({ artifactId, revisionId: state, code: publication.code }), { code: 'invalid_grant' }, 'a publication code does not redeem as a preview');
    const expired = await issue();
    await app.db.update(publicationGrant).set({ expiresAt: new Date(Date.now() - 1) });
    await assert.rejects(app.store.consumePreviewGrant(expired), { code: 'invalid_grant' }, 'an expired code is refused');
  } finally { await app.close(); }
});

const cookieOf = (response: Response, prefix: string) => response.headers.getSetCookie().find((value) => value.startsWith(prefix));

test('the publication Worker redeems a preview once, keeps a preview cookie, and serves the revision as a publication', async () => {
  const app = await setup();
  try {
    const environment = { DASHBOARD_URL: 'https://panel.example.test', PUBLISH_URL: publishOrigin, PUBLICATION_SERVICE_SECRET: 's'.repeat(40), PUBLICATION_COOKIE_SECRET: 'c'.repeat(40) };
    const backend: typeof fetch = async (input, init) => {
      const request = new Request(input, init);
      if (!publicationServiceAuthorized(request, environment.PUBLICATION_SERVICE_SECRET)) return new Response('Access denied', { status: 403 });
      try {
        const body = await request.json();
        const path = new URL(request.url).pathname;
        if (path === '/internal/publication/preview/consume') return Response.json(await app.store.consumePreviewGrant(consumePreviewSchema.parse(body)));
        if (path === '/internal/publication/preview/read') return Response.json(await app.store.readPreview(previewReadSchema.parse(body).viewer));
        if (path === '/internal/publication/consume') return Response.json(await app.store.consumePublicationGrant(consumeGrantSchema.parse(body)));
        const { viewer, ...read } = publicationReadSchema.parse(body);
        return Response.json(await app.store.readPublished(viewer, read));
      } catch (error) { return artifactErrorResponse(error); }
    };
    const worker = createPublicationApp(environment, backend);
    const get = (path: string, cookie = '', headers: Record<string, string> = {}) => worker(new Request(new URL(path, publishOrigin), { headers: { cookie, ...headers } }));
    const { artifactId, firstId, headId } = await app.artifact();
    const grant = await app.store.issuePreviewGrant(app.owner, { artifactId });
    const crossSite = await worker(new Request(grant.url, { headers: { 'sec-fetch-site': 'cross-site' } }));
    assert.equal(crossSite.status, 403, 'a link from another site does not redeem');
    const unlabeled = await worker(new Request(grant.url));
    assert.equal(unlabeled.status, 403, 'a request without Fetch Metadata does not redeem');
    assert.deepEqual(unlabeled.headers.getSetCookie(), [], 'a refused redeem sets and clears no cookie');
    assert.equal((await worker(new Request(`${grant.url}&code=${'b'.repeat(43)}`, { headers: { 'sec-fetch-site': 'none' } }))).status, 403, 'a repeated parameter does not redeem');
    const redeemed = await worker(new Request(grant.url, { headers: { 'sec-fetch-site': 'none' } }));
    assert.equal(redeemed.status, 303);
    assert.equal(redeemed.headers.get('cross-origin-opener-policy'), null, 'a preview response carries no COOP, which costs the WebView a new process');
    assert.equal(redeemed.headers.get('location'), `${publishOrigin}/p/${artifactId}/r/${headId}`);
    const set = cookieOf(redeemed, '__Host-artifacts-preview-')!;
    assert.match(set, /; Path=\/; Secure; HttpOnly; SameSite=Lax; Max-Age=\d+$/);
    assert(!set.includes(artifactId) && !set.includes(app.ownerId), 'the cookie is encrypted');
    const cookie = set.split(';')[0]!;
    assert.equal((await worker(new Request(grant.url, { headers: { 'sec-fetch-site': 'none' } }))).status, 403, 'a redeemed code is refused');

    const page = await get(`/p/${artifactId}/r/${headId}`, cookie, { 'user-agent': chrome });
    assert.equal(page.status, 200);
    assert.equal(page.headers.get('content-security-policy'), documentPolicy);
    assert.equal(page.headers.get('cross-origin-opener-policy'), null);
    const html = await page.text();
    assert(html.includes(`src="/p/${artifactId}/r/${headId}/content"`) && html.includes('sandbox="allow-scripts"'));
    assert(!html.includes('First') && !html.includes('Second') && !html.includes('Volver al panel'), 'the page frames the content and adds no publication header');
    assert(!html.includes(staticHtmlNotice), 'interactive HTML carries no script-free notice');
    const content = await get(`/p/${artifactId}/r/${headId}/content`, cookie, { 'user-agent': chrome, 'sec-fetch-dest': 'iframe' });
    assert.equal(content.status, 200);
    assert((await content.text()).includes('<h1>Second</h1>'), 'the owner reads the unpublished head');
    assert.equal((await get(`/p/${artifactId}/r/${headId}/content`, cookie)).status, 403, 'content opens only inside its frame');
    assert.equal((await get(`/p/${artifactId}/r/${firstId}`, cookie)).status, 401, 'the cookie opens only its revision');
    assert.equal((await get(`/p/${artifactId}/r/${headId}/files/missing.txt`, cookie)).status, 404);
    assert.equal((await get(`/p/${artifactId}/r/${firstId}/files/notes.txt`, cookie)).status, 401, 'the cookie opens only its revision\'s files');
    assert.equal((await get(`/p/${artifactId}/r/${headId}/files/notes.txt`)).status, 401, 'a file needs the preview cookie');
    assert.equal((await get(`/a/${artifactId}`, cookie)).status, 303, 'a preview cookie is not a publication viewer');
    const otherId = (await app.artifact()).artifactId;
    assert.equal((await get(`/p/${otherId}/r/${headId}`, cookie, { 'user-agent': chrome })).status, 401, 'the cookie opens only its artifact');

    const inert = await (await get(`/p/${artifactId}/r/${headId}`, cookie, { 'user-agent': iosWebView })).text();
    assert(inert.includes('sandbox=""'), 'the iOS WebView gets the script-free frame');
    assert.equal(inert.split(staticHtmlNotice).length, 2, 'the iOS WebView page says once that the HTML runs without scripts');
    const android = await (await get(`/p/${artifactId}/r/${headId}`, cookie, { 'user-agent': androidWebView })).text();
    assert(android.includes('sandbox=""') && android.includes(staticHtmlNotice), 'the Android WebView gets the script-free frame and its notice');
    await app.publish(artifactId, headId);
    const begin = await get(`/a/${artifactId}`);
    const transaction = begin.headers.getSetCookie()[0]!.split(';')[0]!;
    const opened = new URL(begin.headers.get('location')!).searchParams.get('state')!;
    const { code } = await app.store.issuePublicationGrant(app.owner, { artifactId, state: opened });
    const viewer = cookieOf(await get(`/callback?${new URLSearchParams({ artifactId, state: opened, code })}`, transaction), '__Host-artifacts-viewer-')!.split(';')[0]!;
    for (const agent of [chrome, iosWebView]) {
      const previewed = await get(`/p/${artifactId}/r/${headId}/content`, cookie, { 'user-agent': agent, 'sec-fetch-dest': 'iframe' });
      const published = await get(`/a/${artifactId}/r/${headId}/content`, viewer, { 'user-agent': agent, 'sec-fetch-dest': 'iframe' });
      const withoutOpenerPolicy = [...published.headers].filter(([name]) => name !== 'cross-origin-opener-policy');
      assert.deepEqual([...previewed.headers], withoutOpenerPolicy, `the preview content carries the publication content headers except COOP for ${agent}`);
      assert.equal(await previewed.text(), await published.text());
    }
    const previewedFile = await get(`/p/${artifactId}/r/${headId}/files/notes.txt`, cookie);
    const publishedFile = await get(`/a/${artifactId}/r/${headId}/files/notes.txt`, viewer);
    assert.equal(previewedFile.status, 200);
    assert.deepEqual([...previewedFile.headers], [...publishedFile.headers], 'the preview file carries the publication file headers');
    assert.equal(await previewedFile.text(), 'notes');
    assert.equal(await publishedFile.text(), 'notes');
  } finally { await app.close(); }
});

test('the Worker refuses an expired preview code and clears a shared user\'s preview once its revision is no longer published', async () => {
  const app = await setup();
  try {
    const environment = { DASHBOARD_URL: 'https://panel.example.test', PUBLISH_URL: publishOrigin, PUBLICATION_SERVICE_SECRET: 's'.repeat(40), PUBLICATION_COOKIE_SECRET: 'c'.repeat(40) };
    const backend: typeof fetch = async (input, init) => {
      const request = new Request(input, init);
      try {
        const body = await request.json();
        if (new URL(request.url).pathname.endsWith('/consume')) return Response.json(await app.store.consumePreviewGrant(consumePreviewSchema.parse(body)));
        return Response.json(await app.store.readPreview(previewReadSchema.parse(body).viewer));
      } catch (error) { return artifactErrorResponse(error); }
    };
    const worker = createPublicationApp(environment, backend);
    const { artifactId, firstId, headId } = await app.artifact();
    await app.share(artifactId);
    await app.publish(artifactId, firstId);
    const expired = await app.store.issuePreviewGrant(app.guest, { artifactId });
    await app.db.update(publicationGrant).set({ expiresAt: new Date(Date.now() - 1) });
    const refused = await worker(new Request(expired.url, { headers: { 'sec-fetch-site': 'none' } }));
    assert.equal(refused.status, 403);
    assert.equal(cookieOf(refused, '__Host-artifacts-preview-'), undefined);
    const grant = await app.store.issuePreviewGrant(app.guest, { artifactId });
    const cookie = cookieOf(await worker(new Request(grant.url, { headers: { 'sec-fetch-site': 'none' } })), '__Host-artifacts-preview-')!.split(';')[0]!;
    const page = (revisionId: string) => worker(new Request(`${publishOrigin}/p/${artifactId}/r/${revisionId}`, { headers: { cookie } }));
    assert.equal((await page(firstId)).status, 200, 'the shared user reads the published revision');
    assert.equal((await page(headId)).status, 401, 'the shared user cannot open the unpublished head');
    await app.publish(artifactId, headId, 1);
    const gone = await page(firstId);
    assert.equal(gone.status, 403);
    assert.equal(await gone.text(), 'Tu sesión o esta revisión ya no están disponibles.');
    assert(gone.headers.getSetCookie().some((value) => value.startsWith(`${cookie.split('=')[0]}=;`) && value.includes('Max-Age=0')), 'the preview cookie is cleared');
    const current = cookieOf(await worker(new Request((await app.store.issuePreviewGrant(app.guest, { artifactId })).url, { headers: { 'sec-fetch-site': 'none' } })), '__Host-artifacts-preview-')!.split(';')[0]!;
    const open = () => worker(new Request(`${publishOrigin}/p/${artifactId}/r/${headId}`, { headers: { cookie: current } }));
    assert.equal((await open()).status, 200);
    const [shared] = (await app.store.listShares(app.owner, { artifactId })).items;
    await app.store.unshare(app.owner, { requestId: randomUUID(), artifactId, shareId: shared!.shareId });
    assert.equal((await open()).status, 403, 'revoking the share denies the next read');
  } finally { await app.close(); }
});

test('a shared user\'s preview page in the iOS WebView says once that HTML runs without scripts and says nothing for Markdown', async () => {
  const app = await setup();
  try {
    const worker = createPublicationApp({ DASHBOARD_URL: 'https://panel.example.test', PUBLISH_URL: publishOrigin, PUBLICATION_SERVICE_SECRET: 's'.repeat(40), PUBLICATION_COOKIE_SECRET: 'c'.repeat(40) }, async (input, init) => {
      const request = new Request(input, init);
      try {
        const body = await request.json();
        if (new URL(request.url).pathname.endsWith('/consume')) return Response.json(await app.store.consumePreviewGrant(consumePreviewSchema.parse(body)));
        return Response.json(await app.store.readPreview(previewReadSchema.parse(body).viewer));
      } catch (error) { return artifactErrorResponse(error); }
    });
    const markdown = await app.store.create(app.owner, { requestId: randomUUID(), snapshot: { ...first, content: { kind: 'markdown', text: '# Notes' } } });
    const html = await app.artifact();
    const read = async (artifactId: string, revisionId: string) => {
      await app.share(artifactId);
      await app.publish(artifactId, revisionId);
      const grant = await app.store.issuePreviewGrant(app.guest, { artifactId });
      const cookie = cookieOf(await worker(new Request(grant.url, { headers: { 'sec-fetch-site': 'none' } })), '__Host-artifacts-preview-')!.split(';')[0]!;
      const page = await worker(new Request(`${publishOrigin}/p/${artifactId}/r/${revisionId}`, { headers: { cookie, 'user-agent': iosWebView } }));
      assert.equal(page.status, 200);
      assert.equal(page.headers.get('content-security-policy'), documentPolicy);
      return page.text();
    };
    const htmlPage = await read(html.artifactId, html.firstId);
    assert(htmlPage.includes('sandbox=""'));
    assert.equal(htmlPage.split(staticHtmlNotice).length, 2, 'the HTML page carries the notice once');
    const markdownPage = await read(markdown.artifactId, markdown.revision.id);
    assert(!markdownPage.includes(staticHtmlNotice), 'Markdown carries no notice');
  } finally { await app.close(); }
});

test('a redeem keeps only the eight newest preview cookies, even when they expire together at the end of the session', async () => {
  const expiresAt = Date.now() + 3_600_000;
  const worker = createPublicationApp({ DASHBOARD_URL: 'https://panel.example.test', PUBLISH_URL: publishOrigin, PUBLICATION_SERVICE_SECRET: 's'.repeat(40), PUBLICATION_COOKIE_SECRET: 'c'.repeat(40) }, async (_, init) => {
    const { artifactId, revisionId } = JSON.parse(String(init?.body)) as { artifactId: string; revisionId: string };
    return Response.json({ artifactId, revisionId, userId: 'owner-a', sessionId: 'session-a', expiresAt });
  });
  const jar = new Map<string, string>();
  const names: string[] = [];
  for (let index = 0; index < 10; index++) {
    await delay(2);
    const response = await worker(new Request(`${publishOrigin}/preview?${new URLSearchParams({ artifactId: `artifact-${index}`, revisionId: 'revision-1', code: 'a'.repeat(43) })}`, { headers: { 'sec-fetch-site': 'none', cookie: [...jar].map(([name, value]) => `${name}=${value}`).join('; ') } }));
    assert.equal(response.status, 303);
    for (const line of response.headers.getSetCookie()) {
      const [pair] = line.split(';');
      const name = pair!.slice(0, pair!.indexOf('='));
      if (line.includes('Max-Age=0')) jar.delete(name);
      else { jar.set(name, pair!.slice(name.length + 1)); names.push(name); }
    }
  }
  assert.deepEqual([...jar.keys()].sort(), names.slice(-8).sort());
});
