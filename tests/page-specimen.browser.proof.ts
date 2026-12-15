import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { chromium, webkit, type BrowserContext, type Page } from 'playwright';
import { specimenResponse } from '../apps/dashboard/src/specimen.ts';
import { markdownPolicy } from '../apps/publication/src/document.ts';
import { markdownDocument } from '../packages/artifacts/src/panel/markdown.ts';
import { renderPage } from '../packages/artifacts/src/page/index.ts';
import { specimen, specimens } from '../packages/artifacts/src/page/specimen.ts';
import { themeNames } from '../packages/contracts/src/index.ts';
import { restCliFixture } from './rest-cli-fixture.ts';

const evidence = resolve(process.env.PAGE_SPECIMEN_EVIDENCE ?? '.test-artifacts/page-specimen');
await rm(evidence, { recursive: true, force: true });
await mkdir(evidence, { recursive: true, mode: 0o700 });
const checks: string[] = [];

const server = createServer(async (request, response) => {
  const served = specimenResponse(new URL(request.url!, 'http://specimen').pathname.replace(/^\/specimen\/?/, ''));
  response.writeHead(served.status, Object.fromEntries(served.headers));
  response.end(await served.text());
});
await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
const address = server.address();
assert(address && typeof address === 'object');
const origin = `http://127.0.0.1:${address.port}`;
const browser = await chromium.launch({ channel: 'chrome' });
const charts = [...specimen.content.text.matchAll(/<chart [^>]*label="([^"]+)"/g)].map((match) => match[1]!);
const themes = ['light', 'dark'] as const;
const widths = [375, 1280] as const;

/** Runs in the page: what a reader sees, the lowest contrast of each kind of visible text against the surface under it, and the contrast of the ring of each pill on a subtle surface against that surface. */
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
  for (const element of document.querySelectorAll('main *')) {
    if (element.closest('svg, .sr-only') || !element.getClientRects().length) continue;
    if (![...element.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.textContent!.trim())) continue;
    const [a, b] = [luminance(rgba(getComputedStyle(element).color)), luminance(surface(element))].sort((x, y) => y - x);
    const key = `${element.tagName.toLowerCase()}${element.className ? `.${String(element.className).replace(/ /g, '.')}` : ''}`;
    contrast[key] = Math.min(contrast[key] ?? Infinity, Math.round(((a! + 0.05) / (b! + 0.05)) * 100) / 100);
  }
  const rings = [...document.querySelectorAll('main :is(.subtle,.callout:not(.outline,.solid)) .pill')].map((pill) => {
    const ring = getComputedStyle(pill).boxShadow.match(/^rgba?\([^)]*\)/)?.[0];
    if (!ring) return 1;
    const [a, b] = [luminance(rgba(ring)), luminance(surface(pill.parentElement))].sort((x, y) => y - x);
    return Math.round(((a! + 0.05) / (b! + 0.05)) * 100) / 100;
  });
  const style = (selector: string) => getComputedStyle(document.querySelector(selector)!);
  const look = [style('body').backgroundColor, style('h1').fontFamily, style('.panel').borderRadius, style('.panel').borderTopWidth, style('a').color].join(' | ');
  return { scripts: document.scripts.length, overflow: document.documentElement.scrollWidth - innerWidth, contrast, rings, look };
}
/** Runs in the page: the figure cells a reader cannot see whole, or must scroll to in a table that shows no cue that it scrolls, the trees wider than their box that show no such cue, and how far each legend swatch sits from the middle of its label's capitals. */
function readable() {
  const hidden: string[] = [];
  const figures = [...document.querySelectorAll<HTMLElement>('main td.num')];
  for (const cell of figures) {
    const frame = cell.closest('.table')!;
    const cued = getComputedStyle(frame).backgroundAttachment.split(', ').includes('local');
    if (cell.getBoundingClientRect().right > frame.getBoundingClientRect().right && !cued) hidden.push(`${cell.textContent} has no scroll cue`);
    cell.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    const box = cell.getBoundingClientRect();
    const view = frame.getBoundingClientRect();
    if (cell.scrollWidth > cell.clientWidth || box.left < view.left - 0.5 || box.right > view.right + 0.5 || box.right > innerWidth) hidden.push(cell.textContent!);
    frame.scrollLeft = 0;
  }
  const trees = [...document.querySelectorAll<HTMLElement>('main .tree')].filter((tree) => tree.scrollWidth > tree.clientWidth);
  for (const tree of trees) if (!getComputedStyle(tree).backgroundAttachment.split(', ').includes('local')) hidden.push(`a tree ${tree.scrollWidth - tree.clientWidth}px wider than its box has no scroll cue`);
  scrollTo(0, 0);
  const context = new OffscreenCanvas(1, 1).getContext('2d')!;
  const swatches = [...document.querySelectorAll('.chart-legend li, .chart-key li')].map((row) => {
    const swatch = row.querySelector('.chart-swatch')!.getBoundingClientRect();
    const label = row.children[1] as HTMLElement;
    const probe = document.createElement('span');
    probe.style.display = 'inline-block';
    label.prepend(probe);
    const baseline = probe.getBoundingClientRect().bottom;
    probe.remove();
    context.font = getComputedStyle(label).font;
    return Math.abs((swatch.top + swatch.bottom) / 2 - (baseline - context.measureText('H').actualBoundingBoxAscent / 2));
  });
  return { figures: figures.length, wideTrees: trees.length, hidden, swatchOffset: Math.max(...swatches) };
}
/** Runs in the page: where the pointer rests to show the tip of the chart named `label`: the first point of a scatter, the top of a donut's ring, and the middle of any other chart. */
function chartTarget(label: string) {
  const marks = [...document.querySelectorAll<SVGSVGElement>('svg.chart-marks')].find((svg) => svg.getAttribute('aria-label') === label)!;
  marks.scrollIntoView({ block: 'center' });
  const box = marks.getBoundingClientRect();
  const chart = marks.closest('.chart')!;
  if (chart.classList.contains('scatter')) {
    const [, x, y] = /M([-\d.]+) ([-\d.]+)/.exec(marks.querySelector('path.chart-dots')!.getAttribute('d')!)!;
    return { x: box.left + (Number(x) / marks.viewBox.baseVal.width) * box.width, y: box.top + (Number(y) / marks.viewBox.baseVal.height) * box.height };
  }
  if (chart.classList.contains('donut')) return { x: box.left + box.width / 2, y: box.top + box.height * 0.12 };
  return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
}
/** The tip each specimen chart shows where `chartTarget` rests the pointer, naming each value by its series when the chart has several. */
const chartTips: Record<string, string> = {
  'Gasto por día': 'Lunes: 42.000 COP',
  'Variación frente a octubre': 'Hospedaje: 3,2 %',
  'Visitas por mes': 'Jul: 2.100',
  'Reparto del presupuesto': 'Transporte: 120.000 COP · 39,4\u00a0%',
  'Visitas por canal': 'Abr: Web 1.040 · Móvil 760 · Correo 300',
  'Horas por equipo': 'S3: Diseño 36 h · Plataforma 60 h · Soporte 26 h · Total 122 h',
  'Gasto por día y concepto': 'Domingo: Transporte 25.000 COP · Comida 38.000 COP · Entradas 22.000 COP · Total 85.000 COP',
  'Precio por noche frente a distancia al embalse': 'Hotel del Lago: Serie Hoteles · x 0,4 · y 210.000 COP',
};
/** Runs in the page: the font family of the theme's monospace face as the browser computes it. */
function monoFamily() {
  const probe = document.createElement('span');
  probe.style.fontFamily = 'var(--f-mono)';
  document.body.append(probe);
  const family = getComputedStyle(probe).fontFamily;
  probe.remove();
  return family;
}
/** Runs in the page: what each code block shows, its header, its first gutter marks, its font, and whether its code scrolls inside the block rather than the page. */
function codeBlocks() {
  return [...document.querySelectorAll<HTMLElement>('figure.code')].map((block) => {
    const pre = block.querySelector('pre')!;
    const gutter = [...block.querySelectorAll('.th-line')].slice(0, 3).map((line) => getComputedStyle(line, '::before').content);
    return {
      language: pre.dataset.language,
      filename: block.querySelector('figcaption')?.textContent ?? null,
      tokens: block.querySelectorAll('.th-token').length,
      marked: block.querySelectorAll('.th-line--highlighted').length,
      gutter,
      font: getComputedStyle(block.querySelector('code')!).fontFamily,
      contained: block.getBoundingClientRect().right <= innerWidth,
    };
  });
}
/** Runs in the page: what the new components show without a script. */
function components() {
  const visible = (element: Element | null) => Boolean(element?.getClientRects().length);
  return {
    toc: [...document.querySelectorAll('nav.toc a')].map((link) => [link.textContent, link.getAttribute('href')]),
    headings: [...document.querySelectorAll('main h2')].map((heading) => [heading.textContent, `#${heading.id}`]),
    tabs: [...document.querySelectorAll('.tabs > .tab')].filter((tab) => visible(tab)).map((tab) => tab.querySelector(':scope > h3')?.textContent),
    covers: [...document.querySelectorAll<HTMLImageElement>('.card-image')].map((image) => image.complete && image.naturalWidth > 0),
    shown: Object.fromEntries(['.card', '.step', '.event', '.callout', '.meter', '.tree li', '.side'].map((selector) => [selector, [...document.querySelectorAll(selector)].filter(visible).length])),
    bars: [...document.querySelectorAll('.meter-fill')].map((bar) => Math.round(bar.getBoundingClientRect().width / bar.closest('.meter')!.getBoundingClientRect().width * 100)),
  };
}
const shownCounts = { '.card': 6, '.step': 3, '.event': 3, '.callout': 5, '.meter': 5, '.tree li': 9, '.side': 2 };
const componentSections = ['Tarjetas', 'Pasos y línea de tiempo', 'Avisos', 'Pestañas', 'Progreso', 'Árbol y comparación'];

/** Checks what the new components show and that the table of contents reaches its sections, on a page served without scripts. The link is followed in a page of its own, because after a fragment navigation Playwright's own scripts trip the sandbox and log errors the page did not cause. */
async function checkComponents(page: Page, label: string) {
  const seen = await page.evaluate(components);
  assert.deepEqual(seen.toc, seen.headings, `${label} lists every h2 in the table of contents, linked to its id`);
  assert.deepEqual(seen.tabs, ['pnpm', 'npm', 'Notas'], `${label} shows every tab as a section titled by its label`);
  assert.deepEqual(seen.covers, [true], `${label} shows the card cover from its attachment`);
  assert.deepEqual(seen.shown, shownCounts, `${label} shows every card, step, event, callout, meter, tree entry and side`);
  assert.deepEqual(seen.bars, [72, 38, 95, 18, 40], `${label} draws each meter to its share`);
  assert.equal(await page.locator('.note').count(), 4, `${label} shows every note`);
  const reader = await page.context().newPage();
  await reader.goto(page.url());
  await reader.getByRole('navigation', { name: 'Contenido' }).getByRole('link', { name: 'Pestañas' }).click();
  await reader.waitForURL((url) => url.hash === '#pestanas');
  const top = await reader.getByRole('heading', { level: 2, name: 'Pestañas' }).evaluate((heading) => heading.getBoundingClientRect().top);
  assert(top >= 0 && top <= 24, `${label} scrolls the Pestañas section to the top from the table of contents (${top}px)`);
  await reader.close();
}

/** Runs in the page: how a bar and a stacked chart share their width with a long label: the page's horizontal overflow, and per chart its width, the width of its bars, and whether a total is cut. */
function barWidths() {
  return {
    overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    charts: [...document.querySelectorAll('.chart.bar')].map((chart) => ({
      width: chart.getBoundingClientRect().width,
      bars: chart.querySelector('svg.chart-marks')!.getBoundingClientRect().width,
      cut: [...chart.querySelectorAll('.chart-values li')].some((total) => total.scrollWidth > total.clientWidth),
    })),
  };
}

/** Runs in the page: the controls a keyboard reaches inside a box only screen readers read, which a sighted keyboard user would land on unseen. */
function hiddenControls() {
  return [...document.querySelectorAll('.sr-only')].flatMap((box) => [...box.querySelectorAll('a[href],button,input,select,textarea,summary,[tabindex]')]).map((control) => control.outerHTML.slice(0, 80));
}

const longLabel = 'Bogotá con escala larga en Panamá';
const longLabels = { metadata: { title: 'Rutas', description: '' }, content: { kind: 'page' as const, text: `<h1>Rutas</h1><chart type="bar" label="Costo por ruta" unit="USD"><data value="1150000">${longLabel}</data><data value="420000">Medellín</data></chart><chart type="stacked" label="Costo por ruta y concepto" unit="USD"><series name="Vuelo"><data value="900000">${longLabel}</data><data value="300000">Medellín</data></series><series name="Hotel"><data value="250000">${longLabel}</data><data value="120000">Medellín</data></series></chart>` }, files: [] };

// tsx keeps function names with a __name helper that evaluate does not carry into the page.
const keepNames = 'globalThis.__name = (target) => target';

const looks = new Map<string, string>();
let context: BrowserContext | undefined;
try {
  // A long label yields to the bars at a phone's width: 321 px is the panel's preview frame on a 375 px screen, and 375 px the publication.
  for (const width of [321, 375]) {
    for (const enhanced of [false, true]) {
      const label = `long labels ${enhanced ? 'enhanced' : 'static'} ${width}`;
      context = await browser.newContext({ viewport: { width, height: 900 } });
      const page = await context.newPage();
      await page.setContent(renderPage(longLabels, { theme: 'light', enhanced }));
      await page.evaluate(keepNames);
      const seen = await page.evaluate(barWidths);
      assert(seen.overflow <= 0, `${label} has no horizontal overflow (${seen.overflow}px)`);
      assert.equal(seen.charts.length, 2, `${label} draws the bar and the stacked chart`);
      for (const chart of seen.charts) {
        assert(chart.bars >= chart.width / 4, `${label} keeps a quarter of the chart for its bars (${chart.bars} of ${chart.width}px)`);
        assert.equal(chart.cut, false, `${label} shows every total whole`);
      }
      if (enhanced) {
        for (const name of ['Costo por ruta', 'Costo por ruta y concepto']) {
          const frame = page.locator('.chart', { has: page.getByRole('img', { name, exact: true }) });
          const track = (await frame.locator('.chart-track').first().boundingBox())!;
          await page.mouse.move(track.x + track.width / 2, track.y + track.height / 2);
          const tip = frame.locator('.chart-tip');
          await tip.waitFor({ state: 'visible' });
          assert((await tip.textContent())!.startsWith(`${longLabel}: `), `${label} shows the tip of the long label's bar in ${name}`);
          await page.mouse.move(0, 0);
        }
      }
      await page.screenshot({ path: join(evidence, `long-labels-${enhanced ? 'enhanced' : 'static'}-${width}.png`) });
      await context.close();
      context = undefined;
    }
  }
  checks.push('a bar and a stacked chart with a long label keep a quarter of their width for the bars, show every total whole, overflow nothing and show the tip on hover, at 321 px (the panel preview frame) and 375 px, with and without the enhancement');

  for (const { name } of specimens) {
    for (const theme of themes) {
      for (const width of widths) {
        const label = `${name} ${theme} ${width}`;
        context = await browser.newContext({ viewport: { width, height: 900 }, colorScheme: theme });
        const page = await context.newPage();
        const errors: string[] = [];
        page.on('pageerror', (error) => errors.push(error.message));
        page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
        const response = await page.goto(`${origin}/specimen/${encodeURIComponent(name)}/${theme}`);
        assert.equal(response?.headers()['content-security-policy'], markdownPolicy, `${label} is served with the page policy`);
        await page.evaluate(keepNames);
        await page.evaluate(() => document.fonts.ready.then(() => undefined));
        const seen = await page.evaluate(inspect);
        assert.equal(seen.scripts, 0, `${label} runs no script`);
        if (width === 1280) looks.set(`${name} ${theme}`, seen.look);
        assert(seen.overflow <= 0, `${label} has no horizontal overflow (${seen.overflow}px)`);
        for (const [kind, ratio] of Object.entries(seen.contrast)) assert(ratio >= 4.5, `${label} ${kind} contrast ${ratio} is below 4.5`);
        assert(seen.rings.length > 0 && seen.rings.every((ratio) => ratio >= 3), `${label} rings each pill on a subtle surface at 3:1 or more (${seen.rings.join(', ')})`);
        const read = await page.evaluate(readable);
        assert.equal(read.figures, 3, `${label} has the three totals of the table`);
        assert.deepEqual(read.hidden, [], `${label} shows every figure of the table whole, scrolling the table if needed, and cues every tree that scrolls`);
        if (name === specimens[0]!.name && width === 375) assert(read.wideTrees > 0, `${label} has a tree wider than the screen, so the scroll cue is checked`);
        assert(read.swatchOffset <= 1, `${label} centers each legend swatch on its label (${read.swatchOffset}px off)`);
        for (const chart of charts) {
          assert.equal(await page.getByRole('img', { name: chart, exact: true }).count(), 1, `${label} names the chart ${chart}`);
          assert.equal(await page.getByRole('table', { name: chart, exact: true }).count(), 1, `${label} lists the values of ${chart}`);
        }
        assert.equal(await page.getByRole('img', { name: 'Una página va de la fuente a la validación y al render' }).count(), 1, `${label} names the diagram`);
        await checkComponents(page, label);
        const detail = page.getByText('Esperar la revisión del equipo.');
        assert.equal(await detail.isVisible(), false, `${label} starts with the row closed`);
        await page.getByText('Paralelizar la búsqueda y el listado').click();
        assert.equal(await detail.isVisible(), true, `${label} opens a row without a script`);
        await page.getByText('Paralelizar la búsqueda y el listado').click();
        const code = await page.evaluate(codeBlocks);
        assert.deepEqual(code.map(({ language, filename }) => [language, filename]), [['ts', 'src/gastos.ts'], ['python', 'presupuesto.py'], ['shell', null], ['plaintext', null], ['shell', null], ['shell', null]], `${label} shows each code block in its language under its file name`);
        assert(code[0]!.tokens > 10 && code[1]!.tokens > 5 && code[2]!.tokens > 0, `${label} highlights the TypeScript, Python and shell blocks`);
        assert.equal(code[3]!.tokens, 0, `${label} shows an unknown language as plain text`);
        assert.equal(code[0]!.marked, 2, `${label} marks lines 4 and 5`);
        assert.deepEqual(code[0]!.gutter, ['"1"', '"2"', '"3"'], `${label} numbers the lines`);
        assert.deepEqual(code[1]!.gutter, ['"1  "', '"2 −"', '"3 +"'], `${label} draws the diff marker beside each numbered line`);
        assert(code.every(({ contained }) => contained), `${label} keeps every code block inside the page, scrolling its code`);
        const mono = await page.evaluate(monoFamily);
        assert.deepEqual(code.map(({ font }) => font), code.map(() => mono), `${label} sets every code block in the theme's monospace face`);
        await page.mouse.move(0, 0);
        await page.locator('section', { has: page.getByRole('heading', { name: 'Código' }) }).screenshot({ path: join(evidence, `${name}-${theme}-${width}-code.png`) });
        if (name === specimens[0]!.name) for (const section of componentSections) await page.locator('section', { has: page.getByRole('heading', { level: 2, name: section }) }).screenshot({ path: join(evidence, `${name}-${theme}-${width}-${section.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/ /g, '-')}.png`) });
        await page.screenshot({ path: join(evidence, `${name}-${theme}-${width}.png`), fullPage: true });
        assert.deepEqual(errors, [], `${label} logs no error`);
        await context.close();
        context = undefined;
      }
    }
  }
  // An alternative theme starts from the axes of a specimen direction, so themes are told apart from each other and directions from each other.
  const themed = new Set<string>(themeNames);
  for (const group of ['theme', 'direction'] as const) {
    const grouped = [...looks].filter(([key]) => themed.has(key.split(' ')[0]!) === (group === 'theme'));
    assert.equal(new Set(grouped.map(([, look]) => look)).size, grouped.length, `each ${group} has its own page color, heading font, box shape and link color: ${JSON.stringify(Object.fromEntries(grouped), null, 2)}`);
  }
  checks.push(`the specimen renders every component in the ${themeNames.length} themes (${themeNames.join(', ')}) and ${specimens.length - themeNames.length} legacy directions, light and dark, at 375 and 1280 px, with no horizontal overflow, no script, text contrast of at least 4.5, a ring of at least 3:1 around each pill on a subtle surface, every table figure whole or reachable by scrolling its table, a scroll cue on every tree wider than its box, legend swatches centered on their labels, a page color, heading font, box shape and link color of its own for each theme among the themes and each direction among the directions, ${charts.length} charts named for screen readers with their values as tables, an expandable row that opens without a script, and code blocks highlighted in their language in the theme's monospace face, with their file name, line numbers, marked lines and diff markers, an unknown language as plain text`);

  // The specimen route serves the static page, so the tips are checked on the document the Chrome path serves, with the platform's enhancement script.
  assert.deepEqual(Object.keys(chartTips), charts, 'a tip is expected for every specimen chart');
  for (const theme of themes) {
    for (const width of widths) {
      const label = `enhanced ${specimens[0]!.name} ${theme} ${width}`;
      context = await browser.newContext({ viewport: { width, height: 900 }, colorScheme: theme });
      const page = await context.newPage();
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      await page.setContent(renderPage(specimens[0]!.snapshot, { theme, enhanced: true }));
      await page.evaluate(keepNames);
      assert.deepEqual(await page.evaluate(hiddenControls), [], `${label} puts no keyboard control inside a box only screen readers read`);
      for (const chart of charts) {
        const target = await page.evaluate(chartTarget, chart);
        await page.mouse.move(target.x, target.y);
        const frame = page.locator('.chart', { has: page.getByRole('img', { name: chart, exact: true }) });
        const tip = frame.locator('.chart-tip');
        await tip.waitFor({ state: 'visible' });
        assert.equal(await tip.textContent(), chartTips[chart], `${label} shows the tip of ${chart}`);
        await frame.locator('xpath=..').screenshot({ path: join(evidence, `tip-${theme}-${width}-${chart.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/ /g, '-')}.png`) });
        await page.mouse.move(0, 0);
        // Keyboard focus reaches the chart's first point and shows the same tip a reader hears.
        const first = frame.locator('.chart-point').first();
        await first.focus();
        await tip.waitFor({ state: 'visible' });
        assert.equal(await tip.textContent(), await first.getAttribute('aria-label'), `${label} shows the tip of the focused first point of ${chart}`);
        if (width === 1280 && theme === 'light') await frame.locator('xpath=..').screenshot({ path: join(evidence, `focus-${chart.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/ /g, '-')}.png`) });
        await first.blur();
      }
      assert.deepEqual(errors, [], `${label} logs no error`);
      await context.close();
      context = undefined;
    }
  }
  checks.push(`in Chrome the enhancement shows a tip on each of the ${charts.length} specimen charts, bar, line, donut, multi-series line, area, stacked bars and scatter, naming each value by its series when the chart has several, and the same tip on its first point under keyboard focus, light and dark, at 375 and 1280 px, with no keyboard control inside an .sr-only box`);

  for (const theme of themes) {
    context = await browser.newContext({ viewport: { width: 1280, height: 900 }, colorScheme: theme });
    const page = await context.newPage();
    await page.setContent(markdownDocument({ text: '# Código\n\nCorre `pnpm test` antes.\n\n~~~ts\nconst total: number = 1;\n~~~\n' }, [], theme));
    await page.evaluate(keepNames);
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    const mono = await page.evaluate(monoFamily);
    const fonts = await page.evaluate(() => ['.code code', 'p code'].map((selector) => getComputedStyle(document.querySelector(selector)!).fontFamily));
    assert.deepEqual(fonts, [mono, mono], `Markdown ${theme} sets fenced and inline code in the theme's monospace face`);
    await page.locator('main').screenshot({ path: join(evidence, `markdown-code-${theme}.png`) });
    await context.close();
    context = undefined;
  }
  checks.push('Markdown sets fenced and inline code in the theme\'s monospace face, in light and dark');

  const safari = await webkit.launch();
  try {
    for (const theme of themes) {
      for (const width of widths) {
        const label = `WebKit ${specimens[0]!.name} ${theme} ${width}`;
        const reader = await safari.newContext({ viewport: { width, height: 900 }, colorScheme: theme });
        const page = await reader.newPage();
        await page.goto(`${origin}/specimen/${specimens[0]!.name}/${theme}`);
        await page.evaluate(keepNames);
        await page.evaluate(() => document.fonts.ready.then(() => undefined));
        const seen = await page.evaluate(inspect);
        assert.equal(seen.scripts, 0, `${label} runs no script`);
        assert(seen.overflow <= 0, `${label} has no horizontal overflow (${seen.overflow}px)`);
        for (const [kind, ratio] of Object.entries(seen.contrast)) assert(ratio >= 4.5, `${label} ${kind} contrast ${ratio} is below 4.5`);
        assert(seen.rings.length > 0 && seen.rings.every((ratio) => ratio >= 3), `${label} rings each pill on a subtle surface at 3:1 or more (${seen.rings.join(', ')})`);
        await checkComponents(page, label);
        await page.screenshot({ path: join(evidence, `webkit-${specimens[0]!.name}-${theme}-${width}.png`), fullPage: true });
        await reader.close();
      }
    }
  } finally { await safari.close(); }
  checks.push(`WebKit ${safari.version()} renders every component of the default theme complete without scripts, light and dark, at 375 and 1280 px`);

  context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const index = await context.newPage();
  await index.goto(`${origin}/specimen`);
  assert.equal(await index.locator('iframe').count(), specimens.length * themes.length, 'the index frames each theme and each direction in light and dark');
  await index.screenshot({ path: join(evidence, 'index-1280.png') });
  await context.close();
  context = undefined;

  const app = await restCliFixture({ directory: join(evidence, 'panel') });
  try {
    for (const path of ['/specimen', `/specimen/${specimens[0]!.name}/light`]) assert.equal((await fetch(`${app.dashboard}${path}`)).status, 404, `a built panel does not serve ${path}`);
  } finally { await app.close(); }
  checks.push('a built panel answers 404 at /specimen');

  await writeFile(join(evidence, 'checks.json'), JSON.stringify(checks, null, 2));
  console.log(JSON.stringify({ evidence, checks }, null, 2));
} finally {
  await context?.close();
  await browser.close();
  server.close();
}
