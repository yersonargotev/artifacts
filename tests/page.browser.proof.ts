import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { eq } from 'drizzle-orm';
import { strFromU8, unzipSync } from 'fflate';
import { chromium, type BrowserContext, type Frame, type Locator, type Page } from 'playwright';
import { enhancedPagePolicy, enhancedPageSandbox, markdownPolicy, markdownPreviewSandbox, supportsInteractiveHtml } from '../apps/publication/src/document.ts';
import { defaultTheme, enhancementScript, enhancementSource, palette, themePalette } from '../packages/artifacts/src/page/index.ts';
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
<section id="gastos"><h2>Gastos</h2><table><caption>Gastos por persona</caption><thead><tr><th scope="col">Día</th><th scope="col">Concepto</th><th scope="col">Total</th></tr></thead><tbody><tr><td>Sábado</td><td>Transporte y almuerzo en la plaza principal</td><td>120 000</td></tr><tr><td>Domingo</td><td>Lancha y entrada a la piedra</td><td>85 000</td></tr><tr><td>Lunes</td><td>Desayuno en el pueblo</td><td>18 500</td></tr><tr><td>Martes</td><td>Museo de la represa</td><td>30 000</td></tr><tr><td>Miércoles</td><td>Café y postres</td><td>9 000</td></tr><tr><td>Jueves</td><td>Taxi a la terminal</td><td>12 000</td></tr></tbody></table>
<chart type="bar" label="Gasto por día" unit="COP"><data value="120000">Sábado</data><data value="85000">Domingo</data><data value="18500">Lunes</data></chart></section>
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
  for (const selector of ['header p', 'h1', 'h2', 'p', 'strong', 'code', '.note p', '.note.warn p', 'caption', 'th', 'td', 'figcaption', 'li', 'summary', 'a', 'footer p', '.code figcaption', '.code .th-token', '.card h3', '.card-eyebrow', '.card-meta', '.card .pill', '.callout-title', '.callout p', '.tab-label', '.toc a', '[role=tab]', '[role=tab][aria-selected=true]', '.sort', '.table-filter', '.code-copy']) {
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
    enhancement: { tabs: Array.from(document.querySelectorAll('[role=tab]'), (tab) => tab.textContent), sortable: document.querySelectorAll('th[data-sortable]').length, filters: document.querySelectorAll('.table-filter').length, copy: document.querySelectorAll('.code-copy').length, tips: document.querySelectorAll('.chart-tip').length },
    contrast,
  };
}
type Seen = ReturnType<typeof inspect>;

const enhancement = { tabs: ['Ida', 'Regreso', 'Pago'], sortable: 3, filters: 1, copy: 1, tips: 1 };
const noEnhancement = { tabs: [], sortable: 0, filters: 0, copy: 0, tips: 0 };

function assertReadable(seen: Seen, theme: typeof themes[number], label: string, enhanced: boolean) {
  assert.equal(seen.background, backgrounds[theme], `${label} paints the ${theme} background`);
  assert.match(seen.heading, /^"?Inter"?/, `${label} sets headings in the theme's display face`);
  for (const face of ['Inter normal', 'JetBrains Mono normal']) assert(seen.fonts.includes(`${face} loaded`), `${label} loads ${face}`);
  assert.deepEqual(seen.fonts.filter((face) => face.endsWith(' error')), [], `${label} loads every face it embeds without error`);
  assert.deepEqual(seen.images, [640], `${label} shows the attached image`);
  assert.deepEqual(seen.code, { language: 'ts', tokens: 6, marked: 1, numbered: '"1"' }, `${label} shows the TypeScript block highlighted, numbered and with its second line marked`);
  assert(seen.overflow <= 0, `${label} has no horizontal overflow (${seen.overflow}px)`);
  assert.deepEqual(seen.links, [['#resumen', '', ''], ['#gastos-2', '', ''], ['#plan', '', ''], ['https://example.com/guatape', '_blank', 'noopener noreferrer'], ['#gastos', '', '']], `${label} opens a web link in a new tab and keeps a fragment in the page`);
  assert.deepEqual(seen.toc, [['Resumen', '#resumen', true], ['Gastos', '#gastos-2', true], ['Plan', '#plan', true]], `${label} lists every h2 in the table of contents, linked to its heading`);
  assert.deepEqual(seen.shown, [['Lancha'], ['Lluvia'], enhanced ? ['Ida'] : ['Ida', 'Regreso', 'Pago']], enhanced ? `${label} shows the card, the callout and the first tab` : `${label} shows the card, the callout and every tab as a titled section without a script`);
  if (!enhanced) for (const gap of seen.tabGaps) assert(gap >= 12 && gap <= 16, `${label} puts each tab label on its own line, 12 px above its block, text or inline content (gaps ${seen.tabGaps.join(', ')})`);
  assert.deepEqual(seen.enhancement, enhanced ? enhancement : noEnhancement, `${label} ${enhanced ? 'is enhanced' : 'is the static page'}`);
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

const staticOf = (html: string) => html.replace(`<meta http-equiv="Content-Security-Policy" content="script-src ${enhancementSource}">`, '').replace(`<script>${enhancementScript}</script>`, '');

/** Uses every behavior the enhancement adds, by pointer and by keyboard, and reads the ARIA state a screen reader gets. */
async function exercise(page: Page, selector: string, label: string, shot: string) {
  const frame = await framed(page, selector);
  const table = frame.getByRole('table', { name: 'Gastos por persona' });
  const header = (name: string) => table.getByRole('columnheader', { name });
  const column = (index: number) => table.locator(`tbody tr:not([hidden]) td:nth-child(${index})`).allTextContents();
  await header('Total').getByRole('button').click();
  assert.equal(await header('Total').getAttribute('aria-sort'), 'ascending', `${label}: a click sorts by Total ascending`);
  assert.deepEqual(await column(3), ['9 000', '12 000', '18 500', '30 000', '85 000', '120 000'], `${label}: Total sorts by value`);
  await header('Total').getByRole('button').press('Enter');
  assert.equal(await header('Total').getAttribute('aria-sort'), 'descending', `${label}: Enter on the sorted header reverses it`);
  assert.deepEqual(await column(3), ['120 000', '85 000', '30 000', '18 500', '12 000', '9 000']);
  await header('Día').getByRole('button').press('Space');
  assert.deepEqual([await header('Día').getAttribute('aria-sort'), await header('Total').getAttribute('aria-sort')], ['ascending', null], `${label}: Space sorts by another column and clears the first`);
  assert.deepEqual(await column(1), ['Domingo', 'Jueves', 'Lunes', 'Martes', 'Miércoles', 'Sábado']);
  const filter = frame.getByRole('searchbox', { name: 'Filtrar Gastos por persona' });
  await filter.fill('lancha');
  assert.deepEqual(await column(1), ['Domingo'], `${label}: the filter keeps the rows that hold its text`);
  assert.equal(await frame.getByRole('status').textContent(), '1 de 6 filas', `${label}: the filter says how many rows it shows`);
  await filter.fill('miercoles');
  assert.deepEqual(await column(1), ['Miércoles'], `${label}: the filter ignores accents`);
  await filter.fill('');
  assert.equal((await column(1)).length, 6);

  await frame.locator('figure.code').hover();
  const copy = frame.getByRole('button', { name: 'Copiar' });
  await copy.focus();
  await page.keyboard.press('Enter');
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), 'const total: number = 120000 + 85000;\nconst porPersona = total / 4;', `${label}: the copy button copies the code without its line numbers`);
  assert.equal(await frame.locator('.code-copy').textContent(), 'Copiado');

  const tabs = frame.getByRole('tablist').getByRole('tab');
  assert.deepEqual(await tabs.allTextContents(), ['Ida', 'Regreso', 'Pago']);
  assert.equal(await frame.locator('.tab-label:visible').count(), 0, `${label}: the enhanced tabs hide the static tab labels`);
  assert.equal(await frame.getByRole('tab', { selected: true }).textContent(), 'Ida', `${label}: the first tab starts selected`);
  assert(await frame.getByRole('tabpanel', { name: 'Ida' }).getByText('Bus de las seis.').isVisible());
  assert(!await frame.getByText('Bus de las cuatro.').isVisible(), `${label}: only the selected panel shows`);
  await tabs.first().focus();
  await page.keyboard.press('ArrowRight');
  assert.deepEqual(await frame.evaluate(() => [document.activeElement?.textContent, document.activeElement?.getAttribute('aria-selected')]), ['Regreso', 'true'], `${label}: ArrowRight moves focus and selection to the next tab`);
  assert(await frame.getByRole('tabpanel', { name: 'Regreso' }).getByText('Bus de las cuatro.').isVisible());
  await page.keyboard.press('Home');
  assert.equal(await frame.getByRole('tab', { selected: true }).textContent(), 'Ida', `${label}: Home selects the first tab`);
  await tabs.nth(1).click();
  assert.equal(await frame.getByRole('tab', { selected: true }).textContent(), 'Regreso', `${label}: a click selects a tab`);

  const marks = frame.locator('.chart.bar svg.chart-marks');
  await marks.scrollIntoViewIfNeeded();
  const box = (await marks.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  const tip = frame.locator('.chart.bar .chart-tip');
  await tip.waitFor({ state: 'visible' });
  assert.equal(await tip.textContent(), 'Domingo: 85.000 COP', `${label}: hovering the middle bar shows its value`);
  await (await page.locator(selector).elementHandle())!.screenshot({ path: shot.replace('.png', '-tooltip.png') });
  await page.mouse.move(0, 0);

  const toc = frame.getByRole('navigation', { name: 'Contenido' });
  const current = () => frame.evaluate(() => Array.from(document.querySelectorAll('nav.toc a[aria-current]'), (link) => link.textContent));
  await frame.evaluate(() => document.getElementById('gastos-2')!.scrollIntoView());
  await frame.waitForFunction(() => document.querySelector('nav.toc a[aria-current]')?.textContent === 'Gastos');
  assert.deepEqual(await current(), ['Gastos'], `${label}: the table of contents marks the section in view`);
  await frame.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
  await frame.waitForFunction(() => document.querySelector('nav.toc a[aria-current]')?.textContent === 'Plan');
  assert.deepEqual(await current(), ['Plan'], `${label}: at the end of the page the last section is current`);
  assert.equal(await toc.getByRole('link', { name: 'Plan' }).getAttribute('aria-current'), 'location');
  await (await page.locator(selector).elementHandle())!.screenshot({ path: shot });
  await frame.evaluate(() => scrollTo(0, 0));
}

// Chrome can send the first pointer input after an out-of-process frame loads to the page around it, so a first click into a frame waits until its target is hovered.
async function reachable(page: Page, target: Locator) {
  for (let tries = 0; !await target.evaluate((element) => element.matches(':hover')); tries++) {
    assert(tries < 20, 'the pointer reaches the frame');
    await page.mouse.move(0, 0);
    await target.hover();
  }
}

/** Runs in the frame: whether each bar and line point sits on the mark it names. */
function pointsOnMarks() {
  return Array.from(document.querySelectorAll('.chart.bar, .chart.line'), (chart) => {
    const points = Array.from(chart.querySelectorAll('.chart-point'), (point) => point.getBoundingClientRect());
    if (chart.classList.contains('bar')) {
      return Array.from(chart.querySelectorAll('.chart-track'), (track, index) => {
        const [mark, point] = [track.getBoundingClientRect(), points[index]!];
        return Math.max(Math.abs(mark.left - point.left), Math.abs(mark.top - point.top), Math.abs(mark.width - point.width), Math.abs(mark.height - point.height));
      });
    }
    const line = chart.querySelector<SVGPolylineElement>('.chart-line')!;
    const matrix = line.getScreenCTM()!;
    return Array.from({ length: line.points.numberOfItems }, (_, index) => {
      const [vertex, point] = [line.points.getItem(index).matrixTransform(matrix), points[index]!];
      return Math.max(Math.abs(point.left + point.width / 2 - vertex.x), Math.abs(point.top + point.height / 2 - vertex.y));
    });
  }).flat().every((distance) => distance < 1);
}

/** Runs in the frame: whether the focused point's tooltip still sits over it, inside the frame, and nothing overflows the frame sideways. */
function tipOnFocus() {
  const point = document.activeElement!.getBoundingClientRect();
  const tip = document.querySelector('.chart-tip:not([hidden])')?.getBoundingClientRect();
  const middle = point.left + point.width / 2;
  const width = document.documentElement.clientWidth;
  return tip !== undefined && tip.left >= 0 && tip.right <= width && tip.left <= middle && middle <= tip.right && tip.bottom <= point.top + point.height / 2 && document.documentElement.scrollWidth <= width;
}

/** Runs in the frame: whether the focused point, its 4 px focus ring and the tooltip it shows lie fully inside the view. */
function focusInView() {
  const ring = document.activeElement!.getBoundingClientRect();
  const tip = document.querySelector('.chart-tip:not([hidden])')?.getBoundingClientRect();
  return tip !== undefined && ring.top - 4 >= 0 && ring.bottom + 4 <= innerHeight && tip.top >= 0 && tip.bottom <= innerHeight;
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
        const enhanced = agent === 'chrome';
        context = await browser.newContext({ storageState: state, viewport: { width, height: 900 }, colorScheme: theme, permissions: ['clipboard-read', 'clipboard-write'], ...(userAgent ? { userAgent } : {}) });
        await context.addCookies([{ name: 'panel_theme', value: theme, url: app.dashboard }]);
        const errors: string[] = [];
        const view = await context.newPage();
        const documents = watch(view, errors);

        await view.goto(`${app.dashboard}/artifacts/${created.artifactId}`);
        assert.equal(await view.locator('iframe.preview').getAttribute('sandbox'), enhanced ? enhancedPageSandbox : markdownPreviewSandbox, `the panel frames a page with the Markdown sandbox${enhanced ? ' plus allow-scripts' : ''}`);
        const panel = await framed(view, 'iframe.preview');
        const panelSeen = await panel.evaluate(inspect);
        assert.equal(panelSeen.theme, theme, 'the panel renders the page in its own theme');
        assertReadable(panelSeen, theme, `panel ${agent} ${theme} ${width}`, enhanced);
        assert.equal(panelSeen.scripts, enhanced ? 1 : 0);
        const panelDocument = documents.find(({ url }) => url.includes('/preview'))!;
        assert.equal(panelDocument.headers['content-security-policy'], enhanced ? enhancedPagePolicy : markdownPolicy);
        assert.equal(panelDocument.headers['connection-allowlist'], undefined);
        served[`panel ${agent} ${theme}`] = await panelDocument.body;
        await view.screenshot({ path: join(evidence, `panel-${agent}-${theme}-${width}.png`) });
        await (await view.locator('iframe.preview').elementHandle())!.screenshot({ path: join(evidence, `panel-frame-${agent}-${theme}-${width}.png`) });
        observations[`panel ${agent} ${theme} ${width}`] = panelSeen;
        if (enhanced) await exercise(view, 'iframe.preview', `panel ${theme} ${width}`, join(evidence, `enhanced-panel-${theme}-${width}.png`));

        documents.length = 0;
        await view.goto(publicationUrl);
        assert.equal(await view.locator('main > iframe').getAttribute('sandbox'), enhanced ? enhancedPageSandbox : markdownPreviewSandbox, `the publication frames a page with the Markdown sandbox${enhanced ? ' plus allow-scripts' : ''}`);
        assert.equal(await view.getByRole('link', { name: 'Código' }).count(), 0, 'a page offers no source view');
        const publication = await framed(view, 'main > iframe');
        const publicationSeen = await publication.evaluate(inspect);
        assert.equal(publicationSeen.theme, null, 'outside the panel the page follows the system appearance');
        assertReadable(publicationSeen, theme, `publication ${agent} ${theme} ${width}`, enhanced);
        assert.equal(publicationSeen.scripts, enhanced ? 1 : 0);
        const publicationDocument = documents.find(({ url }) => url.endsWith('/content'))!;
        assert.equal(publicationDocument.headers['content-security-policy'], enhanced ? enhancedPagePolicy : markdownPolicy);
        assert.equal(publicationDocument.headers['connection-allowlist'], undefined);
        served[`publication ${agent}`] = await publicationDocument.body;
        await view.screenshot({ path: join(evidence, `publication-${agent}-${theme}-${width}.png`) });
        observations[`publication ${agent} ${theme} ${width}`] = publicationSeen;
        // A screenshot of this out-of-process frame leaves headless Chromium routing later clicks in it below their target, so the frame is captured after the clicks.
        if (enhanced) await exercise(view, 'main > iframe', `publication ${theme} ${width}`, join(evidence, `enhanced-publication-${theme}-${width}.png`));
        await (await view.locator('main > iframe').elementHandle())!.screenshot({ path: join(evidence, `publication-frame-${agent}-${theme}-${width}.png`) });

        assert.deepEqual(errors, [], `${agent} ${theme} ${width} logs no error`);
        await context.close();
        context = undefined;
      }
    }
  }
  for (const theme of themes) {
    assert.equal(served[`panel inert ${theme}`], staticOf(served[`panel chrome ${theme}`]!), `the panel serves an inert browser the ${theme} page Chrome gets, without the enhancement`);
    assert.notEqual(served[`panel inert ${theme}`], served[`panel chrome ${theme}`]);
  }
  assert.equal(served['publication inert'], staticOf(served['publication chrome']!), 'the publication serves an inert browser the page Chrome gets, without the enhancement');
  checks.push('the panel detail and the publication render the page with its display and body faces loaded, its image shown, its TypeScript code block highlighted on the server with numbered and marked lines, its table of contents, card, callout and tabs, no horizontal overflow, and text and control contrast of at least 4.5, in light and dark, at 375 and 1280 px; an inert browser gets the static page with stacked tabs, each label on its own line above block, text or inline content, no script and the Markdown sandbox, and Chrome gets the same page plus only the platform script, pinned by hash, with allow-scripts');
  checks.push('in Chrome, in the panel and the publication, in light and dark at 375 and 1280 px: a click, Enter and Space sort the table with aria-sort, the filter narrows rows ignoring accents and announces the count, the copy button copies the code by keyboard, ArrowRight, Home and a click switch tabs with tab roles and aria-selected while the static tab labels stay hidden, hovering a bar shows its value, and the table of contents marks the section in view');

  // Following a fragment link makes Playwright re-inject its scripts into the sandboxed frame, which logs errors the page did not cause, so this context listens for none.
  context = await browser.newContext({ storageState: state, viewport: { width: 1280, height: 900 }, userAgent: agents.inert });
  const reader = await context.newPage();
  await reader.goto(`${app.dashboard}/artifacts/${created.artifactId}`);
  const contents = await framed(reader, 'iframe.preview');
  const plan = contents.getByRole('navigation', { name: 'Contenido' }).getByRole('link', { name: 'Plan' });
  await reachable(reader, plan);
  await plan.click();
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
  for (const [theme, scripts] of [['light', true], ['dark', true], ['light', false]] as const) {
    context = await browser.newContext({ viewport: { width: 1280, height: 900 }, colorScheme: theme, offline: true, javaScriptEnabled: scripts });
    const requests: string[] = [];
    context.on('request', (request) => { if (!request.url().startsWith('file:') && !request.url().startsWith('data:')) requests.push(request.url()); });
    const offline = await context.newPage();
    await offline.goto(pathToFileURL(join(offlineDirectory, 'index.html')).href);
    await offline.evaluate(keepNames);
    await offline.evaluate(() => document.fonts.ready.then(() => undefined));
    const label = `offline export ${theme}${scripts ? '' : ' without scripts'}`;
    assertReadable(await offline.evaluate(inspect), theme, label, scripts);
    if (scripts) {
      await offline.getByRole('tab', { name: 'Regreso' }).click();
      assert(await offline.getByText('Bus de las cuatro.').isVisible() && !await offline.getByText('Bus de las seis.').isVisible(), `${label} switches tabs`);
      await offline.getByRole('tab', { name: 'Ida' }).click();
    }
    assert.deepEqual(requests, [], 'the exported page loads nothing from the network');
    await offline.screenshot({ path: join(evidence, `export-${theme}${scripts ? '' : '-no-scripts'}-1280.png`), fullPage: true });
    await context.close();
    context = undefined;
  }
  checks.push(`the exported ZIP's index.html equals the document the publication serves Chrome byte for byte, opens offline from file:// with no request, renders readable and enhanced in light and dark, and with scripts off renders the complete static page with stacked tabs (designVersion ${manifest.rendered.designVersion})`);

  const behaviors: Snapshot = {
    metadata: { title: 'Fechas y gráficos', description: 'Orden por fecha, copia de un diff, gráficos por teclado e índice fijo' },
    content: { kind: 'page', text: `<h1>Fechas y gráficos</h1>
<table><caption>Cortes</caption><thead><tr><th>Censo</th><th>Corte</th><th>Trimestre</th><th>ISO</th><th>Monto</th><th>Mixta</th><th>Ceros</th><th>Etiquetas</th></tr></thead><tbody>
<tr><td>15/03/2018</td><td>5 mar 2026</td><td>Q3 2024</td><td>2024-11-02</td><td>$ 1.234,50</td><td>abc</td><td>0,750</td><td>Fase 2</td></tr>
<tr><td>01/12/2017</td><td>12 ene 2026</td><td>Q1 2025</td><td>2023-01-15</td><td>$ 980,00</td><td>12</td><td>1,5</td><td>Sprint 10</td></tr>
<tr><td>30/01/2019</td><td>3 abr 2026</td><td>Q1 2024</td><td>2025-06-30</td><td>$ 12.000,00</td><td>b2</td><td>N/D</td><td>Alfa 1</td></tr>
<tr><td>09/09/2018</td><td>15 dic 2025</td><td>Q2 2024</td><td>2024-02-29</td><td>−$ 50,00</td><td>a10</td><td>0,125</td><td>Fase 11</td></tr>
<tr><td>02/11/2018</td><td>28 Feb 2026</td><td>Q4 2023</td><td>2022-12-31</td><td>$ 7,25</td><td>a9</td><td>10</td><td>Sprint 9</td></tr>
<tr><td>28/02/2018</td><td>20 Aug 2025</td><td>Q2 2025</td><td>2024-01-01</td><td>$ 300,00</td><td>Zeta</td><td>2</td><td>Beta 3</td></tr>
</tbody></table>
<code lang="ts" filename="cambio.ts" diff>-const a = 1;
+const a = 2;
 const b = a * 2;</code>
<chart type="bar" label="Barras" unit="COP"><data value="120000">Sábado</data><data value="85000">Domingo</data><data value="18500">Lunes</data></chart>
<chart type="line" label="Línea"><data value="3">Ene</data><data value="7">Feb</data><data value="5">Mar</data><data value="9">Abr</data></chart>
<chart type="donut" label="Dona" unit="%"><data value="50">Uno</data><data value="30">Dos</data><data value="20">Tres</data></chart>
<sidebar><div>${Array.from({ length: 8 }, (_, index) => `<section><h2>Sección ${index + 1}</h2>${'<p>Texto que ocupa espacio para que el índice quede lejos al bajar.</p>'.repeat(8)}</section>`).join('')}</div><aside><toc></toc></aside></sidebar>` },
    files: [],
  };
  const extra: { artifactId: string; headRevisionId: string } = await mcp('artifacts_create', { requestId: randomUUID(), snapshot: behaviors, project: 'Viajes' });
  await mcp('artifacts_publish', { requestId: randomUUID(), artifactId: extra.artifactId, revisionId: extra.headRevisionId, expectedPublicationVersion: 0 });
  context = await browser.newContext({ storageState: state, viewport: { width: 1280, height: 800 }, permissions: ['clipboard-read', 'clipboard-write'] });
  const view = await context.newPage();
  const errors: string[] = [];
  watch(view, errors);
  await view.goto((await mcp('artifacts_read', { artifactId: extra.artifactId, response: 'compact' })).publication.url);
  const frame = await (await view.locator('main > iframe').elementHandle())!.contentFrame();
  assert(frame);
  await frame.getByRole('heading', { name: 'Fechas y gráficos', level: 1 }).waitFor();
  await frame.evaluate(keepNames);
  const cuts = frame.getByRole('table', { name: 'Cortes' });
  await reachable(view, cuts.getByRole('columnheader', { name: 'Censo' }).getByRole('button'));
  const sortedBy = async (name: string, index: number) => {
    await cuts.getByRole('columnheader', { name }).getByRole('button').click();
    return cuts.locator(`tbody td:nth-child(${index})`).allTextContents();
  };
  assert.deepEqual(await sortedBy('Censo', 1), ['01/12/2017', '28/02/2018', '15/03/2018', '09/09/2018', '02/11/2018', '30/01/2019'], 'dd/mm/yyyy dates sort by time');
  assert.deepEqual(await sortedBy('Corte', 2), ['20 Aug 2025', '15 dic 2025', '12 ene 2026', '28 Feb 2026', '5 mar 2026', '3 abr 2026'], 'dates with Spanish and English month abbreviations sort by time');
  assert.deepEqual(await sortedBy('Trimestre', 3), ['Q4 2023', 'Q1 2024', 'Q2 2024', 'Q3 2024', 'Q1 2025', 'Q2 2025'], 'quarters sort by time');
  assert.deepEqual(await sortedBy('ISO', 4), ['2022-12-31', '2023-01-15', '2024-01-01', '2024-02-29', '2024-11-02', '2025-06-30'], 'ISO dates sort by time');
  assert.deepEqual(await sortedBy('Monto', 5), ['−$ 50,00', '$ 7,25', '$ 300,00', '$ 980,00', '$ 1.234,50', '$ 12.000,00'], 'amounts with currency and Spanish separators sort by value');
  assert.deepEqual(await sortedBy('Mixta', 6), ['12', 'a9', 'a10', 'abc', 'b2', 'Zeta'], 'a mixed column sorts as text with its numbers read as numbers');
  assert.deepEqual(await sortedBy('Ceros', 7), ['0,125', '0,750', '1,5', '2', '10', 'N/D'], 'Spanish decimals with a leading zero sort as decimals, and N/D is blank');
  assert.deepEqual(await sortedBy('Ceros', 7), ['10', '2', '1,5', '0,750', '0,125', 'N/D'], 'N/D stays last in descending order');
  assert.deepEqual(await sortedBy('Etiquetas', 8), ['Alfa 1', 'Beta 3', 'Fase 2', 'Fase 11', 'Sprint 9', 'Sprint 10'], 'labels that hold a number sort by their words, then their numbers');
  checks.push('in Chrome, sorting a table orders dd/mm/yyyy dates, Spanish and English month abbreviations, quarters and ISO dates by time, amounts with currency and Spanish decimals by value with N/D last both ways, labels that hold a number in natural order, and a mixed column as text with numbers read as numbers');

  const diff = frame.locator('figure.code.diff');
  await diff.hover();
  await diff.getByRole('button', { name: 'Copiar' }).click();
  assert.equal(await view.evaluate(() => navigator.clipboard.readText()), 'const a = 2;\nconst b = a * 2;', 'the copy button of a diff copies the resulting code, without removed lines or markers');
  checks.push('the copy button of a diff block copies the code it results in, read back from the clipboard');

  assert(await frame.evaluate(pointsOnMarks), 'each chart point sits on its bar or line vertex before anything is focused');
  const scrolled = () => frame.evaluate(() => scrollY);
  const points: string[] = [];
  await frame.locator('figure.code.diff').getByRole('button', { name: 'Copiar' }).focus();
  for (const chart of ['Barras', 'Línea', 'Dona']) {
    await view.keyboard.press('Tab');
    const group = frame.getByRole('group', { name: chart });
    const first = group.getByRole('img').first();
    assert(await first.evaluate((point) => point === document.activeElement), `Tab reaches the first point of ${chart}`);
    assert(await frame.evaluate(focusInView), `Tab brings the first point of ${chart}, its focus ring and its tooltip fully into view`);
    const still = await scrolled();
    await view.keyboard.press('ArrowRight');
    const focused: string | null = await frame.evaluate(() => document.activeElement!.getAttribute('aria-label'));
    const tip = frame.locator('.chart-tip:not([hidden])');
    assert.equal(await tip.textContent(), focused, `${chart}: the focused point shows the tooltip it names`);
    points.push(focused!);
    await (await view.locator('main > iframe').elementHandle())!.screenshot({ path: join(evidence, `chart-focus-${chart}.png`) });
    await view.keyboard.press('End');
    assert(await frame.evaluate(focusInView) && await scrolled() === still, `${chart}: arrow keys move between points in view without scrolling the page`);
  }
  assert.deepEqual(points, ['Domingo: 85.000 COP', 'Feb: 7', 'Dos: 30 %'], 'ArrowRight moves to the second point of each chart, named by its label and value');
  await view.keyboard.press('Tab');
  assert.equal(await frame.locator('.chart-tip:not([hidden])').count(), 0, 'leaving a chart hides its tooltip');
  await view.keyboard.press('Shift+Tab');
  assert.equal(await frame.evaluate(() => document.activeElement!.getAttribute('aria-label')), 'Tres: 20 %', 'Shift+Tab returns to the last point focused in the donut');
  const returned = await scrolled();
  await view.keyboard.press('ArrowLeft');
  assert(await frame.evaluate(focusInView) && await scrolled() === returned, 'moving back from the returned point keeps the page still');
  await frame.getByRole('group', { name: 'Línea' }).getByRole('img').last().focus();
  assert(await frame.evaluate(tipOnFocus), 'the last point of the line chart shows its tooltip over it at 1280 px');
  await view.setViewportSize({ width: 375, height: 800 });
  await frame.waitForFunction(pointsOnMarks, undefined, { timeout: 5000 });
  assert(await frame.evaluate(tipOnFocus), 'when the frame narrows to 375 px, the focused point keeps its tooltip over it, inside the frame and without a horizontal scroll');
  await view.setViewportSize({ width: 900, height: 800 });
  await frame.waitForFunction(pointsOnMarks, undefined, { timeout: 5000 });
  assert(await frame.evaluate(tipOnFocus), 'and when it widens again');
  await view.setViewportSize({ width: 1280, height: 800 });
  await frame.waitForFunction(pointsOnMarks, undefined, { timeout: 5000 });
  checks.push('Tab reaches each bar, line and donut chart once with the point, its focus ring and its tooltip fully in view, arrow keys move between its points without scrolling the page, also after Shift+Tab returns to a chart, each point is named by its label and value, focus shows the same tooltip as hovering, and the points stay on their bars and line vertices from load and after the frame resizes, with the tooltip of a focused point following it inside the frame');

  const toc = frame.getByRole('navigation', { name: 'Contenido' });
  await frame.evaluate(() => (document.activeElement as HTMLElement).blur());
  await frame.evaluate(() => document.querySelectorAll('h2')[5]!.scrollIntoView());
  await frame.waitForFunction(() => document.querySelector('nav.toc a[aria-current]')?.textContent === 'Sección 6');
  const active = await toc.getByRole('link', { name: 'Sección 6' }).boundingBox();
  const viewport = await frame.evaluate(() => innerHeight);
  assert(active && active.y >= 0 && active.y + active.height <= viewport, 'a toc in a sidebar stays in view with its current section while the page scrolls');
  await (await view.locator('main > iframe').elementHandle())!.screenshot({ path: join(evidence, 'toc-sidebar-scrolled.png') });
  checks.push('a toc in a sidebar sticks in view, so the current section stays visible after scrolling');
  assert.deepEqual(errors, [], 'the behaviors page logs no error');
  await context.close();
  context = undefined;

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
