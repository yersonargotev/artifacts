import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { eq } from 'drizzle-orm';
import { strFromU8, unzipSync } from 'fflate';
import { chromium, type BrowserContext, type Frame, type Page } from 'playwright';
import { markdownPolicy, markdownPreviewSandbox, supportsInteractiveHtml } from '../apps/publication/src/document.ts';
import { defaultTheme, palette, themePalette } from '../packages/artifacts/src/page/index.ts';
import { revisionMetadata } from '../packages/artifacts/src/revision.ts';
import type { Direction, Snapshot } from '../packages/contracts/src/index.ts';
import { canonicalJson, sha256 } from '../packages/contracts/src/serialization.ts';
import { artifact, artifactRevision } from '../packages/db/src/schema.ts';
import { grant } from './helpers.ts';
import { restCliFixture } from './rest-cli-fixture.ts';

const evidence = resolve(process.env.PAGE_EVIDENCE ?? `.test-artifacts/page-${Date.now()}`);
await mkdir(evidence, { recursive: true, mode: 0o700 });
const app = await restCliFixture({ directory: evidence });
const browser = await chromium.launch({ channel: 'chrome' });
const tokens = await grant(app, 'openid profile offline_access artifacts:read artifacts:write artifacts:publish');
const checks: string[] = [];

async function mcp(name: string, input: unknown) {
  const response = await fetch(app.config.resource, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: `Bearer ${tokens.access_token}`, 'mcp-protocol-version': '2025-11-25' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: input } }) });
  const text = await response.text();
  const payload = JSON.parse(text.startsWith('event:') ? text.split('\n').find((line) => line.startsWith('data:'))!.slice(5) : text);
  assert(!payload.error && !payload.result.isError, text);
  return payload.result.structuredContent;
}

const chart = '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="240" viewBox="0 0 640 240"><rect width="640" height="240" fill="#eff1f5"/><g fill="#1e66f5"><rect x="40" y="40" width="80" height="170"/><rect x="200" y="150" width="80" height="60"/></g><text x="40" y="232" font-family="sans-serif" font-size="14" fill="#4c4f69">Antes / después</text></svg>';
const page: Snapshot = {
  metadata: { title: 'Viaje a Guatapé', description: 'Prueba de una página en el panel y la publicación' },
  content: { kind: 'page', text: `<header><p>Informe · diciembre de 2026</p><h1>Viaje a Guatapé</h1><p>Lo que costó el fin de semana y lo que conviene repetir.</p></header>
<toc></toc>
<section><h2>Resumen</h2><p>El recorrido salió de <strong>Medellín</strong> el sábado. La <code>represa</code> cierra a las seis.</p>
<note><p><strong>Nota.</strong> Reservar la lancha con un día de anticipación.</p></note><note tone="warn"><p><strong>Cuidado.</strong> El parqueadero se llena antes de las diez.</p></note></section>
<section id="gastos"><h2>Gastos</h2><table><caption>Gastos por persona</caption><thead><tr><th scope="col">Día</th><th scope="col">Concepto</th><th scope="col">Total</th></tr></thead><tbody><tr><td>Sábado</td><td>Transporte y almuerzo en la plaza principal</td><td>120 000</td></tr><tr><td>Domingo</td><td>Lancha y entrada a la piedra</td><td>85 000</td></tr></tbody></table></section>
<figure><img src="images/chart.svg" alt="Gasto por día" width="640" height="240"><figcaption>Figura 1. Gasto por día.</figcaption></figure>
<code lang="ts" filename="gastos.ts" lines highlight="2">const total: number = 120000 + 85000;
const porPersona = total / 4;</code>
<ul><li>Llevar efectivo.</li><li>Subir temprano a la piedra.</li></ul>
<details><summary>Ver el itinerario</summary><ol><li>Salida a las seis.</li><li>Regreso a las ocho.</li></ol></details>
<section><h2>Plan</h2><grid><card title="Lancha" eyebrow="Domingo" meta="Muelle principal" status="Reservada" tone="ok"><p>Salida a las diez.</p></card></grid>
<callout tone="warn" title="Lluvia"><p>La lancha no sale con lluvia fuerte.</p></callout>
<tabs><tab label="Ida"><p>Bus de las seis.</p></tab><tab label="Regreso">Bus de las cuatro.</tab><tab label="Pago"><code lang="en">cash</code> o tarjeta.</tab></tabs></section>
<p>Más en <a href="https://example.com/guatape">la guía</a> y en <a href="#gastos">los gastos</a>.</p>
<footer><p>Fuente: recibos del viaje.</p></footer>` },
  files: [{ path: 'images/chart.svg', mediaType: 'image/svg+xml', encoding: 'utf8', data: chart }],
};

const agents = { chrome: undefined, inert: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15' } as const;
const themes = ['light', 'dark'] as const;
const widths = [375, 1280] as const;
const rgb = (hex: string) => `rgb(${[1, 3, 5].map((start) => Number.parseInt(hex.slice(start, start + 2), 16)).join(', ')})`;
const backgrounds = { light: rgb(themePalette(defaultTheme.name, 'blue', 'light').page), dark: rgb(themePalette(defaultTheme.name, 'blue', 'dark').page) };

/** Runs in the page frame: what a reader sees, and the lowest contrast of each kind of text against the surface it sits on. */
function inspect() {
  const canvas = new OffscreenCanvas(1, 1);
  const context = canvas.getContext('2d', { willReadFrequently: true })!;
  const rgba = (value: string) => {
    context.clearRect(0, 0, 1, 1);
    context.fillStyle = value;
    context.fillRect(0, 0, 1, 1);
    return Array.from(context.getImageData(0, 0, 1, 1).data) as [number, number, number, number];
  };
  const channel = (value: number) => { const c = value / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  const luminance = ([r, g, b]: number[]) => 0.2126 * channel(r!) + 0.7152 * channel(g!) + 0.0722 * channel(b!);
  const surface = (element: Element | null): [number, number, number, number] => {
    for (let e = element; e; e = e.parentElement) { const color = rgba(getComputedStyle(e).backgroundColor); if (color[3] === 255) return color; }
    return rgba(getComputedStyle(document.documentElement).backgroundColor);
  };
  const contrast: Record<string, number> = {};
  for (const selector of ['header p', 'h1', 'h2', 'p', 'strong', 'code', '.note p', '.note.warn p', 'caption', 'th', 'td', 'figcaption', 'li', 'summary', 'a', 'footer p', '.code figcaption', '.code .th-token', '.card h3', '.card-eyebrow', '.card-meta', '.card .pill', '.callout-title', '.callout p', '.tab-label', '.toc a']) {
    const ratios = Array.from(document.querySelectorAll(selector), (element) => {
      const [a, b] = [luminance(rgba(getComputedStyle(element).color)), luminance(surface(element))].sort((x, y) => y - x);
      return (a! + 0.05) / (b! + 0.05);
    });
    contrast[selector] = Math.round(Math.min(...ratios) * 100) / 100;
  }
  return {
    theme: document.documentElement.dataset.theme ?? null,
    background: getComputedStyle(document.body).backgroundColor,
    heading: getComputedStyle(document.querySelector('h1')!).fontFamily,
    fonts: Array.from(document.fonts, (face) => `${face.family} ${face.style} ${face.status}`).sort(),
    images: Array.from(document.images, (image) => image.complete ? image.naturalWidth : 0),
    code: { language: document.querySelector<HTMLElement>('.code pre')?.dataset.language, tokens: document.querySelectorAll('.code .th-token').length, marked: document.querySelectorAll('.code .th-line--highlighted').length, numbered: getComputedStyle(document.querySelector('.code .th-line')!, '::before').content },
    scripts: document.scripts.length,
    overflow: document.documentElement.scrollWidth - innerWidth,
    links: Array.from(document.links, (link) => [link.getAttribute('href'), link.target, link.rel]),
    toc: Array.from(document.querySelectorAll('nav.toc a'), (link) => [link.textContent, link.getAttribute('href'), Boolean(document.getElementById(link.getAttribute('href')!.slice(1))?.matches('h2'))]),
    // How far each tab's content starts below its label: the box around everything after the label, whether a block, bare text or an inline element.
    tabGaps: Array.from(document.querySelectorAll('.tabs > .tab'), (tab) => {
      const label = tab.querySelector(':scope > .tab-label')!;
      const content = document.createRange();
      content.setStartAfter(label);
      content.setEnd(tab, tab.childNodes.length);
      return Math.round(content.getBoundingClientRect().top - label.getBoundingClientRect().bottom);
    }),
    shown: ['.card', '.callout', '.tabs > .tab'].map((selector) => Array.from(document.querySelectorAll(selector)).filter((element) => element.getClientRects().length).map((element) => element.querySelector('h3, .callout-title')?.textContent)),
    contrast,
  };
}
type Seen = ReturnType<typeof inspect>;

function assertReadable(seen: Seen, theme: typeof themes[number], label: string) {
  assert.equal(seen.background, backgrounds[theme], `${label} paints the ${theme} background`);
  assert.match(seen.heading, /^"?Inter"?/, `${label} sets headings in the theme's display face`);
  for (const face of ['Inter normal', 'JetBrains Mono normal']) assert(seen.fonts.includes(`${face} loaded`), `${label} loads ${face}`);
  assert.deepEqual(seen.fonts.filter((face) => face.endsWith(' error')), [], `${label} loads every face it embeds without error`);
  assert.deepEqual(seen.images, [640], `${label} shows the attached image`);
  assert.deepEqual(seen.code, { language: 'ts', tokens: 6, marked: 1, numbered: '"1"' }, `${label} shows the TypeScript block highlighted, numbered and with its second line marked`);
  assert.equal(seen.scripts, 0, `${label} runs no script`);
  assert(seen.overflow <= 0, `${label} has no horizontal overflow (${seen.overflow}px)`);
  assert.deepEqual(seen.links, [['#resumen', '', ''], ['#gastos-2', '', ''], ['#plan', '', ''], ['https://example.com/guatape', '_blank', 'noopener noreferrer'], ['#gastos', '', '']], `${label} opens a web link in a new tab and keeps a fragment in the page`);
  assert.deepEqual(seen.toc, [['Resumen', '#resumen', true], ['Gastos', '#gastos-2', true], ['Plan', '#plan', true]], `${label} lists every h2 in the table of contents, linked to its heading`);
  assert.deepEqual(seen.shown, [['Lancha'], ['Lluvia'], ['Ida', 'Regreso', 'Pago']], `${label} shows the card, the callout and every tab as a titled section without a script`);
  for (const gap of seen.tabGaps) assert(gap >= 12 && gap <= 16, `${label} puts each tab label on its own line, 12 px above its block, text or inline content (gaps ${seen.tabGaps.join(', ')})`);
  for (const [selector, ratio] of Object.entries(seen.contrast)) assert(ratio >= 4.5, `${label} ${selector} contrast ${ratio} is below 4.5`);
}

// tsx keeps function names with a __name helper that evaluate does not carry into the frame.
const keepNames = 'globalThis.__name = (target) => target';

async function framed(page: Page, selector: string): Promise<Frame> {
  const frame = await (await page.locator(selector).elementHandle())!.contentFrame();
  assert(frame);
  await frame.getByRole('heading', { name: 'Viaje a Guatapé', level: 1 }).waitFor();
  await frame.evaluate(keepNames);
  await frame.evaluate(() => document.fonts.ready.then(() => undefined));
  return frame;
}

function watch(page: Page, errors: string[]) {
  const documents: { url: string; body: Promise<string>; headers: Record<string, string> }[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(`${message.location().url}: ${message.text()}`); });
  page.on('response', (response) => {
    if (response.request().isNavigationRequest() && response.frame() !== page.mainFrame()) documents.push({ url: response.url(), body: response.text(), headers: response.headers() });
  });
  return documents;
}

let context: BrowserContext | undefined;
try {
  const created: { artifactId: string; headRevisionId: string } = await mcp('artifacts_create', { requestId: randomUUID(), snapshot: page, project: 'Viajes' });
  await mcp('artifacts_publish', { requestId: randomUUID(), artifactId: created.artifactId, revisionId: created.headRevisionId, expectedPublicationVersion: 0 });
  const publicationUrl: string = (await mcp('artifacts_read', { artifactId: created.artifactId, response: 'compact' })).publication.url;
  checks.push('MCP creates a page with an image attachment and publishes it');

  const setup = await browser.newContext();
  const login = await setup.newPage();
  await login.goto(publicationUrl);
  await login.getByLabel('Correo electrónico').fill('owner@example.test');
  await login.getByLabel('Contraseña').fill(app.password);
  await login.getByRole('button', { name: 'Iniciar sesión', exact: true }).click();
  await login.waitForURL(publicationUrl);
  assert(supportsInteractiveHtml(await login.evaluate(() => navigator.userAgent)), 'this proof needs Chrome 152 or newer for its Chrome pass');
  const state = await setup.storageState();
  await setup.close();

  const served: Record<string, string> = {};
  const observations: Record<string, Seen> = {};
  for (const [agent, userAgent] of Object.entries(agents)) {
    for (const theme of themes) {
      for (const width of widths) {
        context = await browser.newContext({ storageState: state, viewport: { width, height: 900 }, colorScheme: theme, ...(userAgent ? { userAgent } : {}) });
        await context.addCookies([{ name: 'panel_theme', value: theme, url: app.dashboard }]);
        const errors: string[] = [];
        const view = await context.newPage();
        const documents = watch(view, errors);

        await view.goto(`${app.dashboard}/artifacts/${created.artifactId}`);
        assert.equal(await view.locator('iframe.preview').getAttribute('sandbox'), markdownPreviewSandbox, 'the panel frames a page with the Markdown sandbox');
        const panel = await framed(view, 'iframe.preview');
        const panelSeen = await panel.evaluate(inspect);
        assert.equal(panelSeen.theme, theme, 'the panel renders the page in its own theme');
        assertReadable(panelSeen, theme, `panel ${agent} ${theme} ${width}`);
        const panelDocument = documents.find(({ url }) => url.includes('/preview'))!;
        assert.equal(panelDocument.headers['content-security-policy'], markdownPolicy);
        assert.equal(panelDocument.headers['connection-allowlist'], undefined);
        served[`panel ${agent} ${theme}`] = await panelDocument.body;
        await view.screenshot({ path: join(evidence, `panel-${agent}-${theme}-${width}.png`) });
        await (await view.locator('iframe.preview').elementHandle())!.screenshot({ path: join(evidence, `panel-frame-${agent}-${theme}-${width}.png`) });
        observations[`panel ${agent} ${theme} ${width}`] = panelSeen;

        documents.length = 0;
        await view.goto(publicationUrl);
        assert.equal(await view.locator('main > iframe').getAttribute('sandbox'), markdownPreviewSandbox, 'the publication frames a page with the Markdown sandbox');
        assert.equal(await view.getByRole('link', { name: 'Código' }).count(), 0, 'a page offers no source view');
        const publication = await framed(view, 'main > iframe');
        const publicationSeen = await publication.evaluate(inspect);
        assert.equal(publicationSeen.theme, null, 'outside the panel the page follows the system appearance');
        assertReadable(publicationSeen, theme, `publication ${agent} ${theme} ${width}`);
        const publicationDocument = documents.find(({ url }) => url.endsWith('/content'))!;
        assert.equal(publicationDocument.headers['content-security-policy'], markdownPolicy);
        assert.equal(publicationDocument.headers['connection-allowlist'], undefined);
        served[`publication ${agent}`] = await publicationDocument.body;
        await view.screenshot({ path: join(evidence, `publication-${agent}-${theme}-${width}.png`) });
        await (await view.locator('main > iframe').elementHandle())!.screenshot({ path: join(evidence, `publication-frame-${agent}-${theme}-${width}.png`) });
        observations[`publication ${agent} ${theme} ${width}`] = publicationSeen;

        assert.deepEqual(errors, [], `${agent} ${theme} ${width} logs no error`);
        await context.close();
        context = undefined;
      }
    }
  }
  for (const theme of themes) assert.equal(served[`panel inert ${theme}`], served[`panel chrome ${theme}`], `the panel serves the same ${theme} page to Chrome and to an inert browser`);
  assert.equal(served['publication inert'], served['publication chrome'], 'the publication serves the same page to Chrome and to an inert browser');
  checks.push('the panel detail and the publication render the page with its display and body faces loaded, its image shown, its TypeScript code block highlighted on the server with numbered and marked lines, its table of contents, card, callout and stacked tabs with each label on its own line above block, text or inline content, no script, no horizontal overflow, and text contrast of at least 4.5, in light and dark, at 375 and 1280 px, in Chrome and inert');

  // Following a fragment link makes Playwright re-inject its scripts into the sandboxed frame, which logs errors the page did not cause, so this context listens for none.
  context = await browser.newContext({ storageState: state, viewport: { width: 1280, height: 900 } });
  const reader = await context.newPage();
  await reader.goto(`${app.dashboard}/artifacts/${created.artifactId}`);
  const contents = await framed(reader, 'iframe.preview');
  await contents.getByRole('navigation', { name: 'Contenido' }).getByRole('link', { name: 'Plan' }).click();
  await contents.waitForURL((url) => url.hash === '#plan');
  const top = await contents.getByRole('heading', { level: 2, name: 'Plan' }).evaluate((heading) => heading.getBoundingClientRect().top);
  assert(top >= 0 && top <= 24, `the table of contents scrolls the panel frame to the Plan section (${top}px)`);
  await (await reader.locator('iframe.preview').elementHandle())!.screenshot({ path: join(evidence, 'panel-frame-toc-plan.png') });
  await context.close();
  context = undefined;
  checks.push('a table of contents link scrolls the panel frame to its section without a script');

  const exported = await mcp('artifacts_export', { artifactId: created.artifactId, revisionId: created.headRevisionId });
  const archive = unzipSync(Buffer.from(exported.base64, 'base64'));
  const manifest = JSON.parse(strFromU8(archive['artifact.json']!));
  assert.equal(strFromU8(archive['index.html']!), served['publication chrome'], 'the exported index.html is the page the publication serves');
  const offlineDirectory = join(evidence, 'export');
  await mkdir(offlineDirectory, { recursive: true });
  for (const [path, bytes] of Object.entries(archive)) {
    await mkdir(join(offlineDirectory, path, '..'), { recursive: true });
    await writeFile(join(offlineDirectory, path), bytes);
  }
  for (const theme of themes) {
    context = await browser.newContext({ viewport: { width: 1280, height: 900 }, colorScheme: theme, offline: true });
    const requests: string[] = [];
    context.on('request', (request) => { if (!request.url().startsWith('file:') && !request.url().startsWith('data:')) requests.push(request.url()); });
    const offline = await context.newPage();
    await offline.goto(pathToFileURL(join(offlineDirectory, 'index.html')).href);
    await offline.evaluate(keepNames);
    await offline.evaluate(() => document.fonts.ready.then(() => undefined));
    assertReadable(await offline.evaluate(inspect), theme, `offline export ${theme}`);
    assert.deepEqual(requests, [], 'the exported page loads nothing from the network');
    await offline.screenshot({ path: join(evidence, `export-${theme}-1280.png`), fullPage: true });
    await context.close();
    context = undefined;
  }
  checks.push(`the exported ZIP's index.html equals the publication's document byte for byte, opens offline from file:// with no request, and renders readable in light and dark (designVersion ${manifest.rendered.designVersion})`);

  const contrasting: Direction = { ground: 'band', accent: 'magenta', type: 'literary', shape: 'soft' };
  // A write can no longer set a direction, so the page that kept one from before themes is stored as its head directly.
  const plain: { artifactId: string; headRevisionId: string } = await mcp('artifacts_create', { requestId: randomUUID(), snapshot: page, project: 'Viajes' });
  const directed: Snapshot = { ...page, content: { ...page.content, direction: contrasting } };
  const other = { artifactId: plain.artifactId, headRevisionId: randomUUID() };
  await app.db.insert(artifactRevision).values({ id: other.headRevisionId, artifactId: other.artifactId, parentRevisionId: plain.headRevisionId, sequence: 2, authorUserId: app.ownerId, authorClientId: 'page-proof', createdAt: new Date(), sha256: await sha256(canonicalJson(directed)), ...revisionMetadata(directed), snapshot: canonicalJson(directed) });
  await app.db.update(artifact).set({ headRevisionId: other.headRevisionId }).where(eq(artifact.id, other.artifactId));
  await mcp('artifacts_publish', { requestId: randomUUID(), artifactId: other.artifactId, revisionId: other.headRevisionId, expectedPublicationVersion: 0 });
  const otherUrl: string = (await mcp('artifacts_read', { artifactId: other.artifactId, response: 'compact' })).publication.url;
  const differences: Record<string, number> = {};
  for (const theme of themes) {
    for (const width of widths) {
      context = await browser.newContext({ storageState: state, viewport: { width, height: 900 }, colorScheme: theme });
      const view = await context.newPage();
      const shots: Buffer[] = [];
      const looks = [];
      for (const [label, url] of [['default', publicationUrl], ['contrasting', otherUrl]] as const) {
        await view.goto(url);
        const frame = await framed(view, 'main > iframe');
        const seen = await frame.evaluate(inspect);
        for (const [selector, ratio] of Object.entries(seen.contrast)) assert(ratio >= 4.5, `${label} ${theme} ${width} ${selector} contrast ${ratio} is below 4.5`);
        assert.deepEqual(seen.fonts.filter((face) => face.endsWith(' error')), [], `${label} loads every face it embeds`);
        assert(seen.overflow <= 0, `${label} ${theme} ${width} has no horizontal overflow`);
        looks.push({ ...seen, ...await frame.evaluate(() => ({ box: getComputedStyle(document.querySelector('details')!).borderRadius, link: getComputedStyle(document.querySelector('a')!).color, header: getComputedStyle(document.querySelector('header')!).backgroundColor })) });
        const shot = await (await view.locator('main > iframe').elementHandle())!.screenshot({ path: join(evidence, `direction-${label}-${theme}-${width}.png`) });
        shots.push(shot);
      }
      const [first, second] = looks;
      assert.equal(first!.background, backgrounds[theme]);
      assert.equal(second!.background, rgb(palette(contrasting, theme).page));
      for (const key of ['heading', 'box', 'link', 'header'] as const) assert.notEqual(first![key], second![key], `${theme} ${width}: the theme and the direction differ in ${key}`);
      assert.match(second!.heading, /^"?Fraunces"?/);
      assert(second!.fonts.includes('Fraunces normal loaded') && second!.fonts.includes('Literata normal loaded') && !second!.fonts.some((face) => face.startsWith('Inter')), 'the contrasting page embeds only its own faces');
      await view.goto('about:blank');
      differences[`${theme} ${width}`] = await view.evaluate(async (sources) => {
        const pixels = await Promise.all(sources.map(async (source) => {
          const image = new Image();
          image.src = source;
          await image.decode();
          const canvas = new OffscreenCanvas(image.width, image.height);
          const context2d = canvas.getContext('2d')!;
          context2d.drawImage(image, 0, 0);
          return context2d.getImageData(0, 0, image.width, image.height).data;
        }));
        const [left, right] = pixels as [Uint8ClampedArray, Uint8ClampedArray];
        let changed = 0;
        for (let index = 0; index < left.length; index += 4) if (Math.abs(left[index]! - right[index]!) + Math.abs(left[index + 1]! - right[index + 1]!) + Math.abs(left[index + 2]! - right[index + 2]!) > 30) changed++;
        return Math.round((changed / (left.length / 4)) * 1000) / 1000;
      }, shots.map((shot) => `data:image/png;base64,${shot.toString('base64')}`));
      assert(differences[`${theme} ${width}`]! > 0.1, `${theme} ${width}: the theme and the direction differ in ${differences[`${theme} ${width}`]} of the pixels`);
      await context.close();
      context = undefined;
    }
  }
  checks.push(`a page in the default theme and one with a stored contrasting direction differ in heading face, box shape, link color and header band, keep text contrast of at least 4.5, and differ in this share of pixels: ${JSON.stringify(differences)}`);

  await writeFile(join(evidence, 'observations.json'), JSON.stringify(observations, null, 2));
  await writeFile(join(evidence, 'checks.json'), JSON.stringify(checks, null, 2));
  console.log(JSON.stringify({ evidence, checks }, null, 2));
} finally {
  await context?.close();
  await browser.close();
  await app.close();
}
