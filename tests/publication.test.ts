import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { test } from 'node:test';
import { Script } from 'node:vm';
import { canvasDocument } from '../apps/publication/src/canvas.ts';
import { enhancedPagePolicy, enhancedPageSandbox, markdownPolicy, markdownPreviewSandbox, previewDocument, publicationContent, publicationDocument, staticHtmlNotice } from '../apps/publication/src/document.ts';
import { enhancementScript, validatePage } from '../packages/artifacts/src/page/index.ts';
import { frameThemeListener, frameThemeMessage } from '../packages/artifacts/src/panel/theme.ts';
import { createPublicationApp } from '../apps/publication/src/http.ts';
import { escapeHtml } from '../apps/publication/src/markup.ts';
import { snapshotSchema, type ArtifactRead } from '../packages/contracts/src/index.ts';
import { localReturnPath } from '../apps/dashboard/src/identity.ts';
import { publicationServiceAuthorized } from '../apps/dashboard/src/publication.ts';

const publish = 'https://publication.example.test';
const dashboard = 'https://panel.example.test';
const artifact: ArtifactRead = {
  artifactId: 'artifact-a', ownerId: 'owner-a', headRevisionId: 'revision-1', project: null, slug: null, publication: { revisionId: 'revision-1', version: 1, url: `${publish}/a/artifact-a` },
  revision: { id: 'revision-1', parentRevisionId: null, sequence: 1, authorUserId: 'owner-a', authorClientId: 'client-a', createdAt: '2026-01-01T00:00:00Z', sha256: 'a'.repeat(64), snapshot: { metadata: { title: 'Protected document', description: 'A retained document' }, content: { kind: 'html', text: '<h1>Protected bytes</h1><script>window.secret = 1</script>' }, files: [{ path: 'nested/file.html', mediaType: 'text/html', encoding: 'base64', data: 'AAH/PGgxPkF0dGFjaG1lbnQ8L2gxPg==' }] } },
};

const hostileBoard = '<!doctype html><h1 title="a&quot;b">Board "quoted" </iframe><script>parent.document.title = 1</script></h1>';
const design = snapshotSchema.parse({
  metadata: { title: 'Design canvas', description: 'Three boards on two pages' },
  content: { kind: 'design', text: JSON.stringify({
    v: 1,
    pages: [{ id: 'web', name: 'Web' }, { id: 'phone', name: 'Teléfono <b>' }],
    boards: { 'boards/Home.html': { x: 0, y: 0, w: 1440, h: 900, title: 'Inicio <script>' }, 'boards/Menu.html': { x: 1520, y: 0, w: 1440, h: 900, page: 'web' }, 'boards/Phone.html': { x: 0, y: 0, w: 390, h: 844, page: 'phone' } },
    order: ['boards/Home.html', 'boards/Menu.html', 'boards/Phone.html'],
    notes: { review: { x: 0, y: 980, text: '<img src=x onerror=alert(1)> & "quoted"\nsecond line' }, phone: { x: 470, y: 0, w: 360, text: 'Phone note', page: 'phone' } },
  }) },
  files: [
    { path: 'boards/Home.html', mediaType: 'text/html', encoding: 'utf8', data: hostileBoard },
    { path: 'boards/Menu.html', mediaType: 'text/html', encoding: 'utf8', data: '<p>Menu</p>' },
    { path: 'boards/Phone.html', mediaType: 'text/html', encoding: 'utf8', data: '<p>Phone</p>' },
    { path: 'boards/Unindexed.html', mediaType: 'text/html', encoding: 'utf8', data: '<p>Not on the canvas</p>' },
  ],
});

function environment() {
  return { DASHBOARD_URL: dashboard, PUBLISH_URL: publish, PUBLICATION_SERVICE_SECRET: randomBytes(32).toString('hex'), PUBLICATION_COOKIE_SECRET: randomBytes(32).toString('hex') };
}

function cookieHeader(response: Response) {
  return response.headers.getSetCookie().map((value) => value.split(';')[0]).join('; ');
}

async function authorize(handler: ReturnType<typeof createPublicationApp>) {
  const begin = await handler(new Request(`${publish}/a/artifact-a`));
  assert.equal(begin.status, 303);
  const target = new URL(begin.headers.get('location')!);
  assert.equal(target.origin, dashboard);
  assert.equal(target.pathname, '/publication/open');
  assert.equal(target.searchParams.get('artifactId'), 'artifact-a');
  const callback = new URL('/callback', publish);
  callback.search = new URLSearchParams({ artifactId: 'artifact-a', state: target.searchParams.get('state')!, code: 'a'.repeat(43) }).toString();
  const request = new Request(callback, { headers: { cookie: cookieHeader(begin) } });
  return { begin, request, admitted: await handler(request) };
}

test('publication navigation follows current project membership and encodes project names', async () => {
  let project: string | null = null;
  const backend: typeof fetch = async (input) => String(input).endsWith('/consume')
    ? Response.json({ artifactId: 'artifact-a', userId: 'owner-a', sessionId: 'session-a', expiresAt: Date.now() + 60_000 })
    : Response.json({ ...artifact, project });
  const handler = createPublicationApp(environment(), backend);
  const { admitted } = await authorize(handler);
  const cookie = cookieHeader(admitted);
  const read = async () => {
    const response = await handler(new Request(`${publish}/a/artifact-a`, { headers: { cookie, referer: 'https://attacker.example/', 'x-forwarded-host': 'attacker.example' } }));
    assert.equal(response.status, 200);
    return response.text();
  };
  assert.doesNotMatch(await read(), /<nav class="project-navigation"/);
  project = 'Diseño & "QA" + 50%/β';
  const filed = await read();
  assert(filed.includes('href="https://panel.example.test/?project=Dise%C3%B1o+%26+%22QA%22+%2B+50%25%2F%CE%B2"'));
  assert(filed.includes('aria-label="Volver al proyecto Diseño &amp; &quot;QA&quot; + 50%/β"'));
  assert(filed.includes('<span>Diseño &amp; &quot;QA&quot; + 50%/β</span>'));
  assert(filed.includes('href="https://panel.example.test/" rel="noreferrer" aria-label="Volver al panel"'));
  project = 'Next project';
  const moved = await read();
  assert(moved.includes('href="https://panel.example.test/?project=Next+project"'));
  assert(!moved.includes('Dise%C3%B1o'));
  project = null;
  assert.doesNotMatch(await read(), /<nav class="project-navigation"/);
});

test('encrypted publication handoff binds state and artifact, clears the callback, and serves revision-bound downloads', async () => {
  const config = environment();
  const calls: string[] = [];
  let consumed = false;
  const backend: typeof fetch = async (input, init) => {
    assert.equal(init?.redirect, 'manual');
    assert.equal(new Headers(init?.headers).get('authorization'), `Bearer ${config.PUBLICATION_SERVICE_SECRET}`);
    const url = String(input);
    calls.push(url);
    if (url.endsWith('/consume')) {
      if (consumed) return new Response(null, { status: 403 });
      consumed = true;
      return Response.json({ artifactId: 'artifact-a', userId: 'owner-a', sessionId: 'session-a', expiresAt: Date.now() + 60_000 });
    }
    const parameters = JSON.parse(String(init?.body)) as { viewer: { artifactId: string }; revisionId?: string };
    assert.equal(parameters.viewer.artifactId, 'artifact-a');
    if (parameters.revisionId && parameters.revisionId !== 'revision-1') return new Response(null, { status: 404 });
    return Response.json(artifact);
  };
  const handler = createPublicationApp(config, backend);
  const flow = await authorize(handler);
  assert.equal(flow.admitted.status, 303);
  assert.equal(flow.admitted.headers.get('location'), `${publish}/a/artifact-a`);
  const transactionCookie = flow.begin.headers.get('set-cookie')!;
  assert(transactionCookie.includes('Secure; HttpOnly; SameSite=Lax'));
  assert(!transactionCookie.includes('Domain='));
  assert(!transactionCookie.includes('artifact-a'));
  assert(flow.admitted.headers.getSetCookie().some((value) => value.includes('Max-Age=0')));
  const cookie = cookieHeader(flow.admitted);
  const document = await handler(new Request(`${publish}/a/artifact-a`, { headers: { cookie, 'user-agent': 'Mozilla/5.0 Chrome/154.0.0.0 Safari/537.36', forwarded: 'host=attacker.example;proto=http', 'x-forwarded-host': 'attacker.example', referer: 'https://attacker.example/' } }));
  assert.equal(document.status, 200);
  assert.equal(document.headers.get('cache-control'), 'private, no-store');
  assert.match(document.headers.get('content-security-policy')!, /connect-src 'none'/);
  assert.match(document.headers.get('content-security-policy')!, /script-src 'none'/);
  assert.equal(document.headers.get('connection-allowlist'), null);
  assert.equal(document.headers.get('x-dns-prefetch-control'), 'off');
  assert.equal(document.headers.get('referrer-policy'), 'no-referrer');
  assert.equal(document.headers.get('cross-origin-opener-policy'), 'same-origin');
  const body = await document.text();
  assert.match(body, /<a class="home" href="https:\/\/panel\.example\.test\/" rel="noreferrer" aria-label="Volver al panel"/);
  assert(body.includes('sandbox="allow-scripts"'));
  assert(body.includes('src="/a/artifact-a/r/revision-1/content"'));
  assert(!body.includes('srcdoc='));
  assert(!body.includes('window.secret'));
  assert(body.includes('/a/artifact-a/r/revision-1/files/nested/file.html'));
  const content = await handler(new Request(`${publish}/a/artifact-a/r/revision-1/content`, { headers: { cookie, 'sec-fetch-dest': 'iframe', 'user-agent': 'Mozilla/5.0 Chrome/154.0.0.0 Safari/537.36' } }));
  assert.equal(content.status, 200);
  assert.equal(content.headers.get('connection-allowlist'), '()');
  assert.match(content.headers.get('content-security-policy')!, /frame-ancestors 'self'; sandbox allow-scripts$/);
  assert.match(content.headers.get('content-security-policy')!, /connect-src 'none'/);
  assert.equal(content.headers.get('cache-control'), 'private, no-store');
  assert.equal(content.headers.get('x-dns-prefetch-control'), 'off');
  assert.equal(content.headers.get('referrer-policy'), 'no-referrer');
  assert.equal(content.headers.get('cross-origin-opener-policy'), 'same-origin');
  assert((await content.text()).includes('<script>window.secret = 1</script>'));
  assert.equal((await handler(new Request(`${publish}/a/artifact-a/r/revision-1/content`, { headers: { cookie } }))).status, 403);
  assert.equal((await handler(new Request(`${publish}/a/artifact-a/r/obsolete/content`, { headers: { cookie, 'sec-fetch-dest': 'iframe' } }))).status, 404);
  const inert = await handler(new Request(`${publish}/a/artifact-a`, { headers: { cookie, 'user-agent': 'Mozilla/5.0 Firefox/152.0' } }));
  const inertBody = await inert.text();
  assert(inertBody.includes('sandbox=""'));
  assert(inertBody.includes(staticHtmlNotice), 'the wrapper says the HTML runs without scripts');
  const inertContent = await handler(new Request(`${publish}/a/artifact-a/r/revision-1/content`, { headers: { cookie, 'sec-fetch-dest': 'iframe', 'user-agent': 'Mozilla/5.0 Firefox/152.0' } }));
  assert.equal(inertContent.status, 200);
  assert.match(inertContent.headers.get('content-security-policy')!, /script-src 'none'/);
  assert.match(inertContent.headers.get('content-security-policy')!, /; sandbox$/);
  assert.equal(inertContent.headers.get('connection-allowlist'), '()');
  assert((await inertContent.text()).includes('<script>window.secret = 1</script>'), 'the HTML renders, and the policy above keeps its script from running');
  const download = await handler(new Request(`${publish}/a/artifact-a/r/revision-1/files/nested/file.html`, { headers: { cookie } }));
  assert.equal(download.status, 200);
  assert.deepEqual(Buffer.from(await download.arrayBuffer()), Buffer.from(artifact.revision.snapshot.files[0]!.data, 'base64'));
  assert.match(download.headers.get('content-disposition')!, /^attachment;/);
  assert.equal(download.headers.get('x-content-type-options'), 'nosniff');
  assert.equal((await handler(flow.request)).status, 403);
  assert.equal((await handler(new Request(`${publish}/a/artifact-a/r/obsolete/files/nested/file.html`, { headers: { cookie } }))).status, 404);
  assert.equal((await handler(new Request(`${publish}/a/artifact-b`, { headers: { cookie } }))).status, 303);
  assert.equal(calls.filter((url) => url.endsWith('/read')).length, 8);
});

test('a stale revision link after a republish keeps the viewer cookie, and a revoked share still clears it', async () => {
  let current = artifact;
  let revoked = false;
  const backend: typeof fetch = async (input, init) => {
    if (String(input).endsWith('/consume')) return Response.json({ artifactId: 'artifact-a', userId: 'owner-a', sessionId: 'session-a', expiresAt: Date.now() + 60_000 });
    const { revisionId } = JSON.parse(String(init?.body)) as { revisionId?: string };
    if (revoked || (revisionId && revisionId !== current.revision.id)) return new Response(null, { status: 404 });
    return Response.json(current);
  };
  const handler = createPublicationApp(environment(), backend);
  const cookie = cookieHeader((await authorize(handler)).admitted);
  current = { ...artifact, headRevisionId: 'revision-2', publication: { ...artifact.publication!, revisionId: 'revision-2', version: 2 }, revision: { ...artifact.revision, id: 'revision-2', sequence: 2 } };
  for (const path of ['/r/revision-1/content', '/r/revision-1/files/nested/file.html']) {
    const stale = await handler(new Request(`${publish}/a/artifact-a${path}`, { headers: { cookie, 'sec-fetch-dest': 'iframe' } }));
    assert.equal(stale.status, 404, path);
    assert.deepEqual(stale.headers.getSetCookie(), [], path);
  }
  const page = await handler(new Request(`${publish}/a/artifact-a`, { headers: { cookie } }));
  assert.equal(page.status, 200);
  assert((await page.text()).includes('src="/a/artifact-a/r/revision-2/content"'));
  revoked = true;
  const denied = await handler(new Request(`${publish}/a/artifact-a/r/revision-2/content`, { headers: { cookie, 'sec-fetch-dest': 'iframe' } }));
  assert.equal(denied.status, 403);
  assert(denied.headers.getSetCookie().some((value) => value.includes('Max-Age=0')));
});

test('anonymous files, cookie tampering, callback mismatch and missing transaction cannot expose publication bytes', async () => {
  let calls = 0;
  const handler = createPublicationApp(environment(), async () => { calls++; return new Response(null, { status: 503 }); });
  assert.equal((await handler(new Request(`${publish}/a/artifact-a/r/revision-1/files/nested/file.html`))).status, 401);
  assert.equal((await handler(new Request(`${publish}/a/artifact-a/r/revision-1/content`, { headers: { 'sec-fetch-dest': 'iframe' } }))).status, 401);
  const begin = await handler(new Request(`${publish}/a/artifact-a`));
  const state = new URL(begin.headers.get('location')!).searchParams.get('state')!;
  const callback = `${publish}/callback?${new URLSearchParams({ artifactId: 'artifact-a', state, code: 'a'.repeat(43) })}`;
  assert.equal((await handler(new Request(callback))).status, 403);
  assert.equal((await handler(new Request(callback, { headers: { cookie: `${cookieHeader(begin)}x` } }))).status, 403);
  assert.equal((await handler(new Request(callback.replace(state, 'b'.repeat(43)), { headers: { cookie: cookieHeader(begin) } }))).status, 403);
  assert.equal((await handler(new Request(callback.replace('artifact-a', 'artifact-b'), { headers: { cookie: cookieHeader(begin) } }))).status, 403);
  assert.equal(calls, 0);
});

/** A browser cookie jar: the last Set-Cookie for a name wins, and Max-Age=0 removes it. */
function cookieJar() {
  const cookies = new Map<string, string>();
  return {
    apply(response: Response) {
      for (const line of response.headers.getSetCookie()) {
        const [pair] = line.split(';');
        const name = pair!.slice(0, pair!.indexOf('='));
        if (line.includes('Max-Age=0')) cookies.delete(name);
        else cookies.set(name, pair!.slice(name.length + 1));
      }
    },
    header: () => [...cookies].map(([name, value]) => `${name}=${value}`).join('; '),
    get size() { return cookies.size; },
  };
}

async function openTab(handler: ReturnType<typeof createPublicationApp>, browser: ReturnType<typeof cookieJar>, artifactId: string, code = 'a'.repeat(43)) {
  const begin = await handler(new Request(`${publish}/a/${artifactId}`, { headers: { cookie: browser.header() } }));
  browser.apply(begin);
  const state = new URL(begin.headers.get('location')!).searchParams.get('state')!;
  return `${publish}/callback?${new URLSearchParams({ artifactId, state, code })}`;
}

test('concurrent publication tabs keep their own transactions, and a failed callback clears only its own', async () => {
  const backend: typeof fetch = async (_input, init) => {
    const grant = JSON.parse(String(init?.body)) as { artifactId: string; code: string };
    if (grant.code.startsWith('x')) return new Response(null, { status: 403 });
    return Response.json({ artifactId: grant.artifactId, userId: 'guest-a', sessionId: 'session-a', expiresAt: Date.now() + 60_000 });
  };
  const handler = createPublicationApp(environment(), backend);
  const browser = cookieJar();
  const callback = async (url: string) => {
    const response = await handler(new Request(url, { headers: { cookie: browser.header() } }));
    browser.apply(response);
    return response.status;
  };
  const first = await openTab(handler, browser, 'artifact-a');
  const second = await openTab(handler, browser, 'artifact-b');
  const sameLink = await openTab(handler, browser, 'artifact-a');
  const denied = await openTab(handler, browser, 'artifact-c', 'x'.repeat(43));
  assert.equal(await callback(denied), 403);
  assert.equal(await callback(first), 303);
  assert.equal(await callback(second), 303);
  assert.equal(await callback(sameLink), 303);
  assert.equal(browser.size, 2, 'only the two viewer cookies remain');
});

test('a publication transaction outlives a ten-minute panel sign-in and then expires', async (t) => {
  const backend: typeof fetch = async () => Response.json({ artifactId: 'artifact-a', userId: 'guest-a', sessionId: 'session-a', expiresAt: Date.now() + 60_000 });
  const handler = createPublicationApp(environment(), backend);
  const browser = cookieJar();
  const now = Date.now();
  const callback = await openTab(handler, browser, 'artifact-a');
  const clock = t.mock.method(Date, 'now', () => now + 599_000);
  assert.equal((await handler(new Request(callback, { headers: { cookie: browser.header() } }))).status, 303);
  clock.mock.mockImplementation(() => now + 601_000);
  assert.equal((await handler(new Request(callback, { headers: { cookie: browser.header() } }))).status, 403);
});

test('backend outages, redirects and malformed content fail closed after valid admission', async (t) => {
  t.mock.method(console, 'error', () => {});
  for (const failure of ['outage', 'redirect', 'malformed', 'revoked']) {
    const handler = createPublicationApp(environment(), async (input) => {
      if (String(input).endsWith('/consume')) return Response.json({ artifactId: 'artifact-a', userId: 'owner-a', sessionId: 'session-a', expiresAt: Date.now() + 60_000 });
      if (failure === 'outage') throw new Error('Disconnected');
      if (failure === 'redirect') return new Response(null, { status: 302, headers: { location: 'https://attacker.example' } });
      if (failure === 'revoked') return new Response(null, { status: 403 });
      return Response.json({ ...artifact, unexpected: 'value' });
    });
    const flow = await authorize(handler);
    assert.equal(flow.admitted.status, 303);
    for (const path of ['/a/artifact-a', '/a/artifact-a/r/revision-1/content']) {
      const response = await handler(new Request(`${publish}${path}`, { headers: { cookie: cookieHeader(flow.admitted), 'sec-fetch-dest': 'iframe' } }));
      assert.equal(response.status, failure === 'revoked' ? 403 : 503);
      assert(!(await response.text()).includes('Protected bytes'));
      assert.equal(response.headers.get('cache-control'), 'private, no-store');
    }
  }
  const outage = createPublicationApp(environment(), async () => { throw new Error('Disconnected'); });
  assert.equal((await authorize(outage)).admitted.status, 503);
});

test('the view reports a backend failure behind its 503 page and does not report a malformed route', async (t) => {
  const logged = t.mock.method(console, 'error', () => {});
  const handler = createPublicationApp(environment(), async (input) => {
    if (String(input).endsWith('/consume')) return Response.json({ artifactId: 'artifact-a', userId: 'owner-a', sessionId: 'session-a', expiresAt: Date.now() + 60_000 });
    throw new Error('Disconnected');
  });
  const flow = await authorize(handler);
  logged.mock.resetCalls();
  const response = await handler(new Request(`${publish}/a/artifact-a`, { headers: { cookie: cookieHeader(flow.admitted) } }));
  assert.equal(response.status, 503);
  assert.equal(await response.text(), 'El servicio no está disponible. Inténtalo de nuevo.');
  assert.equal(logged.mock.callCount(), 1);
  const [reported] = logged.mock.calls[0]!.arguments as [Error];
  assert.equal(reported.message, 'Publication backend unavailable');
  assert.equal((reported.cause as Error).message, 'Disconnected');
  for (const path of ['/a/%E0%A4%A', `/a/${'x'.repeat(300)}`]) {
    const malformed = await handler(new Request(`${publish}${path}`, { headers: { cookie: cookieHeader(flow.admitted) } }));
    assert.equal(malformed.status, 503, path);
  }
  assert.equal(logged.mock.callCount(), 1, 'a malformed route is a client error and is not reported');
});

test('service admission precedes browser Origin exemption and OIDC return paths stay local', () => {
  const secret = randomBytes(32).toString('hex');
  assert(publicationServiceAuthorized(new Request(`${dashboard}/internal/publication/read`, { method: 'POST', headers: { authorization: `Bearer ${secret}` } }), secret));
  assert(!publicationServiceAuthorized(new Request(`${dashboard}/internal/publication/read`, { method: 'POST', headers: { authorization: `Bearer ${secret}x` } }), secret));
  assert(!publicationServiceAuthorized(new Request(`${dashboard}/internal/publication/read`, { method: 'GET', headers: { authorization: `Bearer ${secret}` } }), secret));
  assert.equal(localReturnPath('/publication/open?artifactId=a&state=b', dashboard), '/publication/open?artifactId=a&state=b');
  for (const target of ['https://attacker.example', '//attacker.example', '/\\attacker.example', '/\nattacker', '/#hidden', '/.//attacker.example', '/a/..//attacker.example', '/%2e//attacker.example', '/%2e%2e//attacker.example']) assert.throws(() => localReturnPath(target, dashboard));
});

test('canvasDocument renders indexed boards as escaped srcdoc frames and notes as escaped text', () => {
  const canvas = canvasDocument(design, true);
  assert.equal(canvas.match(/<iframe /g)?.length, 3, 'one frame per indexed board, and board markup cannot open or close frames');
  const lock = escapeHtml('<script>{\ndocument.documentElement.inert = true;');
  const srcdocs = [...canvas.matchAll(/sandbox="allow-scripts" inert srcdoc="([^"]*)"/g)].map(([, srcdoc]) => srcdoc);
  assert.equal(srcdocs.length, 3);
  for (const srcdoc of srcdocs) assert.equal(srcdoc.split(lock).length, 2, 'every board document starts inert exactly once');
  const hostile = srcdocs.find((srcdoc) => srcdoc.endsWith(escapeHtml(hostileBoard.slice('<!doctype html>'.length))));
  assert(hostile?.startsWith(escapeHtml('<!doctype html>') + lock), 'the lock follows the doctype so the board keeps standards mode');
  assert(canvas.includes('&lt;/iframe&gt;&lt;script&gt;parent.document.title = 1&lt;/script&gt;'));
  assert(canvas.includes('a&amp;quot;b') && canvas.includes('Board &quot;quoted&quot;'));
  assert(!canvas.includes('</iframe><script>parent'));
  assert(!canvas.includes('Not on the canvas'), 'files outside the index stay attachments');
  assert(canvas.includes('&lt;img src=x onerror=alert(1)&gt; &amp; &quot;quoted&quot;\nsecond line</p>'));
  assert(!canvas.includes('<img src=x'));
  assert(canvas.includes('aria-label="Abrir Inicio &lt;script&gt; a tamaño real"'));
  assert(canvas.includes('aria-label="Abrir boards/Menu.html a tamaño real"'), 'a board without a title is labeled with its path');
  assert(canvas.includes('aria-label="Página Teléfono &lt;b&gt;"'));
  assert.equal(canvas.match(/<script>/g)?.length, 1, 'only the canvas host script runs in the content document');
  assert.doesNotThrow(() => new Script(canvas.slice(canvas.indexOf('<script>') + 8, canvas.lastIndexOf('</script>'))), 'the canvas host script parses');
});

test('a canvas board or note without a page belongs to the first page', () => {
  const canvas = canvasDocument(design, true);
  assert.match(canvas, /<section class="board" data-page="web" style="--x:0;--y:0;--w:1440;--h:900">/);
  assert.match(canvas, /<section class="board" data-page="phone" style="--x:0;--y:0;--w:390;--h:844">/);
  assert.match(canvas, /<p class="note" data-page="web" style="--x:0;--y:980">/);
  assert.match(canvas, /<p class="note" data-page="phone" style="--x:470;--y:0;--w:360">Phone note<\/p>/);
  const single = snapshotSchema.parse({ ...design, content: { kind: 'design', text: JSON.stringify({ v: 1, boards: { 'boards/Menu.html': { x: 5, y: 6, w: 400, h: 300 } }, order: ['boards/Menu.html'] }) } });
  const unpaged = canvasDocument(single, true);
  assert(!unpaged.includes('data-page') && !unpaged.includes('class="pages"'));
  const builtins = snapshotSchema.parse({ ...single, content: { kind: 'design', text: JSON.stringify({ v: 1, pages: [{ id: 'toString', name: 'Inicio' }, { id: 'constructor', name: 'Otra' }], boards: { 'boards/Menu.html': { x: 0, y: 0, w: 400, h: 300, page: 'constructor' } }, order: ['boards/Menu.html'], notes: { constructor: { x: 0, y: 400, text: 'Nota constructor' } } }) } });
  const named = canvasDocument(builtins, true);
  assert(named.includes('<section class="board" data-page="constructor"') && named.includes('<p class="note" data-page="toString" style="--x:0;--y:400">Nota constructor</p>'), 'ids that name Object builtins render as plain ids');
});

test('canvasDocument emits an inert source listing when interactive is false', () => {
  const listing = canvasDocument(design, false);
  assert(listing.startsWith('<p>Vista de código. Abre este diseño en Chrome 152 o posterior para usar su lienzo interactivo.</p>'));
  assert(!listing.includes('<iframe') && !listing.includes('<script') && !listing.includes('<img'));
  assert(listing.indexOf('Inicio &lt;script&gt;') < listing.indexOf('boards/Menu.html') && listing.indexOf('boards/Menu.html') < listing.indexOf('boards/Phone.html'));
  assert(listing.includes(`<pre style="white-space:pre-wrap;overflow-wrap:anywhere;font:17px/1.6 system-ui">${escapeHtml(hostileBoard)}</pre>`));
  assert(listing.includes('&lt;img src=x onerror=alert(1)&gt;'));
  assert(!listing.includes('Not on the canvas'));
});

test('previewDocument keeps HTML, Markdown, and text bytes and renders a design as a canvas', () => {
  const shell = (policy: string, body: string, head = '') => `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${escapeHtml(policy)}"><meta name="referrer" content="no-referrer">${head}</head><body>${body}</body></html>`;
  const system = '<style>:root{color-scheme:light dark;background:Canvas;color:CanvasText}</style>';
  const scripts = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:; media-src data:; connect-src 'none'; frame-src 'none'; worker-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'";
  const inert = scripts.replace("script-src 'unsafe-inline'", "script-src 'none'");
  const read = (content: { kind: 'html' | 'markdown' | 'text'; text: string }) => ({ revision: { snapshot: { content, files: [] } } });
  const pre = (text: string) => `<pre style="white-space:pre-wrap;overflow-wrap:anywhere;font:17px/1.6 system-ui">${escapeHtml(text)}</pre>`;
  assert.equal(previewDocument(read({ kind: 'html', text: '<h1>Hi</h1>' }), true), shell(scripts, '<h1>Hi</h1>'));
  assert.equal(previewDocument(read({ kind: 'html', text: '<h1>Hi</h1>' })), shell(inert, '<h1>Hi</h1>'), 'an unsupported browser renders the HTML without scripts');
  assert.equal(previewDocument(read({ kind: 'html', text: '<link rel=preconnect href=//x.test><LINK\nrel=preconnect><link/><linked>' })), shell(inert, '<link-inert rel=preconnect href=//x.test><link-inert\nrel=preconnect><link-inert/><linked>'), 'no link element survives in a document without scripts');
  assert.equal(previewDocument(read({ kind: 'markdown', text: '# <Hi>' }), true), shell(scripts, pre('# <Hi>'), system), 'a source listing follows the system appearance');
  assert.equal(previewDocument(read({ kind: 'text', text: 'a & b' }), true), shell(scripts, pre('a & b'), system));
  assert.equal(previewDocument({ revision: { snapshot: design } }, true), shell(scripts, canvasDocument(design, true)));
  assert.equal(previewDocument({ revision: { snapshot: design } }), shell(inert, canvasDocument(design, false), system));
});

test('previewDocument carries the panel theme to the root, the boards, and later switches', () => {
  const read = (content: { kind: 'html' | 'text'; text: string }) => ({ revision: { snapshot: { content, files: [] } } });
  const html = previewDocument(read({ kind: 'html', text: '<h1>Hi</h1>' }), true, '', 'dark');
  assert(html.startsWith('<!doctype html><html lang="es" data-theme="dark"><head>'));
  assert(html.includes(`<script>${frameThemeListener}</script></head>`), 'a document with scripts takes later switches');
  assert(!html.includes('name="color-scheme"'), 'HTML keeps its own color-scheme');
  const inert = previewDocument(read({ kind: 'html', text: '<h1>Hi</h1>' }), false, '', 'light');
  assert(inert.startsWith('<!doctype html><html lang="es" data-theme="light">') && !inert.includes('<script>'), 'an inert document has no listener');
  const text = previewDocument(read({ kind: 'text', text: 'a' }), true, '', 'dark');
  assert(text.includes('<style>:root{color-scheme:dark;background:Canvas;color:CanvasText}</style>'), 'a source listing paints the theme system colors over the white frame');
  assert(!text.includes('<script>'), 'a source listing reloads on a switch, so it carries no listener');
  const canvas = previewDocument({ revision: { snapshot: design } }, true, '', 'dark');
  assert(canvas.includes(escapeHtml("document.documentElement.dataset.theme = 'dark';")), 'each board starts in the panel theme');
  assert(canvas.includes(`event.data?.type === '${frameThemeMessage}'`), 'the canvas forwards a switch to its boards');
  assert(canvas.includes(escapeHtml(`${frameThemeListener};`)), 'each board takes the switches the canvas forwards');
  assert(!previewDocument({ revision: { snapshot: design } }, true).includes(escapeHtml("dataset.theme = '")), 'a publication canvas leaves its boards on the system theme');
  const published = previewDocument(read({ kind: 'text', text: 'a' }), true);
  assert(published.includes('<style>:root{color-scheme:light dark;background:Canvas;color:CanvasText}</style>') && !published.includes('<script>'), 'a published source listing follows the system appearance');
});

async function publishedKind(content: { kind: 'html' | 'markdown' | 'page'; text: string }) {
  const snapshot = { ...artifact.revision.snapshot, content };
  const handler = createPublicationApp(environment(), async (input) => String(input).endsWith('/consume')
    ? Response.json({ artifactId: 'artifact-a', userId: 'owner-a', sessionId: 'session-a', expiresAt: Date.now() + 60_000 })
    : Response.json({ ...artifact, revision: { ...artifact.revision, snapshot } }));
  const cookie = cookieHeader((await authorize(handler)).admitted);
  const get = (path: string, agent = 'Mozilla/5.0 Chrome/156.0.0.0 Safari/537.36') => handler(new Request(`${publish}${path}`, { headers: { cookie, 'sec-fetch-dest': path.includes('/content') ? 'iframe' : 'document', 'user-agent': agent } }));
  return { get };
}

const wiki = '# Wiki\n\n[RAG](../concepts/rag.md) [web](https://example.com) <script>alert(1)</script>';

test('a published Markdown page opens rendered, with relative links as text and raw HTML escaped', async () => {
  const { get } = await publishedKind({ kind: 'markdown', text: wiki });
  for (const agent of ['Mozilla/5.0 Chrome/156.0.0.0 Safari/537.36', 'Mozilla/5.0 Firefox/152.0']) {
    const page = await (await get('/a/artifact-a', agent)).text();
    assert(page.includes(`sandbox="${markdownPreviewSandbox}"`), 'the rendered frame grants link navigation and no scripts');
    assert(page.includes('src="/a/artifact-a/r/revision-1/content"'));
    assert.match(page, /<nav class="view-switch" aria-label="Modo de lectura"><a href="\/a\/artifact-a" aria-current="page" title="Vista">[\s\S]*?<a href="\/a\/artifact-a\?view=source" title="Código">/);
    const content = await get('/a/artifact-a/r/revision-1/content', agent);
    assert.equal(content.status, 200);
    assert.equal(content.headers.get('content-security-policy'), markdownPolicy);
    assert.equal(content.headers.get('connection-allowlist'), null, 'an empty allowlist would block the external link');
    const body = await content.text();
    assert.match(body, /<h1>Wiki<\/h1>/);
    assert(body.includes('<p>RAG <a href="https://example.com" target="_blank" rel="noopener noreferrer">web</a> &lt;script&gt;alert(1)&lt;/script&gt;</p>'), body);
    assert(!/<script|concepts\/rag/.test(body));
  }
});

test('the Código view of a published Markdown page shows its stored source', async () => {
  const { get } = await publishedKind({ kind: 'markdown', text: wiki });
  const page = await (await get('/a/artifact-a?view=source')).text();
  assert(page.includes('src="/a/artifact-a/r/revision-1/content?view=source"'));
  assert(page.includes('sandbox="allow-scripts"'));
  assert.match(page, /<a href="\/a\/artifact-a" title="Vista">[\s\S]*?<a href="\/a\/artifact-a\?view=source" aria-current="page" title="Código">/);
  const content = await get('/a/artifact-a/r/revision-1/content?view=source');
  assert.equal(content.headers.get('connection-allowlist'), '()');
  assert(content.headers.get('content-security-policy')!.endsWith('; sandbox allow-scripts'));
  assert(content.headers.get('content-security-policy')!.includes("script-src 'unsafe-inline'"));
  const body = await content.text();
  assert(body.includes(`<pre style="white-space:pre-wrap;overflow-wrap:anywhere;font:17px/1.6 system-ui">${escapeHtml(wiki)}</pre>`));
  assert(!/<h1|<a |<script/.test(body));
});

const scriptsOf = (html: string) => [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)].map(([, body]) => body);
const staticOf = (html: string) => html.replace(/<meta http-equiv="Content-Security-Policy" content="script-src '[^']+'">/, '').replace(`<script>${enhancementScript}</script>`, '');
const enhancementHash = `'sha256-${createHash('sha256').update(enhancementScript).digest('base64')}'`;
const tablePage = '<h1>Gastos</h1><table><thead><tr><th>Día</th><th>Total</th></tr></thead><tbody><tr><td>Sábado</td><td>120 000</td></tr><tr><td>Domingo</td><td>85 000</td></tr></tbody></table>';

test('a published page runs the platform enhancement only on the Chrome path, pinned by its hash', async () => {
  const { get } = await publishedKind({ kind: 'page', text: tablePage });
  const agents = {
    chrome: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/154.0.0.0 Safari/537.36',
    safari: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15',
    'iOS app': 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148',
    'Android app': 'Mozilla/5.0 (Linux; Android 15; Pixel 9 Build/AP3A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/154.0.0.0 Mobile Safari/537.36',
    'Chrome 151': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/151.0.0.0 Safari/537.36',
    firefox: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:152.0) Gecko/20100101 Firefox/152.0',
  };
  const served: Record<string, string> = {};
  for (const [name, agent] of Object.entries(agents)) {
    const enhanced = name === 'chrome';
    const outer = await (await get('/a/artifact-a', agent)).text();
    assert(outer.includes(`sandbox="${enhanced ? enhancedPageSandbox : markdownPreviewSandbox}"`), `${name} frames the page with ${enhanced ? 'scripts allowed' : 'no scripts'}`);
    const content = await get('/a/artifact-a/r/revision-1/content', agent);
    assert.equal(content.headers.get('content-security-policy'), enhanced ? enhancedPagePolicy : markdownPolicy, name);
    assert.equal(content.headers.get('connection-allowlist'), null, `${name}: an empty allowlist would block the page's links`);
    served[name] = await content.text();
    assert.deepEqual(scriptsOf(served[name]), enhanced ? [enhancementScript] : [], `${name} serves ${enhanced ? 'only the platform script' : 'no script'}`);
  }
  for (const name of Object.keys(agents).filter((name) => name !== 'chrome')) assert.equal(served[name], staticOf(served.chrome!), `${name} gets the static page that Chrome gets before the enhancement`);
  assert.notEqual(served.chrome, staticOf(served.chrome!));
  assert.deepEqual(enhancedPagePolicy.match(/script-src ([^;]+);/)?.[1], enhancementHash, 'the policy admits the enhancement script by its hash and no other script');
  assert.equal(enhancedPagePolicy, markdownPolicy.replace("script-src 'none'", `script-src ${enhancementHash}`).replace('; sandbox ', '; sandbox allow-scripts '), 'the enhanced policy differs from the static one only in the script it admits and allow-scripts');
  assert(served.chrome!.includes(`<meta http-equiv="Content-Security-Policy" content="script-src ${enhancementHash}">`), 'the document carries the same pin, so an export keeps it');
});

test('the content policy keeps author scripts and event handlers out of a page, so an enhanced page runs only the platform script', () => {
  const rejected = ['<p>Uno</p><script>alert(1)</script>', '<p onclick="go()">Uno</p>', '<img src="x" onerror="alert(1)" alt="">', '<a href="javascript:alert(1)">Uno</a>', '<p style="color:red">Uno</p>', '<svg onload="alert(1)"></svg>'];
  for (const text of rejected) assert.notDeepEqual(validatePage(text, []), [], `saving rejects ${text}`);
  const stored = { ...artifact.revision.snapshot, files: [], content: { kind: 'page' as const, text: `<p onclick="go()">Uno</p><script>alert(1)</script><a href="javascript:alert(2)">Dos</a>${tablePage}` } };
  const { document, policy } = publicationContent(stored, true, 'render');
  assert.deepEqual(scriptsOf(document), [enhancementScript], 'a stored page that slipped a script past an older vocabulary still renders with the platform script alone');
  assert(!/onclick|alert|javascript:/.test(staticOf(document)));
  assert.doesNotMatch(policy, /script-src[^;]*unsafe/, 'the policy allows no inline script but the hashed one');
});

test('only a Markdown page or its content accepts view=source, and no other query', async () => {
  const markdown = await publishedKind({ kind: 'markdown', text: wiki });
  for (const path of ['/a/artifact-a?view=render', '/a/artifact-a?view=source&x=1', '/a/artifact-a?view=SOURCE', '/a/artifact-a/r/revision-1/files/nested/file.html?view=source']) {
    assert.equal((await markdown.get(path)).status, 404, path);
  }
  const html = await publishedKind({ kind: 'html', text: '<h1>Hi</h1>' });
  for (const path of ['/a/artifact-a?view=source', '/a/artifact-a/r/revision-1/content?view=source']) assert.equal((await html.get(path)).status, 404, path);
  assert(!(await (await html.get('/a/artifact-a')).text()).includes('class="view-switch"'), 'only Markdown offers the switch');
});

test('a design content response carries the same headers as an HTML content response', async () => {
  const headers: Record<string, [string, string][]> = {};
  for (const [kind, snapshot] of [['html', artifact.revision.snapshot], ['design', design]] as const) {
    const handler = createPublicationApp(environment(), async (input) => String(input).endsWith('/consume')
      ? Response.json({ artifactId: 'artifact-a', userId: 'owner-a', sessionId: 'session-a', expiresAt: Date.now() + 60_000 })
      : Response.json({ ...artifact, revision: { ...artifact.revision, snapshot } }));
    const cookie = cookieHeader((await authorize(handler)).admitted);
    for (const agent of ['Mozilla/5.0 Chrome/156.0.0.0 Safari/537.36', 'Mozilla/5.0 Firefox/152.0']) {
      const response = await handler(new Request(`${publish}/a/artifact-a/r/revision-1/content`, { headers: { cookie, 'sec-fetch-dest': 'iframe', 'user-agent': agent } }));
      assert.equal(response.status, 200);
      headers[`${kind} ${agent}`] = [...response.headers];
      if (kind === 'design') assert((await response.text()).includes(agent.includes('Chrome') ? '<main class="canvas"' : 'Vista de código. Abre este diseño'));
    }
  }
  assert.deepEqual(headers['design Mozilla/5.0 Chrome/156.0.0.0 Safari/537.36'], headers['html Mozilla/5.0 Chrome/156.0.0.0 Safari/537.36']);
  assert.deepEqual(headers['design Mozilla/5.0 Firefox/152.0'], headers['html Mozilla/5.0 Firefox/152.0']);
});

test('the publication names the missing interactivity only for HTML rendered without scripts', () => {
  const urls = { library: 'https://panel.example.test/', project: (name: string) => name, content: '/content', attachment: (path: string) => path, view: () => '/a' };
  const html = { ...artifact, revision: { ...artifact.revision, snapshot: { ...artifact.revision.snapshot, content: { kind: 'html' as const, text: '<h1>Hi</h1>' } } } };
  assert(publicationDocument(html, urls, false).includes(`<p class="static-notice">${staticHtmlNotice}</p>`));
  assert(!publicationDocument(html, urls, true).includes('static-notice'));
  assert(!publicationDocument({ ...html, revision: { ...html.revision, snapshot: { ...html.revision.snapshot, content: { kind: 'text', text: 'x' } } } }, urls, false).includes('class="static-notice"'));
});
