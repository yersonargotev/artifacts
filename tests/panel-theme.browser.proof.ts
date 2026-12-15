import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { chromium, type BrowserContext, type Locator, type Page } from 'playwright';
import { observeMoveReadiness, waitForMoveReadiness } from '../.agents/skills/verify-artifacts/scripts/move-readiness.ts';
import { defaultTheme, themePalette } from '../packages/artifacts/src/page/index.ts';
import { themeLooks } from '../packages/artifacts/src/page/themes.ts';
import { projectPalette } from '../packages/palette/src/index.ts';

const execute = promisify(execFile);
const control = (command: string[]) => execute(process.execPath, ['--import', 'tsx', '.agents/skills/verify-artifacts/scripts/control.ts', ...command]);
const run = resolve(`.test-artifacts/verify-artifacts/panel-theme-${randomUUID()}`);
const minimum = 4.5;
const themes = ['dark', 'light'] as const;
type Theme = typeof themes[number];
const widths = [1440, 1024, 390] as const;
type Width = typeof widths[number];
// Above 1180px the bar holds every global control; at 1180px and below the theme and the tools help move into Mi cuenta, and at 760px and below the bar is 52px.
const tiers: Record<Width, { height: number; global: string[]; panels: [string, string, string][]; reading: string[] }> = {
  1440: { height: 56, global: ['theme', 'connect-tools', 'account'], panels: [['tools', '#connect-tools > summary', '#connect-tools > .top-bar-panel'], ['account', '#account > summary', '#account > .top-bar-panel']], reading: ['Anterior', 'Siguiente (disabled)', 'Ver detalle', 'Pantalla completa', 'Compartir', 'Publicar rev. 2'] },
  1024: { height: 56, global: ['account'], panels: [['account', '#account > summary', '#account > .top-bar-panel']], reading: ['Anterior', 'Siguiente (disabled)', 'Ver detalle', 'Pantalla completa', 'Compartir', 'Publicar rev. 2'] },
  390: { height: 52, global: ['account'], panels: [['account', '#account > summary', '#account > .top-bar-panel']], reading: ['Publicar rev. 2'] },
};
type Mode = 'text' | 'selection' | 'placeholder';
type Row = { text: string; element: string; fg: string; bg: string; ratio: number };
type Measured = Row & { theme: Theme; width: number; page: string; state: string };

/** Runs in the page. Measures each rendered text node inside root against the background it is painted on, composited through every layer under it. */
function textContrast(root: Element, mode: Mode): Row[] {
  type RGBA = [number, number, number, number];
  const canvas = new OffscreenCanvas(1, 1);
  const context = canvas.getContext('2d', { willReadFrequently: true })!;
  const parse = (value: string): RGBA => {
    const rgb = value.match(/^rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?\)$/);
    if (rgb) return [Number(rgb[1]), Number(rgb[2]), Number(rgb[3]), rgb[4] === undefined ? 1 : Number(rgb[4])];
    const srgb = value.match(/^color\(srgb ([\d.e-]+) ([\d.e-]+) ([\d.e-]+)(?: \/ ([\d.e-]+))?\)$/);
    if (srgb) return [Number(srgb[1]) * 255, Number(srgb[2]) * 255, Number(srgb[3]) * 255, srgb[4] === undefined ? 1 : Number(srgb[4])];
    context.clearRect(0, 0, 1, 1);
    context.fillStyle = value;
    context.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = context.getImageData(0, 0, 1, 1).data;
    return [r!, g!, b!, a! / 255];
  };
  const over = (top: RGBA, bottom: RGBA): RGBA => [top[0] * top[3] + bottom[0] * (1 - top[3]), top[1] * top[3] + bottom[1] * (1 - top[3]), top[2] * top[3] + bottom[2] * (1 - top[3]), 1];
  const channel = (value: number) => { const c = value / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  const luminance = ([r, g, b]: RGBA) => 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
  const ratio = (a: RGBA, b: RGBA) => { const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p); return (x! + 0.05) / (y! + 0.05); };
  const hex = (color: RGBA) => `#${color.slice(0, 3).map((value) => Math.round(value).toString(16).padStart(2, '0')).join('')}`;
  const layers = (element: Element): RGBA[][] => {
    const style = getComputedStyle(element);
    const result: RGBA[][] = [];
    const color = parse(style.backgroundColor);
    if (color[3] > 0) result.push([color]);
    if (style.backgroundImage !== 'none') {
      const stops = (style.backgroundImage.match(/rgba?\([^)]*\)|color\([^)]*\)/g) ?? []).map(parse).filter((stop) => stop[3] > 0);
      if (stops.length) result.push(stops);
    }
    return result;
  };
  const describe = (element: Element) => {
    const parts: string[] = [];
    for (let e: Element | null = element; e && e !== document.body && parts.length < 4; e = e.parentElement) parts.unshift(`${e.tagName.toLowerCase()}${typeof e.className === 'string' && e.className.trim() ? `.${e.className.trim().split(/\s+/).slice(0, 2).join('.')}` : ''}`);
    return parts.join('>');
  };
  const opacityOf = (element: Element) => { let value = 1; for (let e: Element | null = element; e; e = e.parentElement) value *= Number(getComputedStyle(e).opacity); return value; };
  const backgroundsAt = (element: Element, x: number, y: number) => {
    const hits = y >= 0 && y < innerHeight && x >= 0 && x < innerWidth ? document.elementsFromPoint(x, y) : [];
    const index = hits.findIndex((hit) => hit.contains(element));
    const stack: Element[] = index < 0 ? [] : hits.slice(index);
    if (!stack.length) for (let e: Element | null = element; e; e = e.parentElement) stack.push(e);
    let backgrounds: RGBA[] = [[255, 255, 255, 1]];
    for (const layer of stack.slice().reverse().flatMap(layers)) backgrounds = backgrounds.flatMap((below) => layer.map((paint) => over(paint, below))).slice(0, 8);
    return backgrounds;
  };
  const measureAt = (element: Element, text: string, ink: RGBA, x: number, y: number, top?: RGBA): Row => {
    const foreground: RGBA = [ink[0], ink[1], ink[2], ink[3] * opacityOf(element)];
    const backgrounds = backgroundsAt(element, x, y).map((bg) => top ? over(top, bg) : bg);
    const worst = backgrounds.map((bg) => ({ bg, value: ratio(over(foreground, bg), bg) })).sort((a, b) => a.value - b.value)[0]!;
    return { text: text.slice(0, 60), element: describe(element), fg: hex(over(foreground, worst.bg)), bg: hex(worst.bg), ratio: Math.round(worst.value * 100) / 100 };
  };
  const targets: { element: Element; text: string; rect: () => DOMRect | undefined }[] = [];
  if (mode === 'placeholder') {
    for (const input of root.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input[placeholder], textarea[placeholder]')) if (!input.value && input.checkVisibility()) targets.push({ element: input, text: input.placeholder, rect: () => input.getBoundingClientRect() });
  } else {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node.nodeValue?.trim();
      const element = node.parentElement;
      if (!text || !element || element.closest('script, style, template, noscript, option') || !element.checkVisibility({ opacityProperty: true, visibilityProperty: true }) || opacityOf(element) === 0) continue;
      const box = element.getBoundingClientRect();
      if (box.width <= 1 || box.height <= 1) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      targets.push({ element, text, rect: () => Array.from(range.getClientRects()).find((box) => box.width > 1 && box.height > 1) });
    }
    for (const input of root.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input:not([type=hidden], [type=checkbox], [type=radio]), textarea')) if (input.value && input.checkVisibility()) targets.push({ element: input, text: input.value, rect: () => input.getBoundingClientRect() });
  }
  const rows: Row[] = [];
  const start = scrollY;
  const pending = new Set(targets);
  for (let offset = 0; pending.size; offset += innerHeight) {
    const last = offset + innerHeight >= document.documentElement.scrollHeight;
    if (offset !== scrollY) scrollTo(0, offset);
    for (const target of pending) {
      const rect = target.rect();
      if (!rect) { pending.delete(target); continue; }
      const y = rect.top + rect.height / 2;
      if (!last && y >= innerHeight) continue;
      pending.delete(target);
      if (offset === 0 && rect.bottom <= 0) continue;
      // An ellipsized text node's range runs past the box that clips it, so the text is measured inside that box.
      const clip = target.element.getBoundingClientRect();
      const x = Math.min(Math.max(mode === 'placeholder' ? rect.left + 48 : (Math.max(rect.left, clip.left) + Math.min(rect.right, clip.right)) / 2, 0), innerWidth - 1);
      const style = getComputedStyle(target.element, mode === 'placeholder' ? '::placeholder' : mode === 'selection' ? '::selection' : null);
      if (mode === 'selection' && getComputedStyle(target.element).userSelect === 'none') continue;
      const top = mode === 'selection' ? parse(style.backgroundColor) : undefined;
      rows.push(measureAt(target.element, target.text, parse(style.color), x, y, top));
    }
    if (last) break;
  }
  scrollTo(0, start);
  return rows;
}

/** Runs in the page. Reports the top bar's box and paint against --bg and theme-color, the title it shows, and the global controls it shows. */
function barGeometry() {
  const paint = (value: string) => { const probe = document.createElement('i'); probe.style.backgroundColor = value; document.body.append(probe); const result = getComputedStyle(probe).backgroundColor; probe.remove(); return result; };
  const bar = document.querySelector('header.top-bar')!;
  const box = bar.getBoundingClientRect();
  // Read mode's title is the button of its menu, and the text inside that button is what truncates.
  const title = bar.querySelector<HTMLElement>('h1 .reader-title-text') ?? [...bar.querySelectorAll<HTMLElement>('h1, .breadcrumb [aria-current=page]')].find((element) => element.checkVisibility())!;
  const titleBox = title.getBoundingClientRect();
  const hit = document.elementFromPoint(titleBox.x + titleBox.width / 2, titleBox.y + titleBox.height / 2);
  const name = (element: Element) => element.matches('form.theme-toggle') ? 'theme' : element.id;
  return {
    viewport: { width: document.documentElement.clientWidth, overflow: document.documentElement.scrollWidth > innerWidth },
    tokens: { bg: paint('var(--bg)'), themeColor: paint(document.querySelector('meta[name="theme-color"]')!.getAttribute('content')!) },
    bar: { top: box.top, left: box.left, width: box.width, height: box.height, position: getComputedStyle(bar).position, background: getComputedStyle(bar).backgroundColor },
    title: { text: title.textContent, width: titleBox.width, inside: titleBox.left >= box.left && titleBox.right <= box.right && titleBox.top >= box.top && titleBox.bottom <= box.bottom, reachable: Boolean(hit && title.contains(hit)), overflow: getComputedStyle(title).textOverflow, truncated: title.scrollWidth > title.clientWidth },
    global: [...bar.querySelectorAll('.top-bar-global > *')].filter((element) => element.checkVisibility()).map(name),
  };
}

/** Runs in the page. Reports a reader row's height, paint, and side indicator. */
function readerRowState(row: Element) {
  const indicator = getComputedStyle(row, '::before');
  const box = row.getBoundingClientRect();
  return {
    height: Math.round(box.height),
    background: getComputedStyle(row).backgroundColor,
    indicator: indicator.content === 'none' ? 'auto' : indicator.width,
    indicatorHeight: indicator.content === 'none' ? 0 : Math.round(Number.parseFloat(indicator.height)),
    shadow: [row, ...row.querySelectorAll('*')].map((element) => getComputedStyle(element).boxShadow).find((value) => value !== 'none') ?? 'none',
  };
}

await control(['launch', '--allow-guests', '--run', run]);
const evidence = resolve(process.env.PANEL_THEME_EVIDENCE ?? join(run, 'panel-theme'));
await mkdir(evidence, { recursive: true });
const instance = JSON.parse(await readFile(join(run, 'instance.json'), 'utf8')) as { panel: string; mcp: string };
const credentials = JSON.parse(await readFile(join(run, 'runtime/credentials.json'), 'utf8')) as { password: string; accessToken: string };
const browser = await chromium.launch(process.env.CHROME_EXECUTABLE ? { executablePath: process.env.CHROME_EXECUTABLE } : { channel: 'chrome' });
const contexts: BrowserContext[] = [];
const errors: string[] = [];
const checks: string[] = [];
const measured: Measured[] = [];
const bars: (ReturnType<typeof barGeometry> & { theme: Theme; width: Width; page: string; scrolled?: boolean })[] = [];
const readerStates: (ReturnType<typeof readerRowState> & { theme: Theme; width: Width; state: string })[] = [];
let active: Page | undefined;

async function call(name: string, input: unknown, token = credentials.accessToken): Promise<Record<string, any>> {
  const response = await fetch(instance.mcp, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: `Bearer ${token}`, 'mcp-protocol-version': '2025-11-25' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: input } }) });
  assert.equal(response.status, 200, `${name} HTTP status`);
  const body = await response.text();
  const { result } = JSON.parse(body.startsWith('event:') ? body.split('\n').find((line) => line.startsWith('data:'))!.slice(5) : body) as { result: { isError?: boolean; structuredContent: Record<string, any> } };
  assert(!result.isError, `${name} succeeded: ${JSON.stringify(result.structuredContent)}`);
  return result.structuredContent;
}
async function context(theme: Theme | undefined, options: Parameters<typeof browser.newContext>[0] = {}) {
  const value = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'es-ES', timezoneId: 'UTC', reducedMotion: 'reduce', ...options });
  contexts.push(value);
  // tsx keeps function names with a __name helper that page.evaluate does not carry into the page.
  await value.addInitScript('globalThis.__name = (target) => target');
  if (theme) await value.addCookies([{ name: 'panel_theme', value: theme, url: instance.panel }]);
  value.on('page', (page) => { page.on('pageerror', (error) => errors.push(error.message)); page.on('console', (message) => { if (message.type() === 'error' && message.location().url.startsWith(instance.panel)) errors.push(`${message.text()} ${message.location().url}`); }); });
  return value;
}
async function login(page: Page, email = 'owner@example.test') {
  await page.goto(instance.panel);
  await page.getByRole('link', { name: 'Iniciar sesión', exact: true }).click();
  await page.getByLabel('Correo electrónico', { exact: true }).fill(email);
  await page.getByLabel('Contraseña', { exact: true }).fill(credentials.password);
  await page.getByRole('button', { name: 'Iniciar sesión', exact: true }).click();
  await page.getByRole('region', { name: 'Lista de lectura', exact: true }).waitFor();
}
async function settle(page: Page) {
  await page.waitForLoadState('networkidle');
  await page.waitForFunction(() => document.querySelectorAll('astro-island[ssr]').length === 0);
  await page.evaluate(() => document.fonts.ready);
}
async function measure(page: Page, theme: Theme, label: string, state: string, root: Locator = page.locator('body'), mode: Mode = 'text') {
  await page.evaluate(() => Promise.all(document.getAnimations().filter((animation) => animation.effect?.getComputedTiming().endTime !== Infinity).map((animation) => animation.finished.catch(() => undefined))));
  const rows = await root.evaluate(textContrast, mode);
  const width = page.viewportSize()!.width;
  measured.push(...rows.map((row) => ({ ...row, theme, width, page: label, state })));
  return rows.length;
}
/** Hovers one element of each distinct styling and measures the text it paints. */
async function hoverStates(page: Page, theme: Theme, label: string) {
  const count = await page.evaluate(() => {
    const seen = new Set<string>();
    let index = 0;
    for (const element of document.querySelectorAll<HTMLElement>('a, button, summary, label, tbody tr, .reader-item, [role=menuitem], [role=option]')) {
      if (!element.checkVisibility() || !element.textContent?.trim()) continue;
      const key = [element, element.parentElement, element.parentElement?.parentElement].map((e) => `${e?.tagName}.${e?.getAttribute('class') ?? ''}[${e?.getAttribute('aria-current') ?? ''}]`).join('<');
      if (seen.has(key)) continue;
      seen.add(key);
      element.dataset.contrastTarget = String(index++);
    }
    return index;
  });
  for (let index = 0; index < count; index++) {
    const target = page.locator(`[data-contrast-target="${index}"]`);
    const reach = await target.evaluate((element) => {
      element.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      const box = element.getBoundingClientRect();
      const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
      return { reachable: Boolean(hit && element.contains(hit)), name: `${element.tagName.toLowerCase()}.${[...element.classList].join('.')} "${element.textContent!.trim().slice(0, 40)}"`, hit: hit ? `${hit.tagName.toLowerCase()}.${[...hit.classList].join('.')}` : 'nothing', expected: element.matches('a.skip-link, label.sr-only') };
    });
    if (!reach.reachable) {
      // The skip link sits above the viewport until focused and sr-only labels lie under their control, so a pointer cannot reach them. Any other target must be hoverable.
      assert(reach.expected, `${theme} ${label}: hover target ${reach.name} is covered by ${reach.hit}`);
      continue;
    }
    await target.hover({ timeout: 2_000 });
    await measure(page, theme, label, 'hover', target);
  }
  await page.mouse.move(0, 0);
}
/** Walks the page with Tab and measures each focused element that carries text. */
async function focusStates(page: Page, theme: Theme, label: string) {
  await page.locator('body').focus();
  const seen = new Set<string>();
  for (let step = 0; step < 120; step++) {
    await page.keyboard.press('Tab');
    const key = await page.evaluate(() => {
      const element = document.activeElement;
      if (!element || element === document.body || !element.textContent?.trim()) return null;
      element.setAttribute('data-contrast-focus', '');
      return `${element.tagName}.${element.getAttribute('class') ?? ''}[${element.getAttribute('aria-current') ?? ''}]<${element.parentElement?.getAttribute('class') ?? ''}`;
    });
    if (key && !seen.has(key)) {
      seen.add(key);
      await measure(page, theme, label, 'focus', page.locator('[data-contrast-focus]'));
    }
    if (await page.evaluate(() => { document.querySelector('[data-contrast-focus]')?.removeAttribute('data-contrast-focus'); return document.activeElement === document.body; })) break;
  }
}

try {
  await control(['account', '--email', 'guest@example.test', '--run', run]);
  const handbook = await call('artifacts_create', { requestId: randomUUID(), snapshot: { metadata: { title: 'Guest handbook', description: 'Shared with the guest.' }, content: { kind: 'markdown', text: '# Guest handbook\n' }, files: [] } });
  await call('artifacts_publish', { requestId: randomUUID(), artifactId: handbook.artifactId, revisionId: handbook.revision.id, expectedPublicationVersion: 0 });
  await call('artifacts_share', { requestId: randomUUID(), artifactId: handbook.artifactId, email: 'guest@example.test' });
  const toneProjects = Array.from({ length: projectPalette.length - 1 }, (_, index) => `Tono ${index}`);
  // Long enough to overflow the widest bar, the detail page's, which has no search.
  const longTitle = 'Una guía de lectura con un título tan largo, tan largo y tan detallado que la barra superior tiene que cortarlo con puntos suspensivos en vez de empujar los controles fuera de la pantalla';
  // The fixture has both themes and the starter's data-theme hook, so its document shows which theme the panel gave it.
  const html = (heading: string) => `<!doctype html><html lang="en"><meta charset="utf-8"><title>Theme</title><style>:root{color-scheme:light;background:#fff;color:#111}:root[data-theme=dark]{color-scheme:dark;background:#111;color:#eee}</style><h1>${heading}</h1><p>Preview body.</p></html>`;
  const seeds = [
    { title: 'Alpha overview', project: 'Alpha', slug: 'alpha/overview', kind: 'html', publication: 'pending', files: true },
    { title: 'Alpha delivery', project: 'Alpha', slug: 'alpha/delivery', kind: 'markdown', text: '# Alpha delivery\n\nSee [the overview](overview.md) and [a missing page](missing.md).\n', publication: 'current' },
    { title: 'Alpha notes', project: 'Alpha', kind: 'text', publication: 'draft' },
    { title: 'Unfiled notes', kind: 'markdown', publication: 'draft' },
    { title: longTitle, kind: 'markdown', publication: 'draft' },
    ...toneProjects.map((project, index) => ({ title: `${project} notes`, project, kind: 'text', publication: index % 2 ? 'current' : 'draft' } as const)),
  ] as const;
  const ids: Record<string, string> = {};
  for (const seed of seeds) {
    const content = seed.kind === 'html' ? { kind: 'html', text: html('Revision 1') } : { kind: seed.kind, text: 'text' in seed ? seed.text : `# ${seed.title}\n\nTheme proof document.\n` };
    const snapshot = { metadata: { title: seed.title, description: `Theme fixture for ${seed.title}.` }, content, files: 'files' in seed ? [{ path: 'notes.txt', mediaType: 'text/plain', encoding: 'utf8', data: 'Attachment.\n' }] : [] };
    let artifact = await call('artifacts_create', { requestId: randomUUID(), snapshot, ...('project' in seed ? { project: seed.project } : {}), ...('slug' in seed ? { slug: seed.slug } : {}) });
    if (seed.publication !== 'draft') await call('artifacts_publish', { requestId: randomUUID(), artifactId: artifact.artifactId, revisionId: artifact.revision.id, expectedPublicationVersion: 0 });
    if (seed.publication === 'pending') artifact = await call('artifacts_update', { requestId: randomUUID(), artifactId: artifact.artifactId, expectedRevisionId: artifact.revision.id, snapshot: { ...snapshot, content: { kind: 'html', text: html('Revision 2') } } });
    ids[seed.title] = artifact.artifactId;
  }
  const setup = await context(undefined);
  const setupPage = await setup.newPage();
  await login(setupPage);
  await setupPage.goto(instance.panel);
  const renderedTones = await setupPage.getByRole('region', { name: 'Lista de lectura', exact: true }).locator('.reader-group h2 .project-dot[data-tone]').evaluateAll((dots) => dots.map((dot) => dot.getAttribute('data-tone')));
  assert.equal(new Set(renderedTones).size, projectPalette.length, 'the seed covers every project tone');
  const owner = await setup.storageState();
  const guestSetup = await context(undefined);
  await login(await guestSetup.newPage(), 'guest@example.test');
  const guest = await guestSetup.storageState();

  const overview = encodeURIComponent(ids['Alpha overview']!);
  const delivery = encodeURIComponent(ids['Alpha delivery']!);
  const long = encodeURIComponent(ids[longTitle]!);
  const pages = [
    ['read', '/'], ['read-filter', '/?status=pending'], ['read-project', '/?project=Alpha'],
    ['unfiled', '/?unfiled=1'], ['no-match', '/?q=sin-coincidencias'], ['read-pending', `/?project=Alpha&artifact=${overview}`],
    ['detail-preview', `/artifacts/${overview}`], ['detail-files', `/artifacts/${overview}?tab=files`], ['detail-compare', `/artifacts/${overview}?tab=compare`], ['detail-information', `/artifacts/${overview}?tab=information`],
    ['detail-links', `/artifacts/${delivery}`], ['move', `/move?artifactId=${overview}`], ['delete', `/artifacts/${overview}/delete`], ['share', `/artifacts/${overview}/share`],
  ] as const;
  const previews: Record<Theme, unknown> = { dark: undefined, light: undefined };
  // Each theme and width runs in its own contexts at the same time; none of them changes data on the server.
  await Promise.all(themes.flatMap((theme) => widths.map(async (width) => {
    let current: Page | undefined;
    try {
      const signedOut = await context(theme);
      {
        const page = current = await signedOut.newPage();
        await page.setViewportSize({ width, height: 900 });
        await page.goto(instance.panel);
        await page.getByRole('link', { name: 'Iniciar sesión', exact: true }).waitFor();
        assert.equal(await page.locator('html').getAttribute('data-theme'), theme);
        await measure(page, theme, 'logged-out', 'static');
        if (width === 1440) await hoverStates(page, theme, 'logged-out');
        await page.close();
      }
      // Only a guest reads artifacts shared with it, so the shared list is measured in the guest's read mode.
      const invited = await context(theme, { storageState: guest });
      {
        const page = current = await invited.newPage();
        await page.setViewportSize({ width, height: 900 });
        assert.equal((await page.goto(instance.panel))?.status(), 200, 'guest read responds 200');
        await settle(page);
        await page.getByText('Guest handbook', { exact: true }).first().waitFor({ state: 'attached' });
        await measure(page, theme, 'guest-read', 'static');
        if (width === 1440) {
          await hoverStates(page, theme, 'guest-read');
          await focusStates(page, theme, 'guest-read');
        }
        await page.close();
      }
      const signedIn = await context(theme, { storageState: owner });
      await observeMoveReadiness(signedIn);
      {
        const page = current = await signedIn.newPage();
        await page.setViewportSize({ width, height: 900 });
        for (const [label, path] of pages) {
          assert.equal((await page.goto(`${instance.panel}${path}`))?.status(), 200, `${label} responds 200`);
          await settle(page);
          assert.equal(await page.locator('html').getAttribute('data-theme'), theme, `${label} renders the ${theme} theme from the cookie`);
          await measure(page, theme, label, 'static');
          await measure(page, theme, label, 'placeholder', page.locator('body'), 'placeholder');
          if (width !== 1440) continue;
          await measure(page, theme, label, 'selection', page.locator('body'), 'selection');
          await hoverStates(page, theme, label);
          await focusStates(page, theme, label);
          if (label === 'detail-preview') {
            const frame = page.frameLocator('iframe.preview');
            await frame.locator('h1').waitFor();
            previews[theme] = { iframe: await page.locator('iframe.preview').evaluate((element) => getComputedStyle(element).backgroundColor), document: await frame.locator('html').evaluate((element) => [getComputedStyle(element).colorScheme, getComputedStyle(element).backgroundColor, getComputedStyle(document.body).color, element.getAttribute('data-theme')]) };
          }
          if (label === 'share') {
            await page.locator('main button, main input').evaluateAll((controls) => controls.forEach((control) => (control as HTMLButtonElement).disabled = true));
            await measure(page, theme, label, 'disabled', page.locator('main'));
          }
        }

        const tier = tiers[width];
        for (const [name, path] of [['read-long', `/?unfiled=1&artifact=${long}`], ['detail-long', `/artifacts/${long}`], ['read', `/?project=Alpha&artifact=${overview}`]] as const) {
          await page.goto(`${instance.panel}${path}`);
          await settle(page);
          bars.push({ theme, width, page: name, ...await page.evaluate(barGeometry) });
          if (name === 'read-long') continue;
          await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
          bars.push({ theme, width, page: name, scrolled: true, ...await page.evaluate(barGeometry) });
          await page.evaluate(() => scrollTo(0, 0));
        }
        for (const [label, summary, panel] of tier.panels) {
          await page.locator(summary).click();
          await page.locator(panel).waitFor();
          const box = (await page.locator(panel).boundingBox())!;
          const viewport = page.viewportSize()!;
          assert(box.x >= 0 && box.y >= 0 && box.x + box.width <= viewport.width && box.y + box.height <= viewport.height, `${label} opens inside the ${width}px viewport: ${JSON.stringify(box)}`);
          if (width === 390) assert.deepEqual([box.x, box.y, box.x + box.width], [8, 60, 382], `${label} is a sheet 8px from the edges under the 52px bar at 390px`);
          if (label === 'account') {
            const compact = await page.locator(panel).evaluate((element) => ['.account-compact .theme-toggle button', '#account-tools h3'].map((selector) => element.querySelector(selector)?.checkVisibility() ?? false));
            assert.deepEqual(compact, width === 1440 ? [false, false] : [true, true], `${theme} ${width}: Mi cuenta ${width === 1440 ? 'leaves the theme toggle and Conectar herramientas to the bar' : 'holds the theme toggle and Conectar herramientas'}`);
          }
          await measure(page, theme, label, 'static', page.locator(panel));
          for (const control of await page.locator(`${panel} a, ${panel} button`).filter({ visible: true }).all()) { await control.hover(); await measure(page, theme, label, 'hover', control); await control.focus(); await measure(page, theme, label, 'focus', control); }
          await page.locator(summary).focus();
          await page.keyboard.press('Escape');
          await page.locator(panel).waitFor({ state: 'hidden' });
          assert.equal(await page.locator(summary).evaluate((element) => element === document.activeElement), true, `Escape closes ${label} and keeps focus on its summary`);
        }
        // A phone keeps the list in the sheet, so Lista shows it before its tabs and rows are measured.
        if (width <= 760) {
          await page.locator('[data-reader-part=dock]').getByRole('button', { name: /^Lista/ }).click();
          await page.locator('#reader-list').waitFor();
        }
        for (const link of await page.locator('.status-tabs a').all()) { await link.hover(); await measure(page, theme, 'status-tabs', 'hover', link); await link.focus(); await measure(page, theme, 'status-tabs', 'focus', link); }
        await page.mouse.move(0, 0);
        await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
        const selectedItem = page.locator('.reader-item[aria-current]');
        const restItem = page.locator('.reader-item:not([aria-current])').first();
        await page.mouse.move(0, 0);
        readerStates.push({ theme, width, state: 'selected', ...await selectedItem.evaluate(readerRowState) }, { theme, width, state: 'rest', ...await restItem.evaluate(readerRowState) });
        await measure(page, theme, 'reader-row', 'selected', selectedItem);
        await measure(page, theme, 'reader-row', 'rest', restItem);
        await restItem.hover();
        await page.waitForTimeout(300);
        readerStates.push({ theme, width, state: 'hover', ...await restItem.evaluate(readerRowState) });
        await measure(page, theme, 'reader-row', 'hover', restItem);
        await page.mouse.move(0, 0);
        await page.locator('.reader-item').first().focus();
        await page.keyboard.press('Shift+Tab');
        await page.keyboard.press('Tab');
        await page.waitForTimeout(300);
        assert.equal(await page.evaluate(() => document.activeElement?.matches('.reader-item:focus-visible')), true, 'a reader row takes keyboard focus');
        const focusedItem = page.locator('.reader-item:focus');
        readerStates.push({ theme, width, state: 'focus', ...await focusedItem.evaluate(readerRowState) });
        await measure(page, theme, 'reader-row', 'focus', focusedItem);
        if (width <= 760) {
          await page.keyboard.press('Escape');
          await page.locator('#reader-list').waitFor({ state: 'hidden' });
          await measure(page, theme, 'reading-dock', 'static', page.locator('[data-reader-part=dock]'));
        }
        await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
        const bar = page.locator('header.top-bar');
        const reading = 'header.top-bar :is([data-reader-part=walk] a, [data-reader-part=actions] :is(a, button))';
        assert.deepEqual(await page.locator(reading).evaluateAll((controls) => controls.filter((control) => control.checkVisibility()).map((control) => `${control.getAttribute('aria-label') ?? control.textContent!.trim()}${control.getAttribute('aria-disabled') ? ' (disabled)' : ''}`)), tier.reading, `${theme} ${width}: the bar's reading controls for the pending artifact`);
        for (const part of await bar.locator('[data-reader-part=walk], [data-reader-part=actions]').all()) await measure(page, theme, 'reading-controls', 'static', part);
        for (const control of await page.locator(reading).all()) {
          if (!await control.isVisible()) continue;
          await control.hover();
          await measure(page, theme, 'reading-controls', 'hover', control);
          await control.focus();
          await measure(page, theme, 'reading-controls', 'focus', control);
        }
        // The title is the button of the artifact's menu.
        const trigger = bar.getByRole('heading', { level: 1 }).getByRole('button', { name: 'Alpha overview', exact: true });
        await trigger.click();
        const menu = page.getByRole('menu');
        await menu.waitFor();
        assert.deepEqual(await menu.locator('.artifact-menu-heading > span').allInnerTexts(), ['Alpha overview', 'Revisión 2 · alpha/overview'], 'the title menu names the artifact, its revision, and its slug');
        assert.deepEqual(await menu.getByRole('menuitem').evaluateAll((items) => items.map((item) => [...item.childNodes].filter((node) => !(node instanceof Element && node.getAttribute('aria-hidden'))).map((node) => node.textContent).join('').trim())), ['Ver detalle', 'Abrir publicación', 'Pantalla completa', 'Mover a proyecto…', 'Eliminar…'], 'the title menu offers every artifact action besides Compartir and Publicar');
        await measure(page, theme, 'reading-menu', 'static', menu);
        for (const item of await menu.getByRole('menuitem').all()) { await item.hover(); await measure(page, theme, 'reading-menu', 'hover', item); }
        await page.keyboard.press('Escape');
        await menu.waitFor({ state: 'hidden' });
        assert.equal(await trigger.evaluate((element) => element === document.activeElement), true, 'Escape closes the title menu and returns focus to the title');
        await page.mouse.move(0, 0);

        await page.goto(`${instance.panel}/artifacts/${overview}`);
        await settle(page);
        await waitForMoveReadiness(page);
        await page.getByRole('link', { name: 'Mover', exact: true }).press('Enter');
        const dialog = page.getByRole('dialog');
        await dialog.getByLabel('Proyecto', { exact: true }).waitFor();
        // The search's placeholder is measured once the dialog has finished fading in.
        await page.waitForFunction(() => { const content = document.querySelector('.dialog-content'); return content !== null && !content.hasAttribute('data-starting-style') && getComputedStyle(content).opacity === '1'; });
        await measure(page, theme, 'move-dialog', 'placeholder', page.locator('body'), 'placeholder');
        await dialog.getByLabel('Proyecto', { exact: true }).fill('New project');
        await page.getByRole('option', { name: 'Crear proyecto «New project»', exact: true }).waitFor();
        await measure(page, theme, 'move-dialog', 'static');
        for (const option of await page.getByRole('option').all()) { await option.hover(); await measure(page, theme, 'move-dialog', 'hover', option); }

        await page.goto(instance.panel);
        await settle(page);
        await page.waitForFunction(() => document.documentElement.hasAttribute('data-palette-ready'));
        if (width === 1440) await page.keyboard.press('ControlOrMeta+k');
        else {
          // The search lives at the top of the reading list, which a phone opens with Lista.
          const lista = page.locator('[data-reader-part=dock]').getByRole('button', { name: /^Lista/ });
          if (await lista.isVisible()) await lista.click();
          await page.locator('#reader-list').getByRole('button', { name: /^Buscar artefactos/ }).click();
        }
        const palette = page.getByRole('dialog', { name: 'Paleta de comandos', exact: true });
        const query = palette.getByRole('combobox', { name: 'Buscar en la paleta', exact: true });
        await page.waitForFunction(() => document.activeElement?.matches('[data-palette] [role=combobox]'));
        await page.mouse.move(0, 0);
        await measure(page, theme, 'palette', 'placeholder', palette, 'placeholder');
        await measure(page, theme, 'palette', 'active', palette.locator('[role=option][data-highlighted]'));
        // The list scrolls inside the palette, so each part is measured where it is shown rather than where it is clipped.
        for (const part of await palette.locator('.palette-eyebrow, [role=option]').all()) { await part.scrollIntoViewIfNeeded(); await measure(page, theme, 'palette', 'static', part); }
        await measure(page, theme, 'palette', 'static', palette.locator('.palette-footer'));
        await query.fill('Alpha');
        await palette.locator('[role=option]').first().waitFor();
        await measure(page, theme, 'palette', 'input', palette);
        if (width === 1440) for (const option of await palette.getByRole('option').all()) { await option.hover(); await measure(page, theme, 'palette', 'hover', option); }
        await query.fill('sin coincidencias');
        await palette.getByRole('status').waitFor();
        await measure(page, theme, 'palette', 'empty', palette);
        await page.keyboard.press('Escape');
        await palette.waitFor({ state: 'detached' });
        checks.push(`${theme} ${width}: the palette measures its placeholder, rest and active options, typed query, ${width === 1440 ? 'hovered options, ' : ''}and empty state`);

        await page.goto(`${instance.panel}/?project=Alpha&artifact=${overview}`);
        await settle(page);
        await page.waitForFunction(() => document.documentElement.hasAttribute('data-palette-ready'));
        await page.mouse.move(0, 0);
        await page.keyboard.press('p');
        const confirm = page.getByRole('dialog', { name: 'Publicar rev. 2', exact: true });
        await confirm.waitFor();
        await measure(page, theme, 'publish-dialog', 'static', confirm);
        for (const control of await confirm.getByRole('button').all()) { await control.focus(); await measure(page, theme, 'publish-dialog', 'focus', control); if (width === 1440) { await control.hover(); await measure(page, theme, 'publish-dialog', 'hover', control); } }
        await page.keyboard.press('Escape');
        await confirm.waitFor({ state: 'hidden' });
        await page.close();
      }
    } catch (error) {
      active ??= current;
      throw error;
    }
  })));
  for (const state of readerStates) {
    const label = `${state.theme} ${state.width} reader ${state.state}`;
    const phone = state.width <= 760;
    assert.equal(state.height, phone ? 55 : 36, `${label}: a reader row is ${phone ? '55px tall in the phone sheet' : '36px tall, one line beside its favicon in the card'}`);
    assert.deepEqual([state.indicator, state.indicatorHeight], state.state === 'selected' && phone ? ['3px', state.height - 1] : ['auto', 0], `${label}: ${state.state === 'selected' && phone ? 'a 3px side indicator over the whole row above its bottom border' : 'no side indicator, since the card marks the current row with its filled favicon'}`);
    assert.equal(state.shadow, 'none', `${label}: no glow`);
  }
  for (const theme of themes) for (const width of widths) {
    const paint = Object.fromEntries(readerStates.filter((state) => state.theme === theme && state.width === width).map((state) => [state.state, state.background]));
    assert.equal(new Set([paint.rest, paint.hover, paint.selected]).size, 3, `${theme} ${width}: rest, hover, and selected reader rows paint differently`);
  }
  await writeFile(join(evidence, 'reader-rows.json'), JSON.stringify(readerStates, null, 1));
  checks.push('a reader row is 36px in the card at 1440 and 1024 and 55px in the 390 sheet in both themes; rest, hover, and selected paint differently, only the selected row in the sheet carries the 3px indicator over its whole height, and none has a glow; for the pending artifact the bar offers Anterior, Siguiente, Ver detalle, Pantalla completa, Compartir, and Publicar rev. 2 above 760px and Publicar rev. 2 below, where the rows are measured in the list sheet and Anterior, Lista, Siguiente, and Compartir sit in the dock, and its title menu offers Ver detalle, Abrir publicación, Pantalla completa, Mover a proyecto…, and Eliminar…');
  for (const shell of bars) {
    const label = `${shell.theme} ${shell.width} ${shell.page}${shell.scrolled ? ' scrolled' : ''}`;
    const { bar, tokens, title, global, viewport } = shell;
    const tier = tiers[shell.width];
    assert.equal(viewport.overflow, false, `${label}: no horizontal overflow`);
    assert.deepEqual([bar.position, bar.top, bar.left, bar.width, bar.height], ['fixed', 0, 0, viewport.width, tier.height], `${label}: the top bar is fixed at the top, spans the viewport, and is ${tier.height}px tall`);
    assert.equal(bar.background, tokens.bg, `${label}: the top bar sits on --bg`);
    assert.equal(tokens.themeColor, tokens.bg, `${label}: theme-color matches the bar`);
    assert(title.width > 0 && title.inside && title.reachable, `${label}: the bar shows its title: ${JSON.stringify(title)}`);
    assert.equal(title.overflow, 'ellipsis', `${label}: the title truncates with an ellipsis`);
    if (shell.page.endsWith('-long')) assert.equal(title.truncated, true, `${label}: a long title is cut with an ellipsis rather than pushing the controls out: ${JSON.stringify(title)}`);
    else if (shell.width > 760) assert.equal(title.truncated, false, `${label}: a short title is not cut above 760px`);
    assert.deepEqual(global, tier.global, `${label}: the bar's global controls`);
  }
  await writeFile(join(evidence, 'bar.json'), JSON.stringify(bars, null, 1));
  checks.push('the top bar is fixed at the top, spans the viewport, and is 56px at 1440 and 1024 and 52px at 390 in both themes, before and after scrolling, on --bg that equals theme-color; its title stays visible and cuts a long title with an ellipsis; it shows search, theme, tools, and account above 1180px and a search icon and account below, where Mi cuenta holds the theme and tools help; the tools and account panels open inside the viewport, measure every text node, and close on Escape');
  assert.deepEqual(previews.dark, { iframe: 'rgb(255, 255, 255)', document: ['dark', 'rgb(17, 17, 17)', 'rgb(238, 238, 238)', 'dark'] }, 'The preview document takes the dark panel theme through data-theme');
  assert.deepEqual(previews.light, { iframe: 'rgb(255, 255, 255)', document: ['light', 'rgb(255, 255, 255)', 'rgb(17, 17, 17)', 'light'] }, 'The preview document takes the light panel theme through data-theme');
  checks.push(`the preview iframe keeps a white background, and its document follows the panel theme through data-theme: ${JSON.stringify(previews)}`);

  // The sign-in page lives outside the panel, so it follows the system appearance rather than the panel cookie.
  const signIn: Partial<Record<Theme, string>> = {};
  for (const theme of themes) {
    const system = await context(undefined, { colorScheme: theme });
    const page = active = await system.newPage();
    await page.goto(instance.panel);
    await page.getByRole('link', { name: 'Iniciar sesión', exact: true }).click();
    await page.getByLabel('Correo electrónico', { exact: true }).waitFor();
    await measure(page, theme, 'sign-in', 'static');
    await hoverStates(page, theme, 'sign-in');
    await focusStates(page, theme, 'sign-in');
    signIn[theme] = await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme);
    await page.close();
  }
  assert.deepEqual(signIn, { dark: 'dark', light: 'light' }, 'The sign-in page follows the system appearance');
  checks.push('the sign-in page follows the system appearance in both themes');

  const failing = measured.filter((row) => row.ratio < minimum);
  const summary = Object.fromEntries(themes.map((theme) => {
    const rows = measured.filter((row) => row.theme === theme);
    const lowest = new Map<string, Measured>();
    for (const row of rows.slice().sort((a, b) => a.ratio - b.ratio)) { const key = `${row.fg} ${row.bg}`; if (!lowest.has(key)) lowest.set(key, row); }
    return [theme, { nodes: rows.length, states: Object.fromEntries([...new Set(rows.map((row) => `${row.state} ${row.width}`))].map((key) => [key, rows.filter((row) => `${row.state} ${row.width}` === key).length])), lowest: [...lowest.values()].slice(0, 12) }];
  }));
  await writeFile(join(evidence, 'contrast.json'), JSON.stringify({ minimum, summary, failing }, null, 1));
  for (const theme of themes) {
    console.log(`${theme}: ${summary[theme]!.nodes} text nodes measured`, summary[theme]!.states);
    console.table(summary[theme]!.lowest.map(({ ratio, fg, bg, width, page, state, element, text }) => ({ ratio, fg, bg, width, page, state, element: element.split('>').at(-1), text: text.slice(0, 28) })));
  }
  assert.deepEqual(failing.map(({ theme, width, page, state, ratio, fg, bg, element, text }) => `${theme} ${width} ${page} ${state} ${ratio} ${fg} on ${bg} ${element} "${text}"`), [], `every text node measures at least ${minimum}`);
  checks.push(`every text node measures at least ${minimum} in both themes at 1440, 1024, and 390, static, hover, focus, selection, placeholder, disabled, menu, dialog, and selected rows`);

  const owned = await context(undefined, { storageState: owner });
  const page = active = await owned.newPage();
  const theme = async () => [await page.locator('html').getAttribute('data-theme'), await page.locator('meta[name="theme-color"]').getAttribute('content')];
  const stored = async (target = owned) => (await target.cookies()).find(({ name }) => name === 'panel_theme')?.value;
  const selected = () => page.locator('.reader-item[aria-current] .reader-item-title').textContent();
  await page.goto(`${instance.panel}/?project=Alpha`);
  await settle(page);
  assert.deepEqual(await theme(), ['dark', '#18181b']);
  await page.getByRole('button', { name: 'Cambiar a tema claro', exact: true }).waitFor();
  await page.getByRole('navigation', { name: 'Artefactos', exact: true }).getByRole('link', { name: /^Alpha notes/ }).click();
  await page.waitForFunction(() => document.querySelector('.reader-item[aria-current] .reader-item-title')?.textContent === 'Alpha notes');
  await page.evaluate(() => { (window as Window & { samePage?: boolean }).samePage = true; });
  await page.getByRole('button', { name: 'Cambiar a tema claro', exact: true }).click();
  await page.getByRole('button', { name: 'Cambiar a tema oscuro', exact: true }).waitFor();
  assert.deepEqual(await theme(), ['light', '#eff1f5']);
  assert.equal(await stored(), 'light');
  assert.equal(await page.evaluate(() => (window as Window & { samePage?: boolean }).samePage), true, 'The toggle flips the theme without a navigation');
  const lit = await page.evaluate(barGeometry);
  assert.deepEqual([lit.bar.background, lit.tokens.themeColor], [lit.tokens.bg, lit.tokens.bg], 'The flip in place repaints the bar and theme-color with the light --bg');
  assert.equal(await selected(), 'Alpha notes', 'The page keeps its read mode selection');
  await page.reload();
  assert.deepEqual(await theme(), ['light', '#eff1f5']);
  await page.goto(`${instance.panel}/artifacts/${delivery}`);
  assert.deepEqual(await theme(), ['light', '#eff1f5']);
  assert.match(await (await owned.request.get(instance.panel)).text(), /^<!DOCTYPE html><html lang="es" data-theme="light">/i, 'The server renders the stored theme in the first byte of markup, so the first paint has it');
  await page.getByRole('button', { name: 'Cambiar a tema oscuro', exact: true }).click();
  await page.getByRole('button', { name: 'Cambiar a tema claro', exact: true }).waitFor();
  assert.deepEqual(await theme(), ['dark', '#18181b']);
  await page.reload();
  assert.deepEqual(await theme(), ['dark', '#18181b']);
  checks.push('with JavaScript the toggle flips the theme in place, keeps the selection, writes the cookie, and survives reload and navigation');

  // The open preview follows a switch: a Markdown frame reloads in the new theme, and an interactive HTML frame switches in place.
  const frameTheme = (selector: string) => page.frameLocator(selector).locator('html').evaluate((element) => [element.getAttribute('data-theme'), getComputedStyle(element).backgroundColor]);
  const until = async (selector: string, expected: (string | null)[], message: string) => {
    let last: unknown;
    for (const deadline = Date.now() + 10_000; Date.now() < deadline; await page.waitForTimeout(100)) {
      last = await frameTheme(selector).catch((error: Error) => error.message);
      if (JSON.stringify(last) === JSON.stringify(expected)) return;
    }
    assert.deepEqual(last, expected, message);
  };
  const markdownPage = (theme: 'light' | 'dark') => `rgb(${[1, 3, 5].map((start) => Number.parseInt(themePalette(defaultTheme.name, 'blue', theme).page.slice(start, start + 2), 16)).join(', ')})`;
  await page.frameLocator('iframe.preview').locator('h1').waitFor();
  await until('iframe.preview', ['dark', markdownPage('dark')], 'A Markdown preview opens in the dark panel theme');
  await page.getByRole('button', { name: 'Cambiar a tema claro', exact: true }).click();
  await until('iframe.preview', ['light', markdownPage('light')], 'A Markdown preview reloads in the light panel theme');
  await page.goto(`${instance.panel}/?project=Alpha&artifact=${overview}`);
  await settle(page);
  await page.frameLocator('[data-reader-frame]').locator('h1').waitFor();
  await until('[data-reader-frame]', ['light', 'rgb(255, 255, 255)'], 'An HTML preview opens in the light panel theme');
  const previewFrame = page.frames().find((frame) => frame.url().includes('/preview'))!;
  await previewFrame.evaluate(() => { (window as Window & { kept?: boolean }).kept = true; });
  await page.keyboard.press('t');
  await until('[data-reader-frame]', ['dark', 'rgb(17, 17, 17)'], 'An HTML preview switches to the dark panel theme');
  assert.equal(await previewFrame.evaluate(() => (window as Window & { kept?: boolean }).kept), true, 'An interactive HTML preview switches theme without a reload');
  await page.evaluate(() => { document.cookie = 'panel_theme=light; path=/'; const frame = document.querySelector<HTMLIFrameElement>('[data-reader-frame]')!; frame.setAttribute('src', frame.getAttribute('src')!); });
  await until('[data-reader-frame]', ['dark', 'rgb(17, 17, 17)'], 'An HTML preview that loads under the old cookie takes the panel theme once it loads');
  await page.evaluate(() => { document.cookie = 'panel_theme=dark; path=/'; });
  await page.goto(`${instance.panel}/?project=Alpha&artifact=${encodeURIComponent(ids['Alpha notes']!)}`);
  await settle(page);
  const listing = page.frameLocator('[data-reader-frame]').locator('body');
  await listing.locator('pre').waitFor();
  const listingRows = await listing.evaluate(textContrast, 'text' as Mode);
  assert(listingRows.length > 0 && listingRows.every((row) => row.ratio >= 4.5), `A text listing reads in the dark panel theme: ${JSON.stringify(listingRows)}`);
  checks.push('the open preview follows the toggle: a Markdown frame reloads in the new theme, an interactive HTML frame switches in place and again when it loads late, and a text listing reads in dark');

  const plain = await context(undefined, { storageState: owner, javaScriptEnabled: false });
  const noScript = active = await plain.newPage();
  const start = `${instance.panel}/?project=Alpha&artifact=${delivery}`;
  await noScript.goto(start);
  assert.equal(await noScript.locator('html').getAttribute('data-theme'), 'dark');
  await noScript.getByRole('button', { name: 'Cambiar a tema claro', exact: true }).click();
  await noScript.waitForURL(start);
  assert.equal(await noScript.locator('html').getAttribute('data-theme'), 'light');
  assert.equal(await stored(plain), 'light');
  await noScript.goto(`${instance.panel}/artifacts/${delivery}`);
  assert.equal(await noScript.locator('html').getAttribute('data-theme'), 'light');
  await noScript.getByRole('button', { name: 'Cambiar a tema oscuro', exact: true }).click();
  await noScript.waitForURL(`${instance.panel}/artifacts/${delivery}`);
  assert.equal(await noScript.locator('html').getAttribute('data-theme'), 'dark');
  checks.push('without JavaScript the form posts, sets the cookie, returns to the same page and query, and the next page keeps the theme');

  const post = (form: Record<string, string>, origin = instance.panel) => plain.request.post(`${instance.panel}/theme`, { form, headers: { origin }, maxRedirects: 0 });
  for (const target of ['https://attacker.example/', '//attacker.example/', '/\\attacker.example', 'projects']) {
    const response = await post({ theme: 'light', return: target });
    assert.equal(response.status(), 303);
    assert.equal(response.headers().location, '/', `${target} returns to read mode`);
  }
  assert.equal((await post({ theme: 'sepia', return: '/' })).status(), 400);
  assert.equal((await post({ theme: 'light', return: '/', extra: '1' })).status(), 400);
  assert.equal((await post({ theme: 'light', return: '/' }, 'https://attacker.example')).status(), 403);
  assert.match((await (await plain.request.get(instance.panel, { headers: { cookie: 'panel_theme=sepia' } })).text()), /<html lang="es" data-theme="dark">/);
  checks.push('the theme endpoint returns only to same-origin paths, rejects other themes and fields, and refuses cross-origin posts; an unknown cookie renders dark');

  const attachment = { path: 'notes.txt', mediaType: 'text/plain', encoding: 'utf8', data: 'Adjunto.\n' };
  const themedPage = await call('artifacts_create', { requestId: randomUUID(), project: 'Temas', snapshot: { metadata: { title: 'Guía de temas', description: 'Una Page para el selector Tema.' }, content: { kind: 'page', text: '<h1>Guía de temas</h1><p>Cada elección del selector Tema escribe una revisión nueva.</p>' }, files: [attachment] } });
  const themedNotes = await call('artifacts_create', { requestId: randomUUID(), project: 'Temas', snapshot: { metadata: { title: 'Notas de temas', description: 'Un Markdown para el selector Tema.' }, content: { kind: 'markdown', text: '# Notas de temas\n\nCuerpo en Markdown.\n' }, files: [attachment] } });
  type Head = { revision: { id: string; sequence: number; snapshot: { metadata: unknown; content: Record<string, unknown>; files: unknown[] } } };
  const full = async (artifactId: string) => await call('artifacts_read', { artifactId, response: 'full' }) as Head;
  const withoutTheme = ({ theme: _, ...content }: Record<string, unknown>) => content;
  const expectWrite = async (artifactId: string, before: Head, theme: Record<string, string>, label: string) => {
    const after = await full(artifactId);
    assert.equal(after.revision.sequence, before.revision.sequence + 1, `${label} writes one revision`);
    assert.deepEqual(after.revision.snapshot.content.theme, theme, `${label} writes the theme ${JSON.stringify(theme)}`);
    assert.deepEqual([after.revision.snapshot.metadata, withoutTheme(after.revision.snapshot.content), after.revision.snapshot.files], [before.revision.snapshot.metadata, withoutTheme(before.revision.snapshot.content), before.revision.snapshot.files], `${label} keeps the metadata, the text and the files`);
    return after;
  };
  const pickerPage = `${instance.panel}/artifacts/${encodeURIComponent(themedPage.artifactId)}`;
  const pickerRead = `${instance.panel}/?project=Temas&artifact=${encodeURIComponent(themedNotes.artifactId)}`;
  const openPicker = async (target: Page, from: 'detail' | 'read') => {
    const trigger = from === 'detail' ? target.getByRole('button', { name: 'Menú de Guía de temas', exact: true }) : target.locator('header.top-bar').getByRole('heading', { level: 1 }).getByRole('button', { name: 'Notas de temas', exact: true });
    await trigger.click();
    const item = target.getByRole('menu').getByRole('menuitem', { name: from === 'detail' ? 'Tema del artefacto' : 'Tema del artefacto…', exact: true });
    assert.equal((await item.textContent())?.trim(), from === 'detail' ? 'Tema' : 'Tema…', `the ${from} menu shows Tema and names it Tema del artefacto, apart from the panel's light and dark theme`);
    await item.press('Enter');
    const dialog = target.getByRole('dialog', { name: 'Tema', exact: true });
    await dialog.getByRole('group', { name: 'Tema', exact: true }).waitFor();
    await target.waitForFunction(() => { const content = document.querySelector('.dialog-content'); return content !== null && !content.hasAttribute('data-starting-style') && getComputedStyle(content).opacity === '1'; });
    return { dialog, trigger };
  };
  const marked = (dialog: Locator) => dialog.locator('fieldset').evaluateAll((groups) => groups.map((group) => [group.querySelector('legend')!.textContent, [...group.querySelectorAll('button[aria-current=true] .move-option-name')].map((name) => name.textContent)]));
  const option = (dialog: Locator, group: string, name: string) => dialog.getByRole('group', { name: group, exact: true }).getByRole('button', { name: new RegExp(`^${name}\\b`) });
  const choose = async (target: Page, control: Locator, keyboard: boolean, back: string) => {
    const [response] = await Promise.all([target.waitForResponse((response) => response.request().method() === 'POST' && new URL(response.url()).pathname.endsWith('/theme')), keyboard ? control.focus().then(() => target.keyboard.press('Enter')) : control.click()]);
    assert.equal(response.status(), 303, 'a confirmed choice redirects');
    await target.waitForURL(back);
    await settle(target);
  };
  const expectedLook = (name: keyof typeof themeLooks, accent: string, shape: string, mode: Theme) => {
    const colors = themePalette(name, accent as never, mode);
    return { page: colors.page.toLowerCase(), accent: colors.accent.toLowerCase(), radius: `${(themeLooks[name].shapes as Record<string, { radius: number }>)[shape]!.radius}px` };
  };
  const untilLook = async (target: Page, frame: string, expected: ReturnType<typeof expectedLook>, message: string) => {
    let last: unknown;
    for (const deadline = Date.now() + 10_000; Date.now() < deadline; await target.waitForTimeout(100)) {
      last = await target.frameLocator(frame).locator('body').evaluate((body) => { const style = getComputedStyle(body); return { page: style.getPropertyValue('--page').trim().toLowerCase(), accent: style.getPropertyValue('--accent').trim().toLowerCase(), radius: style.getPropertyValue('--radius').trim() }; }).catch((error: Error) => error.message);
      if (JSON.stringify(last) === JSON.stringify(expected)) return;
    }
    assert.deepEqual(last, expected, message);
  };

  for (const theme of themes) for (const width of [1440, 390] as const) {
    const viewer = await context(theme, { storageState: owner, viewport: { width, height: 900 } });
    const target = active = await viewer.newPage();
    await target.goto(pickerPage);
    await settle(target);
    const { dialog, trigger } = await openPicker(target, 'detail');
    if (width === 390) {
      const box = (await dialog.boundingBox())!;
      assert(box.x >= 0 && box.x + box.width <= 390 && box.y >= 0 && box.y + box.height <= 900, `${theme} 390: the picker opens as a sheet inside the viewport: ${JSON.stringify(box)}`);
    }
    await target.mouse.move(0, 0);
    await target.screenshot({ path: join(evidence, `theme-picker-${theme}-${width}.png`) });
    await measure(target, theme, 'theme-dialog', 'static', dialog);
    for (const control of await dialog.getByRole('button').all()) { await control.hover(); await measure(target, theme, 'theme-dialog', 'hover', control); await control.focus(); await measure(target, theme, 'theme-dialog', 'focus', control); }
    await target.keyboard.press('Escape');
    await dialog.waitFor({ state: 'hidden' });
    assert.equal(await trigger.evaluate((element) => element === document.activeElement), true, `${theme} ${width}: Escape closes the picker and returns focus to the artifact menu`);
    await target.goto(`${pickerPage}/theme`);
    await measure(target, theme, 'theme-page', 'static');
    await target.screenshot({ path: join(evidence, `theme-page-${theme}-${width}.png`), fullPage: true });
    await viewer.close();
  }
  const pickerFailing = measured.filter((row) => row.page.startsWith('theme-') && row.ratio < minimum);
  await writeFile(join(evidence, 'theme-picker-contrast.json'), JSON.stringify({ minimum, nodes: measured.filter((row) => row.page.startsWith('theme-')).length, failing: pickerFailing }, null, 1));
  assert.deepEqual(pickerFailing.map(({ theme, width, page, state, ratio, fg, bg, element, text }) => `${theme} ${width} ${page} ${state} ${ratio} ${fg} on ${bg} ${element} "${text}"`), [], `every text node of the Tema picker measures at least ${minimum}`);
  checks.push('the Tema picker opens from the detail menu in light and dark at 1440 and 390, as a sheet inside the viewport at 390; every text node of the dialog and of its server page measures at least 4.5 at rest, hovered and focused; Escape returns focus to the menu; screenshots theme-picker-{light,dark}-{1440,390}.png and theme-page-{light,dark}-{1440,390}.png');

  const scripted = await context('light', { storageState: owner });
  const picker = active = await scripted.newPage();
  await picker.goto(pickerPage);
  await settle(picker);
  await untilLook(picker, 'iframe.preview', expectedLook('catppuccin', 'blue', 'bordered', 'light'), 'a new page renders in Catppuccin');
  let head = await full(themedPage.artifactId);
  for (const [group, name, theme, look] of [
    ['Tema', 'Editorial', { name: 'editorial' }, expectedLook('editorial', 'copper', 'soft', 'light')],
    ['Acento', 'Teal', { name: 'editorial', accent: 'teal' }, expectedLook('editorial', 'teal', 'soft', 'light')],
    ['Forma', 'Hairline', { name: 'editorial', accent: 'teal', shape: 'hairline' }, expectedLook('editorial', 'teal', 'hairline', 'light')],
  ] as const) {
    const { dialog } = await openPicker(picker, 'detail');
    assert.equal(await picker.evaluate(() => document.activeElement?.closest('.theme-list') !== null && document.activeElement?.getAttribute('aria-current') === 'true'), true, 'the picker opens with focus on the current theme');
    await choose(picker, option(dialog, group, name), false, pickerPage);
    head = await expectWrite(themedPage.artifactId, head, theme, `detail ${group} ${name}`);
    await untilLook(picker, 'iframe.preview', look, `the detail preview re-renders with ${JSON.stringify(theme)}`);
  }
  const { dialog: settled } = await openPicker(picker, 'detail');
  assert.deepEqual(await marked(settled), [['Tema', ['Editorial']], ['Acento', ['Teal']], ['Forma', ['Hairline']]], 'the picker checks the current theme, accent and shape');
  await option(settled, 'Forma', 'Hairline').click();
  await settled.waitFor({ state: 'hidden' });
  assert.equal(picker.url(), pickerPage);
  assert.equal((await full(themedPage.artifactId)).revision.sequence, head.revision.sequence, 'choosing the current value writes nothing');
  await picker.goto(`${pickerPage}?tab=compare`);
  assert.match(await picker.locator('#comparison').innerText(), /El texto no cambió\. El tema cambió de Editorial \(acento Teal, forma Soft\) a Editorial \(acento Teal, forma Hairline\)\./, 'the comparison of a theme-only revision with its parent names the theme it changed');
  checks.push('with JavaScript, from the detail menu, Editorial, then Teal, then Hairline each write one revision whose metadata, text and files equal the previous one and whose theme is { name: editorial }, then adds accent teal, then shape hairline, read back through MCP; the preview re-renders with each theme, accent and radius; the picker checks the current values, and choosing the current one closes it and writes nothing; the comparison of the last revision with its parent names the theme it changed');

  await picker.goto(pickerRead);
  await settle(picker);
  head = await full(themedNotes.artifactId);
  for (const [group, name, theme, look] of [
    ['Tema', 'Technical', { name: 'technical' }, expectedLook('technical', 'ink', 'hairline', 'light')],
    ['Acento', 'Violet', { name: 'technical', accent: 'violet' }, expectedLook('technical', 'violet', 'hairline', 'light')],
    ['Forma', 'Filled', { name: 'technical', accent: 'violet', shape: 'filled' }, expectedLook('technical', 'violet', 'filled', 'light')],
  ] as const) {
    const { dialog } = await openPicker(picker, 'read');
    await choose(picker, option(dialog, group, name), true, pickerRead);
    head = await expectWrite(themedNotes.artifactId, head, theme, `read mode ${group} ${name}`);
    await untilLook(picker, '[data-reader-frame]', look, `the read mode preview re-renders with ${JSON.stringify(theme)}`);
  }
  checks.push('with JavaScript, from the read mode title menu, opened with a click, its Tema item and each option chosen with Enter, a Markdown takes Technical, then Violet, then Filled, each one revision with only the theme changed, back to the same reading row, whose preview re-renders in each');

  const plainPicker = active = await plain.newPage();
  await plainPicker.goto(pickerRead);
  await plainPicker.locator('header.top-bar summary[aria-label="Acciones de Notas de temas"]').click();
  assert.equal(await plainPicker.getByRole('navigation', { name: 'Acciones de Notas de temas', exact: true }).getByRole('link', { name: 'Tema del artefacto…', exact: true }).getAttribute('href'), `/artifacts/${encodeURIComponent(themedNotes.artifactId)}/theme?${new URLSearchParams({ revisionId: head.revision.id, return: `/?project=Temas&artifact=${themedNotes.artifactId}` })}`, 'without JavaScript the read mode menu links to the Tema page for the head it shows');
  await plainPicker.goto(pickerPage);
  await plainPicker.getByRole('link', { name: 'Tema del artefacto', exact: true }).click();
  await plainPicker.getByRole('heading', { level: 1, name: 'Tema', exact: true }).waitFor();
  head = await full(themedPage.artifactId);
  await Promise.all([plainPicker.waitForURL(pickerPage), plainPicker.getByRole('group', { name: 'Tema', exact: true }).getByRole('button', { name: /^Modern\b/ }).click()]);
  head = await expectWrite(themedPage.artifactId, head, { name: 'modern' }, 'the server page');
  await plainPicker.getByRole('link', { name: 'Tema del artefacto', exact: true }).click();
  await plainPicker.getByRole('heading', { level: 1, name: 'Tema', exact: true }).waitFor();
  const moved = await call('artifacts_edit', { requestId: randomUUID(), artifactId: themedPage.artifactId, expectedRevisionId: head.revision.id, theme: { name: 'bold' } });
  const [stale] = await Promise.all([plainPicker.waitForResponse((response) => response.request().method() === 'POST'), plainPicker.getByRole('group', { name: 'Tema', exact: true }).getByRole('button', { name: /^Elegant\b/ }).click()]);
  assert.equal(stale.status(), 409, 'a choice on a head that moved answers 409');
  await plainPicker.getByRole('heading', { level: 1, name: 'El artefacto cambió', exact: true }).waitFor();
  const conflictLog = (error: string) => error.includes('status of 409') && error.includes('/theme');
  for (const deadline = Date.now() + 5_000; !errors.some(conflictLog) && Date.now() < deadline;) await plainPicker.waitForTimeout(100);
  assert(errors.some(conflictLog), 'the console logs the 409 the stale choice answers');
  errors.splice(errors.findIndex(conflictLog), 1);
  const after = await full(themedPage.artifactId);
  assert.deepEqual([after.revision.id, after.revision.snapshot.content.theme], [moved.revision.id, { name: 'bold' }], 'a stale choice writes nothing');
  checks.push('without JavaScript, the detail page links to the Tema page, whose Modern button posts one revision with only the theme changed and returns to the detail page; the read mode menu links to it for the head it shows; a choice made after another write moved the head answers 409 El artefacto cambió and writes nothing');

  assert.deepEqual(errors, []);
  await writeFile(join(evidence, 'result.json'), JSON.stringify({ status: 'passed', browser: browser.version(), checks, nodes: measured.length, errors }, null, 2));
  console.log(JSON.stringify({ status: 'passed', evidence, nodes: measured.length, checks: checks.length }));
} catch (error) {
  if (active && !active.isClosed()) await active.screenshot({ path: join(evidence, 'failure.png'), fullPage: true }).catch(() => {});
  await writeFile(join(evidence, 'failure.json'), JSON.stringify({ status: 'failed', error: String(error), checks, errors }, null, 2));
  throw error;
} finally {
  for (const item of contexts) await item.close().catch(() => {});
  await browser.close();
  await control(['cleanup', '--run', run]);
}
