import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { strFromU8, unzipSync } from 'fflate';
import { createArtifactStore } from '../packages/artifacts/src/index.ts';
import { defaultTheme, designVersion, enhancementScript, enhancementSource, pageDesign, renderPage, themePalette, validatePage } from '../packages/artifacts/src/page/index.ts';
import { createArtifactHttpClient } from '../packages/client/src/index.ts';
import type { Actor, ArtifactRead, Snapshot } from '../packages/contracts/src/index.ts';
import { enhancedPagePolicy, enhancedPageSandbox, markdownPolicy, markdownPreviewSandbox, publicationContent, publicationDocument } from '../apps/publication/src/document.ts';
import { previewResponse } from '../apps/dashboard/src/preview.ts';
import { previewSandbox } from '../apps/dashboard/src/presentation.ts';
import { enhancementModule, pageEnhancement } from '../scripts/page-enhancement.ts';
import { fontsModule, pageFonts } from '../scripts/page-fonts.ts';
import { fixture, grant } from './helpers.ts';

const fullScope = 'openid profile offline_access artifacts:read artifacts:write artifacts:publish';
const chart = '<svg xmlns="http://www.w3.org/2000/svg" width="4" height="2"><rect width="4" height="2" fill="#1e66f5"/></svg>';
const files: Snapshot['files'] = [
  { path: 'images/chart.svg', mediaType: 'image/svg+xml', encoding: 'utf8', data: chart },
  { path: 'images/dot.png', mediaType: 'image/png', encoding: 'base64', data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=' },
  { path: 'notes.txt', mediaType: 'text/plain', encoding: 'utf8', data: 'Notas' },
];
const source = `<header><p>Informe · diciembre</p><h1>Viaje a Guatapé</h1><p>Notas del recorrido.</p></header>
<note tone="warn"><p><strong>Atención.</strong> La represa cierra a las seis.</p></note>
<table><caption>Gastos</caption><thead><tr><th scope="col">Día</th><th>Total</th></tr></thead><tbody><tr><td>Sábado</td><td>120 000</td></tr></tbody></table>
<figure><img src="images/chart.svg" alt="Gastos por día"><figcaption>Gastos por día.</figcaption></figure>
<p>Más en <a href="https://example.com/guatape">la guía</a> y <a href="#gastos">los gastos</a>.</p>`;
const page: Snapshot = { metadata: { title: 'Viaje a Guatapé', description: 'Notas de viaje.' }, content: { kind: 'page', text: source }, files };
const messages = (text: string, attached = files) => validatePage(text, attached).map(({ message }) => message);

async function storeFixture() {
  const app = await fixture();
  const signedIn = await app.auth.api.getSession({ headers: new Headers({ cookie: app.cookie }) });
  assert(signedIn);
  const actor: Actor = { userId: app.ownerId, sessionId: signedIn.session.id, clientId: 'page-test', scopes: ['artifacts:read', 'artifacts:write', 'artifacts:publish'] };
  return { ...app, actor, store: createArtifactStore(app.db, { access: app.config.access, publishOrigin: 'https://published.example.test' }) };
}

test('each validation rule rejects a page with a message that names the element or attribute and its position', () => {
  const rules: [string, string][] = [
    ['<style>p{color:red}</style>', '<style> at 1:1 is not allowed: a page takes its look from the platform'],
    ['<p>Uno</p>\n<script>alert(1)</script>', '<script> at 2:1 is not allowed: a page runs no scripts'],
    ['<p style="color:red">Uno</p>', 'Attribute style of <p> at 1:4 is not allowed: a page takes its look from the platform'],
    ['<p onclick="go()">Uno</p>', 'Attribute onclick of <p> at 1:4 is not allowed: a page runs no scripts'],
    ['<img src="data:image/png;base64,AAAA" alt="Punto">', 'Attribute src of <img> at 1:6 holds a data: URI, but a page embeds no bytes, so attach them as a file and name its path'],
    ['<p>Copia data:text/plain,hola</p>', 'data: URI at 1:10 is not allowed: a page embeds no bytes, so attach them as a file and name its path'],
    ['<iframe src="https://example.com"></iframe>', '<iframe> at 1:1 is not allowed in a page'],
    ['<!doctype html>\n<p>Uno</p>', '<!doctype> at 1:1 is not allowed: a page is body content only'],
    ['<body><p>Uno</p></body>', '<body> at 1:1 is not allowed: a page is body content, without <html>, <head> or <body>'],
    ['<div class="card">Uno</div>', 'Attribute class of <div> at 1:6 is not allowed; <div> takes id, title and lang'],
    ['<a href="javascript:alert(1)">Uno</a>', 'Attribute href of <a> at 1:4 must be an http, https or mailto URL, or a #fragment'],
    ['<note tone="loud">Uno</note>', 'Attribute tone of <note> at 1:7 must be accent, ok, warn or bad'],
    ['<li>Uno</li>', '<li> at 1:1 belongs inside <ul> or <ol>'],
    ['<table><tr><td colspan="0">Uno</td></tr></table>', 'Attribute colspan of <td> at 1:16 must be a whole number from 1 to 1000'],
    ['<img src="photo.png" alt="Foto">', 'Attribute src of <img> at 1:6 names photo.png, which is not an attached file'],
    ['<img src="notes.txt" alt="Notas">', 'Attribute src of <img> at 1:6 names notes.txt, which is text/plain, not an image'],
    ['<p>Uno</p><img src="images/dot.png">', '<img> at 1:11 is missing its alt attribute'],
    ['<ul><p>Uno</p></ul>', '<p> at 1:5 cannot be inside <ul>, which holds only <li>'],
    ['<ul>\n  Uno</ul>', 'Text at 2:3 cannot be inside <ul>, which holds only <li>'],
    ['<p><note>Uno</note></p>', '<note> at 1:4 cannot be inside <p>, which holds only text and inline elements'],
    ['<table><tr><th rowspan="x">Uno</th></tr></table>', 'Attribute rowspan of <th> at 1:16 must be a whole number from 1 to 1000'],
  ];
  for (const [text, message] of rules) assert.deepEqual(messages(text), [message], text);
  const flood = Array.from({ length: 25 }, () => '<p class="x">Uno</p>').join('\n');
  assert.deepEqual(messages(flood).slice(19), ['Attribute class of <p> at 20:4 is not allowed; <p> takes id, title and lang', '5 more issues from 21:4'], 'a page with many issues reports the first 20 and counts the rest');
});

test('a page of semantic HTML, notes, tables, links and attached images passes validation', () => {
  assert.deepEqual(messages(source), []);
  assert.deepEqual(messages('<details open><summary>Más</summary><dl><dt>Fecha</dt><dd><time datetime="2026-12-13">13 de diciembre</time></dd></dl></details><ol start="3"><li><a href="mailto:ana@example.com">Ana</a></li></ol><pre><code>&lt;style&gt;</code></pre><hr><blockquote><p>Cita</p></blockquote>'), []);
});

test('the renderer expands each component and inlines the stylesheet, fonts and images without a script', () => {
  const html = renderPage(page);
  const body = html.slice(html.indexOf('<main class="page">'));
  assert.match(body, /<div class="note warn" role="note"><p><strong>Atención\.<\/strong>/, 'a note becomes a role=note block with its tone');
  assert.match(renderPage({ ...page, content: { kind: 'page', text: '<note>Uno</note><note tone="accent">Dos</note>' } }), /<div class="note" role="note">Uno<\/div><div class="note" role="note">Dos<\/div>/, 'accent is the default tone');
  assert.match(body, /<div class="table"><table><caption>Gastos<\/caption>/, 'a table sits in a scrolling surface');
  assert.match(body, /<a href="https:\/\/example\.com\/guatape" target="_blank" rel="noopener noreferrer">la guía<\/a> y <a href="#gastos">los gastos<\/a>/, 'a web link opens a new tab and a fragment stays in the page');
  assert.ok(body.includes(`<img src="data:image/svg+xml;base64,${Buffer.from(chart).toString('base64')}" alt="Gastos por día">`), 'an image names its attachment and renders it inline');
  assert.equal(html.includes('<script'), false);
  const used = new Set(['Inter', 'JetBrains Mono']);
  for (const face of pageDesign.faces) assert.equal(html.includes(`font-family:"${face.family}";font-style:${face.style};font-weight:${face.weight};font-display:swap;src:url(data:font/woff2;base64,${face.woff2})`), used.has(face.family), `${face.family} ${face.style} is embedded only when the default theme uses it`);
  assert.match(html, /^<!doctype html><html lang="es"><head>/, 'without a theme the page follows the system appearance');
  assert.ok(html.includes(`@media(prefers-color-scheme:dark){:root:not([data-theme=light]){--page:${themePalette(defaultTheme.name, 'blue', 'dark').page};`), 'the dark palette applies under the system appearance');
  assert.match(renderPage(page, { theme: 'dark' }), /^<!doctype html><html lang="es" data-theme="dark">/);
  assert.match(renderPage({ ...page, content: { kind: 'page', text: '<p>a &amp; b &lt;c&gt; «d»</p>' } }), /<main class="page"><p>a &amp; b &lt;c&gt; «d»<\/p><\/main>/, 'text is escaped once');
});

test('rendering keeps only what the vocabulary admits, even for a page stored before a rule changed', () => {
  const stored = { ...page, content: { kind: 'page' as const, text: '<script>alert(1)</script><style>p{}</style><p style="color:red" onclick="go()" title="Uno">Uno</p><font><b>Dos</b></font><a href="javascript:alert(1)">Tres</a><img src="missing.png" alt="Nada">' } };
  assert.match(renderPage(stored), /<main class="page"><p title="Uno">Uno<\/p><b>Dos<\/b><a>Tres<\/a><\/main>/);
});

test('the fonts module matches the woff2 files the artifacts-design skill bundles', async () => {
  assert.equal(await readFile(fontsModule, 'utf8'), await pageFonts(), 'run pnpm page:fonts');
});

test('a CSS change in the renderer changes how an existing page looks without creating a revision', async () => {
  const app = await storeFixture();
  try {
    const created = await app.store.create(app.actor, { requestId: randomUUID(), snapshot: page });
    const stored = (await app.store.read(app.actor, { artifactId: created.artifactId })).revision.snapshot;
    const { theme, ...content } = stored.content;
    assert.deepEqual({ ...stored, content }, page, 'the revision holds the source, its attachments and its theme, nothing the renderer adds');
    assert.deepEqual(theme, defaultTheme);
    const redesign = { ...pageDesign, stylesheet: pageDesign.stylesheet.replace('--width:1120px', '--width:960px') };
    const before = renderPage(stored);
    const after = renderPage(stored, { design: redesign });
    assert.notEqual(after, before);
    assert.equal(after.replace('--width:960px', '--width:1120px'), before, 'only the design changed in the rendered page');
    assert.deepEqual((await app.store.history(app.actor, { artifactId: created.artifactId })).items.map(({ id }) => id), [created.headRevisionId]);
  } finally { await app.close(); }
});

test('create, update, edit and batch reject an invalid page and write nothing', async () => {
  const app = await storeFixture();
  try {
    const invalid = { ...page, content: { kind: 'page' as const, text: '<p style="color:red">Uno</p>' } };
    const issue = { code: 'custom', path: ['content', 'text'], message: 'Attribute style of <p> at 1:4 is not allowed: a page takes its look from the platform' };
    await assert.rejects(app.store.create(app.actor, { requestId: randomUUID(), snapshot: invalid }), (error: { name: string; issues: unknown[] }) => error.name === 'ZodError' && assert.partialDeepStrictEqual(error.issues, [issue]) === undefined);
    const created = await app.store.create(app.actor, { requestId: randomUUID(), snapshot: page });
    const head = { artifactId: created.artifactId, expectedRevisionId: created.headRevisionId };
    await assert.rejects(app.store.update(app.actor, { requestId: randomUUID(), ...head, snapshot: invalid }), { name: 'ZodError', message: /Attribute style of <p> at 1:4/ });
    await assert.rejects(app.store.edit(app.actor, { requestId: randomUUID(), ...head, edits: [{ old: '<h1>Viaje a Guatapé</h1>', new: '<h1>Viaje</h1><script>alert(1)</script>' }] }), { name: 'ZodError', message: /<script> at 1:49 is not allowed: a page runs no scripts/ });
    await assert.rejects(app.store.edit(app.actor, { requestId: randomUUID(), ...head, edits: [{ old: 'images/chart.svg', new: 'images/missing.svg' }] }), { name: 'ZodError', message: /names images\/missing\.svg, which is not an attached file/ });
    await assert.rejects(app.store.batch(app.actor, { requestId: randomUUID(), operations: [{ op: 'create', snapshot: page }, { op: 'edit', ...head, edits: [{ old: '<note tone="warn">', new: '<note tone="loud">' }] }] }), (error: { name: string; issues: { path: unknown[]; message: string }[] }) => error.name === 'ZodError' && assert.deepEqual(error.issues.map(({ path, message }) => ({ path, message })), [{ path: ['operations', 1, 'content', 'text'], message: 'Attribute tone of <note> at 2:7 must be accent, ok, warn or bad' }]) === undefined);
    await assert.rejects(app.store.update(app.actor, { requestId: randomUUID(), ...head, snapshot: { ...page, content: { kind: 'page', text: '<grid><card title="Uno" bogus="1"></card><callout tone="neutral">Dos</callout></grid>' } } }), { name: 'ZodError', message: /Attribute bogus of <card> at 1:25 is not allowed; <card> takes id, title, lang, eyebrow, meta, status, tone, href, image, variant, size and span[\s\S]*Attribute tone of <callout> at 1:51 must be info, ok, warn, bad or tip/ });
    assert.deepEqual((await app.store.list(app.actor, {})).items.map(({ artifactId }) => artifactId), [created.artifactId]);
    assert.deepEqual((await app.store.history(app.actor, { artifactId: created.artifactId })).items.map(({ sequence }) => sequence), [1]);
  } finally { await app.close(); }
});

test('search finds a page by the text its components show and not by its markup', async () => {
  const app = await storeFixture();
  try {
    const text = '<h1>Embalse</h1><p title="contraseña">La represa de Guatapé</p><note>Llevar efectivo</note><stats><stat value="4815">Visitantes</stat></stats><chart id="oculto" type="bar" label="Llegadas por mes" unit="lanchas"><data value="12">Enero</data></chart>';
    const created = await app.store.create(app.actor, { requestId: randomUUID(), snapshot: { ...page, content: { kind: 'page', text } } });
    for (const query of ['guatape', 'efectivo', 'embalse', '4815', 'llegadas', 'lanchas']) assert.deepEqual((await app.store.search(app.actor, { query })).items.map(({ artifactId }) => artifactId), [created.artifactId], query);
    for (const query of ['contraseña', 'note', 'title', 'oculto', 'stat', 'chart']) assert.deepEqual((await app.store.search(app.actor, { query })).items, [], query);
  } finally { await app.close(); }
});

test('the export carries the source, the page baked as the publication serves it, and the design version', async () => {
  const app = await storeFixture();
  try {
    const created = await app.store.create(app.actor, { requestId: randomUUID(), snapshot: page });
    const archive = unzipSync(Buffer.from((await app.store.export(app.actor, { artifactId: created.artifactId, revisionId: created.headRevisionId })).base64, 'base64'));
    assert.deepEqual(Object.keys(archive), ['artifact.json', 'content.page.html', 'index.html', 'files/images/chart.svg', 'files/images/dot.png', 'files/notes.txt']);
    const manifest = JSON.parse(strFromU8(archive['artifact.json']!));
    assert.deepEqual([manifest.content, manifest.rendered], [{ kind: 'page', path: 'content.page.html', theme: defaultTheme }, { path: 'index.html', designVersion }]);
    assert.match(designVersion, /^[a-f0-9]{12}$/);
    assert.equal(strFromU8(archive['content.page.html']!), source);
    assert.equal(strFromU8(archive['index.html']!), publicationContent(created.revision.snapshot, true, 'render').document, 'the offline page is the document the publication frames in Chrome');
    assert(strFromU8(archive['index.html']!).endsWith(`</main><script>${enhancementScript}</script></body></html>`), 'the offline page carries the enhancement script');
  } finally { await app.close(); }
});

test('the panel and the publication frame a page static with the Markdown policy and sandbox, and add the enhancement only on the Chrome path, in either theme', async () => {
  const withoutEnhancement = (html: string) => html.replace(`<meta http-equiv="Content-Security-Policy" content="script-src ${enhancementSource}">`, '').replace(`<script>${enhancementScript}</script>`, '');
  assert.deepEqual(publicationContent(page, false, 'render'), { document: renderPage(page), policy: markdownPolicy, navigates: true });
  assert.deepEqual(publicationContent(page, true, 'render'), { document: renderPage(page, { enhanced: true }), policy: enhancedPagePolicy, navigates: true });
  assert.equal(withoutEnhancement(renderPage(page, { enhanced: true })), renderPage(page), 'the enhanced document is the static one plus the script and its pin');
  const read: ArtifactRead = { artifactId: 'page-artifact', ownerId: 'owner', headRevisionId: 'r1', project: null, slug: null, publication: { revisionId: 'r1', version: 1, url: 'https://published.example.test/a/page-artifact' }, revision: { id: 'r1', parentRevisionId: null, sequence: 1, authorUserId: 'owner', authorClientId: 'client', createdAt: new Date(0).toISOString(), sha256: '0'.repeat(64), snapshot: page } };
  for (const enhanced of [true, false]) {
    const wrapper = publicationDocument(read, { library: '/', project: () => '/', content: '/content', attachment: () => '/file', view: () => '/' }, enhanced);
    assert.ok(wrapper.includes(`<iframe title="Contenido del artefacto" sandbox="${enhanced ? enhancedPageSandbox : markdownPreviewSandbox}"`));
    assert.equal(wrapper.includes('class="view-switch"'), false);
  }
  const agents = { 'Mozilla/5.0 (Macintosh) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/152.0.0.0 Safari/537.36': true, 'Mozilla/5.0 (iPhone) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1': false, 'Mozilla/5.0 (Linux; Android 15; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/154.0.0.0 Mobile Safari/537.36': false };
  for (const [userAgent, enhanced] of Object.entries(agents)) {
    assert.equal(previewSandbox('page', userAgent), enhanced ? enhancedPageSandbox : markdownPreviewSandbox);
    for (const theme of ['light', 'dark'] as const) {
      const response = previewResponse({ artifactId: read.artifactId, revision: read.revision, links: null }, userAgent, theme);
      assert.equal(await response.text(), renderPage(page, { theme, enhanced }));
      assert.equal(response.headers.get('content-security-policy'), enhanced ? enhancedPagePolicy : markdownPolicy);
      assert.equal(response.headers.get('connection-allowlist'), null);
    }
  }
});

test('the enhancement module is built from its source', async () => {
  assert.equal(await readFile(enhancementModule, 'utf8'), await pageEnhancement(), 'run pnpm page:enhancement');
});

type ToolResult = { isError?: boolean; structuredContent: Record<string, any> };

test('MCP and the REST client create, read, edit, publish and export a page, and MCP names an invalid page', async () => {
  for (const transport of ['mcp', 'rest'] as const) {
    const app = await fixture({ transport });
    try {
      const token = (await grant(app, fullScope)).access_token;
      if (transport === 'mcp') {
        const tool = async (name: string, input: unknown): Promise<ToolResult> => {
          const response = await fetch(app.config.resource, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: `Bearer ${token}`, 'mcp-protocol-version': '2025-11-25' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: input } }) });
          const body = await response.text();
          return JSON.parse(body.startsWith('event:') ? body.split('\n').find((line) => line.startsWith('data:'))!.slice(5) : body).result;
        };
        const rejected = await tool('artifacts_create', { requestId: randomUUID(), snapshot: { ...page, content: { kind: 'page', text: '<p>Uno</p><style>p{}</style>' } } });
        assert.deepEqual([rejected.isError, rejected.structuredContent], [true, { error: 'invalid_input', message: 'Input does not match the command schema', issues: [{ code: 'custom', path: ['content', 'text'], message: '<style> at 1:11 is not allowed: a page takes its look from the platform' }] }]);
        const created = (await tool('artifacts_create', { requestId: randomUUID(), snapshot: page, slug: 'guatape' })).structuredContent;
        assert.equal(created.revision.snapshot.content.kind, 'page');
        const read = (await tool('artifacts_read', { slug: 'guatape' })).structuredContent;
        assert.equal(read.revision.snapshot.content.text, source);
        const edited = (await tool('artifacts_edit', { requestId: randomUUID(), slug: 'guatape', expectedRevisionId: created.headRevisionId, edits: [{ old: 'cierra a las seis', new: 'cierra a las siete' }] })).structuredContent;
        assert.equal(edited.revision.sequence, 2);
        const published = (await tool('artifacts_publish', { requestId: randomUUID(), artifactId: created.artifactId, revisionId: edited.headRevisionId, expectedPublicationVersion: 0 })).structuredContent;
        assert.equal(published.version, 1);
        const exported = (await tool('artifacts_export', { artifactId: created.artifactId, revisionId: edited.headRevisionId })).structuredContent;
        assert.match(strFromU8(unzipSync(Buffer.from(exported.base64, 'base64'))['index.html']!), /cierra a las siete/);
      } else {
        const client = createArtifactHttpClient({ resource: app.config.resource, accessToken: token });
        const created = await client.create({ requestId: randomUUID(), snapshot: page });
        assert.equal((await client.read({ artifactId: created.artifactId, response: 'full' })).revision.snapshot.content.text, source);
        const edited = await client.edit({ requestId: randomUUID(), artifactId: created.artifactId, expectedRevisionId: created.headRevisionId, edits: [{ old: 'cierra a las seis', new: 'cierra a las siete' }] });
        assert.equal((await client.publish({ requestId: randomUUID(), artifactId: created.artifactId, revisionId: edited.headRevisionId, expectedPublicationVersion: 0 })).version, 1);
        const exported = await client.export({ artifactId: created.artifactId, revisionId: edited.headRevisionId });
        assert.match(strFromU8(unzipSync(exported.bytes)['index.html']!), /cierra a las siete/);
      }
    } finally { await app.close(); }
  }
});

function cli(args: string[], environment: Record<string, string>) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('ARTIFACTS_')));
  return new Promise<{ code: number | null; stdout: string; stderr: string }>((resolve, reject) => {
    const child = spawn(process.execPath, ['--import', 'tsx', fileURLToPath(new URL('../apps/cli/src/index.ts', import.meta.url)), ...args], { env: { ...env, ...environment }, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8').on('data', (chunk) => { stdout += chunk; });
    child.stderr.setEncoding('utf8').on('data', (chunk) => { stderr += chunk; });
    child.on('error', reject);
    child.on('close', (code) => resolve({ code, stdout, stderr }));
  });
}

test('the CLI creates, reads, edits, publishes and exports a page', async () => {
  const app = await fixture({ transport: 'rest' });
  const directory = await mkdtemp(join(tmpdir(), 'artifacts-cli-page-'));
  try {
    const environment = { ARTIFACTS_SERVER: app.config.resource, ARTIFACTS_STATE_DIR: join(directory, 'state'), ARTIFACTS_ACCESS_TOKEN: (await grant(app, fullScope)).access_token };
    const run = async (args: string[]) => {
      const result = await cli(args, environment);
      assert.equal(result.code, 0, result.stderr);
      return JSON.parse(result.stdout);
    };
    await writeFile(join(directory, 'page.json'), JSON.stringify(page));
    await writeFile(join(directory, 'edits.json'), JSON.stringify({ edits: [{ old: 'cierra a las seis', new: 'cierra a las siete' }] }));
    const created = await run(['create', '--snapshot', join(directory, 'page.json'), '--project', 'Viajes', '--slug', 'guatape']);
    assert.equal((await run(['read', '--slug', 'guatape', '--project', 'Viajes'])).revision.snapshot.content.kind, 'page');
    const edited = await run(['edit', created.artifactId, '--edits', join(directory, 'edits.json'), '--expected-revision', created.headRevisionId]);
    assert.equal((await run(['publish', created.artifactId, '--revision', edited.headRevisionId, '--expected-version', '0'])).version, 1);
    await run(['export', created.artifactId, '--revision', edited.headRevisionId, '--out', join(directory, 'page.zip')]);
    const archive = unzipSync(await readFile(join(directory, 'page.zip')));
    assert.equal(JSON.parse(strFromU8(archive['artifact.json']!)).rendered.designVersion, designVersion);
    assert.match(strFromU8(archive['index.html']!), /cierra a las siete/);
  } finally {
    await app.close();
    await rm(directory, { recursive: true, force: true });
  }
});
