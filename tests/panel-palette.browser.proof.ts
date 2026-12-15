import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { appendFile, mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { chromium, type BrowserContext, type Page } from 'playwright';
import { artifactReadSchema } from '../packages/contracts/src/index.ts';
import { grant } from './helpers.ts';
import { restCliFixture } from './rest-cli-fixture.ts';

const evidence = resolve(process.env.PANEL_PALETTE_EVIDENCE ?? `.test-artifacts/panel-palette-${Date.now()}`);
await mkdir(evidence, { recursive: true, mode: 0o700 });
const app = await restCliFixture({ directory: evidence });
const browser = await chromium.launch({ channel: 'chrome' });
const tokens = await grant(app, 'openid profile offline_access artifacts:read artifacts:write artifacts:publish');
const checks: string[] = [];
const errors: string[] = [];
const record = (action: string, result: unknown) => appendFile(join(evidence, 'actions.jsonl'), `${JSON.stringify({ time: new Date().toISOString(), action, result })}\n`, { mode: 0o600 });
const json = (name: string, result: unknown) => writeFile(join(evidence, name), JSON.stringify(result, null, 2), { mode: 0o600 });
async function mcp(name: string, input: unknown = {}) {
  const response = await fetch(app.config.resource, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: `Bearer ${tokens.access_token}`, 'mcp-protocol-version': '2025-11-25' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: input } }) });
  assert.equal(response.status, 200);
  const text = await response.text();
  const payload = JSON.parse(text.startsWith('event:') ? text.split('\n').find((line) => line.startsWith('data:'))!.slice(5) : text);
  assert(!payload.error && !payload.result.isError, text);
  await record(`MCP ${name}`, { input });
  return payload.result.structuredContent;
}
const snapshot = (title: string, text: string) => ({ metadata: { title, description: `Descripción de ${title}` }, content: { kind: 'text' as const, text }, files: [] });
const create = async (title: string, project: string) => artifactReadSchema.parse(await mcp('artifacts_create', { requestId: randomUUID(), snapshot: snapshot(title, `Cuerpo de ${title}`), project }));
const publicationOf = async (artifactId: string) => artifactReadSchema.parse(await mcp('artifacts_read', { artifactId })).publication;

/** The CSP of the parent branch with its script hashes masked; this PR may change only the hashes. */
const parentCsp = "default-src 'self';frame-src 'self';connect-src 'self';object-src 'none';base-uri 'none';form-action 'self';frame-ancestors 'none'; script-src 'self' '<hash>…'; script-src-attr 'none'; style-src 'self' 'unsafe-inline' ;";
const maskCsp = (header: string) => header.replace(/'sha(?:256|384|512)-[^']+'/g, "'<hash>'").replace(/( '<hash>')+/g, " '<hash>…'");

const palette = (page: Page) => page.getByRole('dialog', { name: 'Paleta de comandos', exact: true });
const paletteInput = (page: Page) => palette(page).getByRole('combobox', { name: 'Buscar en la paleta', exact: true });
const options = (page: Page) => palette(page).getByRole('option');
const optionTexts = (page: Page) => palette(page).locator('[role=option] .palette-label').allTextContents();
const highlighted = (page: Page) => palette(page).locator('[role=option][data-highlighted] .palette-label').textContent();
const current = (page: Page) => page.locator('.reader-item[aria-current] .reader-item-title').textContent();
const rowLink = (page: Page, title: string) => page.getByRole('navigation', { name: 'Artefactos', exact: true }).getByRole('link', { name: new RegExp(`^${title}`) });
/** The visible bar controls whose tooltip names a single-key shortcut, in bar order. */
const keyTooltips = (page: Page) => page.locator('header.top-bar [title]').evaluateAll((elements) => elements.filter((element) => (element as HTMLElement).checkVisibility() && /\([a-z]\)$/.test(element.getAttribute('title')!)).map((element) => element.getAttribute('title')));
const visibleKbd = (page: Page) => page.locator('kbd').evaluateAll((elements) => elements.filter((element) => (element as HTMLElement).checkVisibility()).map((element) => element.textContent));
const fullscreenKey = async (page: Page) => {
  await page.getByRole('banner').getByRole('heading', { level: 1 }).getByRole('button').click();
  const item = page.getByRole('menu').getByRole('menuitem', { name: /^Pantalla completa/ });
  const key = [await item.getAttribute('aria-keyshortcuts'), await item.locator('kbd').textContent()];
  await page.keyboard.press('Escape');
  await page.getByRole('menu').waitFor({ state: 'hidden' });
  return key;
};
const focused = (page: Page) => page.evaluate(async () => { await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))); const element = document.activeElement; return element ? `${element.tagName.toLowerCase()}${element.hasAttribute('data-floating-ui-focus-guard') ? '[guard]' : ''}${element.getAttribute('aria-label') ? `[${element.getAttribute('aria-label')}]` : ''}${element.closest('[data-palette]') ? ' in palette' : ''}` : null; });
/** The palette marks <html> with data-palette-ready once it listens, so one ⌘K is enough. */
const paletteReady = (page: Page) => page.waitForFunction(() => document.documentElement.hasAttribute('data-palette-ready'), undefined, { timeout: 15_000 });
const openPalette = async (page: Page) => {
  await paletteReady(page);
  await page.keyboard.press('ControlOrMeta+k');
  await paletteInput(page).waitFor();
  await page.waitForFunction(() => document.activeElement?.matches('[data-palette] [role=combobox]'), undefined, { timeout: 2_000 }).catch(() => assert.fail('focus moves into the palette input'));
};
/** Every island, the palette's included, has hydrated, so the page listens for ⌘K. Pages other than read mode have no palette button. */
const hydrated = (page: Page) => page.waitForFunction(() => document.querySelectorAll('astro-island[ssr]').length === 0);
let active: Page | undefined;
const contexts: BrowserContext[] = [];
try {
  const setup = await browser.newContext();
  const login = await setup.newPage();
  await login.goto(app.dashboard);
  await login.getByRole('link', { name: 'Iniciar sesión', exact: true }).press('Enter');
  await login.getByLabel('Correo electrónico').fill('owner@example.test');
  await login.getByLabel('Contraseña').fill(app.password);
  await login.getByRole('button', { name: 'Iniciar sesión', exact: true }).press('Enter');
  await login.getByRole('region', { name: 'Lista de lectura', exact: true }).waitFor();
  const state = await setup.storageState();
  await setup.close();

  const published = await create('Guía publicada', 'Lectura');
  const pendingFirst = await create('Borrador con cambios', 'Lectura');
  const draft = await create('Notas sin publicar', 'Lectura');
  await create('Otra nota', 'Otro');
  for (const read of [published, pendingFirst]) await mcp('artifacts_publish', { requestId: randomUUID(), artifactId: read.artifactId, revisionId: read.headRevisionId, expectedPublicationVersion: 0 });
  const pending = artifactReadSchema.parse(await mcp('artifacts_update', { requestId: randomUUID(), artifactId: pendingFirst.artifactId, expectedRevisionId: pendingFirst.headRevisionId, snapshot: snapshot('Borrador con cambios', 'Contenido nuevo') }));

  const context = await browser.newContext({ storageState: state, viewport: { width: 1440, height: 900 } });
  contexts.push(context);
  const page = active = await context.newPage();
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });

  const csp: Record<string, string> = {};
  for (const [label, path] of [['read', '/?project=Lectura'], ['detail', `/artifacts/${draft.artifactId}`]] as const) {
    const header = (await page.goto(`${app.dashboard}${path}`))!.headers()['content-security-policy']!;
    csp[label] = header;
    assert.equal(maskCsp(header), parentCsp, `${label}: the CSP keeps the parent's directives and sources; only script hashes differ`);
  }
  await json('csp.json', csp);
  checks.push('the CSP of read mode and detail keeps the parent branch directives and sources, with script-src-attr none; only the script hashes differ');

  await page.goto(`${app.dashboard}/?project=Lectura`);
  await hydrated(page);
  const rows = await page.locator('.reader-item-title').allTextContents();
  assert.equal(await current(page), rows[0], 'read mode starts on the first row');
  assert.equal(rows[0], 'Borrador con cambios', 'the most recently changed artifact comes first');
  assert.deepEqual(await keyTooltips(page), ['Contraer a riel (l)', 'Cambiar de proyecto (g)', 'Siguiente (j)', 'Pantalla completa (f)', 'Publicar rev. 2 (p)', 'Cambiar a tema claro (t)'], 'read mode names the keys that work on it in tooltips, with j on Siguiente and p for a pending selection');
  assert.deepEqual(await fullscreenKey(page), ['F', 'f'], 'the ⋯ menu shows f beside Pantalla completa');
  const trigger = page.locator('#reader-list').getByRole('button', { name: /^Buscar artefactos/ });
  const mac = process.platform === 'darwin';
  assert.equal(await trigger.locator('kbd').textContent(), mac ? '⌘K' : 'Ctrl K');
  assert.equal(await trigger.getAttribute('aria-keyshortcuts'), mac ? 'Meta+K' : 'Control+K');
  checks.push('with JavaScript read mode names l, g, j, p for a pending selection, and t in the bar tooltips, f on Pantalla completa in the bar and beside it in the title menu, and shows the ⌘K trigger on Buscar artefactos atop the reading list');

  const opener = rowLink(page, 'Guía publicada');
  await opener.focus();
  await openPalette(page);
  const input = paletteInput(page);
  assert.equal(await input.getAttribute('placeholder'), 'Buscar artefactos, proyectos o acciones…');
  assert.deepEqual(await palette(page).locator('.palette-eyebrow').allTextContents(), ['Artefactos', 'Proyectos', 'Acciones']);
  assert.equal(await options(page).count(), 3 + 2 + 2, 'the palette lists the page artifacts, the workspace projects, and two actions');
  assert.deepEqual(await palette(page).locator('[role=option] .palette-label').evaluateAll((labels) => labels.slice(-2).map((label) => label.textContent)), ['Cambiar a tema claro', 'Conectar herramientas'], 'read mode offers no Abrir Modo lectura');
  assert.equal(await highlighted(page), await options(page).first().locator('.palette-label').textContent(), 'the first option starts highlighted');
  const activeId = await input.getAttribute('aria-activedescendant');
  assert(activeId, 'the input names the highlighted option through aria-activedescendant');
  assert.equal(await page.locator(`[id="${activeId}"]`).getAttribute('data-highlighted'), '');
  await input.press('ArrowDown');
  const nextId = await input.getAttribute('aria-activedescendant');
  assert.notEqual(nextId, activeId, 'ArrowDown moves the highlight');
  assert.equal(await page.locator(`[id="${nextId}"]`).getAttribute('data-highlighted'), '', 'the named option is the highlighted one');
  await input.press('ArrowUp');
  assert.equal(await input.getAttribute('aria-activedescendant'), activeId, 'ArrowUp moves it back');
  for (let step = 0; step < 6; step++) {
    await page.keyboard.press('Tab');
    assert.match((await focused(page))!, / in palette$/, `Tab ${step + 1} keeps focus inside the palette`);
    assert.equal(await page.evaluate(() => {
      const element = document.activeElement as HTMLElement;
      const box = element.getBoundingClientRect();
      const top = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
      return element.checkVisibility() && box.width > 1 && box.height > 1 && top !== null && element.contains(top);
    }), true, `Tab ${step + 1} lands on a control that shows`);
  }
  await page.keyboard.press('Shift+Tab');
  assert.match((await focused(page))!, / in palette$/, 'Shift+Tab keeps focus inside the palette');
  await page.keyboard.press('Escape');
  await palette(page).waitFor({ state: 'detached' });
  assert.equal(await opener.evaluate((element) => element === document.activeElement), true, 'Escape closes the palette and returns focus to the opener');
  await openPalette(page);
  await page.keyboard.press('ControlOrMeta+k');
  await palette(page).waitFor({ state: 'detached' });
  assert.equal(await opener.evaluate((element) => element === document.activeElement), true, 'the same chord closes it and returns focus');
  checks.push('⌘K opens the palette as a modal dialog named Paleta de comandos with focus in its combobox, read mode lists the theme toggle and Conectar herramientas without Abrir Modo lectura, aria-activedescendant follows ArrowDown and ArrowUp, Tab and Shift+Tab stay inside, and Escape or ⌘K close it and return focus to the opener');

  await openPalette(page);
  await input.fill('nota');
  assert.deepEqual(await optionTexts(page), ['Notas sin publicar', 'Buscar «nota» en todos tus artefactos'], 'the filter matches only what the page holds and always offers the full search');
  assert.deepEqual(await palette(page).locator('.palette-eyebrow').allTextContents(), ['Artefactos', 'Buscar']);
  await input.fill('lect');
  assert.deepEqual(await optionTexts(page), ['Lectura', 'Buscar «lect» en todos tus artefactos'], 'projects filter too, and read mode has no Abrir Modo lectura to match');
  assert.deepEqual(await palette(page).locator('.palette-eyebrow').allTextContents(), ['Proyectos', 'Buscar']);
  await input.fill('proyectos');
  assert.deepEqual(await optionTexts(page), ['Buscar «proyectos» en todos tus artefactos'], 'no action goes to a Proyectos page');
  await input.fill('herra');
  assert.deepEqual(await optionTexts(page), ['Conectar herramientas', 'Buscar «herra» en todos tus artefactos'], 'actions filter too');
  await input.fill('nota');
  assert.equal(await palette(page).locator('[role=option] .palette-label b').first().textContent(), 'Nota', 'the match is marked');
  await input.fill('GUIA');
  assert.deepEqual(await optionTexts(page), ['Guía publicada', 'Buscar «GUIA» en todos tus artefactos'], 'matching ignores case and accents');
  await input.fill('zzz inexistente');
  assert.deepEqual(await optionTexts(page), ['Buscar «zzz inexistente» en todos tus artefactos']);
  assert.equal(await palette(page).getByRole('status').textContent(), 'Nada en esta página coincide con «zzz inexistente».', 'an empty filter says so and keeps the full search');
  await Promise.all([page.waitForURL(`${app.dashboard}/?q=zzz+inexistente`), input.press('Enter')]);
  await page.getByRole('link', { name: 'Quitar la búsqueda «zzz inexistente»', exact: true }).waitFor();
  assert.equal(await page.locator('.top-bar').getByRole('search').count(), 0, 'the top bar holds no search');
  checks.push('typing filters the page artifacts, projects, and actions ignoring case and accents, finds no Ir a Proyectos, marks the match, says when nothing on the page matches, and always offers Buscar «q» en todos tus artefactos, which opens the read mode GET search');

  const go = async (from: string, query: string, label: string, url: string) => {
    await record('Palette result', { from, query, label, url });
    await page.goto(`${app.dashboard}${from}`);
    await hydrated(page);
    await openPalette(page);
    await paletteInput(page).fill(query);
    await options(page).filter({ hasText: label }).first().hover();
    assert.equal(await highlighted(page), label, `hover highlights ${label}`);
    await Promise.all([page.waitForURL(`${app.dashboard}${url}`), options(page).filter({ hasText: label }).first().click()]);
  };
  await go('/?project=Lectura', 'notas', 'Notas sin publicar', `/?project=Lectura&artifact=${draft.artifactId}`);
  assert.equal(await current(page), 'Notas sin publicar', 'an artifact opens in read mode');
  await go(`/artifacts/${draft.artifactId}`, 'otro', 'Otro', '/?project=Otro');
  assert.equal(await current(page), 'Otra nota', 'a project opens its read mode list');
  await go(`/artifacts/${draft.artifactId}`, 'modo', 'Abrir Modo lectura', '/?project=Lectura');
  await page.goto(`${app.dashboard}/?project=Lectura`);
  await hydrated(page);
  await openPalette(page);
  await paletteInput(page).fill('tema');
  assert.deepEqual(await optionTexts(page), ['Cambiar a tema claro', 'Buscar «tema» en todos tus artefactos']);
  await paletteInput(page).press('Enter');
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'light');
  await openPalette(page);
  await paletteInput(page).fill('tema');
  assert.deepEqual(await optionTexts(page), ['Cambiar a tema oscuro', 'Buscar «tema» en todos tus artefactos'], 'the theme action names the theme it switches to');
  await paletteInput(page).press('Enter');
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
  await openPalette(page);
  await paletteInput(page).fill('herramientas');
  await paletteInput(page).press('Enter');
  await page.locator('#connect-tools[open] .top-bar-panel').waitFor();
  assert.equal(await page.locator('#connect-tools > summary').evaluate((element) => element === document.activeElement), true, 'Conectar herramientas opens the tools panel and focuses its bar button');
  await page.keyboard.press('Escape');
  await page.locator('#connect-tools .top-bar-panel').waitFor({ state: 'hidden' });
  await page.locator('#account > summary').press('Enter');
  await page.locator('#account[open] .top-bar-panel').waitFor();
  for (let step = 0; step < 6 && await page.evaluate(() => document.getElementById('account')!.contains(document.activeElement)); step++) await page.keyboard.press('Tab');
  await page.locator('#account .top-bar-panel').waitFor({ state: 'hidden' });
  assert.equal(await page.locator('#account').evaluate((element) => (element as HTMLDetailsElement).open), false, 'tabbing out of Mi cuenta closes it, so the next control is not under the panel');
  checks.push('each result kind goes where it says: an artifact to read mode on that artifact, a project from a detail page to its read mode list, Abrir Modo lectura from a detail page to read mode for that scope, the theme action flips the theme in place, and Conectar herramientas opens the tools panel', 'Tab out of Mi cuenta closes the panel');

  await page.goto(`${app.dashboard}/?project=Lectura`);
  await hydrated(page);
  const moved = (title: string) => page.waitForFunction((title) => document.querySelector('.reader-item[aria-current] .reader-item-title')?.textContent === title, title);
  await page.keyboard.press('j');
  await moved(rows[1]!);
  await page.keyboard.press('k');
  await moved(rows[0]!);
  await page.keyboard.press('k');
  assert.equal(await current(page), rows[0], 'k stops at the first row');
  for (const chord of ['Alt+j', 'Control+j', 'Meta+j', 'Shift+j']) {
    await page.keyboard.press(chord);
    assert.equal(await current(page), rows[0], `${chord} does not move the selection`);
  }
  await openPalette(page);
  await page.keyboard.type('j');
  assert.equal(await paletteInput(page).inputValue(), 'j', 'j goes to the palette input while the palette is open');
  await page.keyboard.press('Escape');
  await palette(page).waitFor({ state: 'detached' });
  assert.equal(await current(page), rows[0], 'j typed in the palette does not move the selection');
  checks.push('j and k move the read mode selection and stop at the first row; nothing fires with Alt, Control, Meta, or Shift, while typing in the search field, or while the palette is open');

  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  while (await current(page) !== 'Guía publicada') { const before = await current(page); await page.keyboard.press('j'); await page.waitForFunction((before) => document.querySelector('.reader-item[aria-current] .reader-item-title')?.textContent !== before, before); }
  assert.deepEqual(await keyTooltips(page), ['Contraer a riel (l)', 'Cambiar de proyecto (g)', 'Anterior (k)', 'Pantalla completa (f)', 'Cambiar a tema claro (t)'], 'the p tooltip leaves with a selection that has nothing to publish, and the last row names only k');
  assert.deepEqual(await fullscreenKey(page), ['F', 'f'], 'Pantalla completa keeps its f key on a published selection');
  await page.keyboard.press('p');
  assert.equal(await page.locator('dialog[open]').count(), 0, 'p does nothing on an artifact without pending changes');
  while (await current(page) !== 'Borrador con cambios') { const before = await current(page); await page.keyboard.press('k'); await page.waitForFunction((before) => document.querySelector('.reader-item[aria-current] .reader-item-title')?.textContent !== before, before); }
  await page.keyboard.press('p');
  const confirm = page.getByRole('dialog', { name: 'Publicar rev. 2', exact: true });
  await confirm.waitFor();
  assert.match((await confirm.textContent())!, /Borrador con cambios\. Quien abra su publicación verá la revisión 2\. Hoy ve la revisión 1\./);
  assert.equal(await confirm.getByRole('button', { name: 'Publicar rev. 2', exact: true }).evaluate((button) => button === document.activeElement), true, 'focus starts on Publicar');
  await page.keyboard.press('j');
  assert.equal(await current(page), 'Borrador con cambios', 'shortcuts do not fire while the confirmation is open');
  await page.keyboard.press('Escape');
  await confirm.waitFor({ state: 'hidden' });
  assert.equal((await publicationOf(pending.artifactId))!.revisionId, pendingFirst.headRevisionId, 'cancelling publishes nothing');
  await page.keyboard.press('p');
  await confirm.getByRole('button', { name: 'Cancelar', exact: true }).click();
  await confirm.waitFor({ state: 'hidden' });
  assert.equal((await publicationOf(pending.artifactId))!.revisionId, pendingFirst.headRevisionId, 'Cancelar publishes nothing');
  checks.push('p does nothing on an artifact without pending changes; on a pending one it opens a confirmation that names the revision, starts on Publicar, blocks other shortcuts, and Escape or Cancelar close it without publishing');

  await page.keyboard.press('f');
  await page.waitForFunction(() => document.fullscreenElement?.matches('iframe.reader-preview'));
  await page.evaluate(() => document.exitFullscreen());
  await page.waitForFunction(() => !document.fullscreenElement);
  // Leaving fullscreen hands the focus from the frame back to the page, where p is a shortcut again.
  await page.waitForFunction(() => document.activeElement?.matches('[data-menu-action="fullscreen"]'), undefined, { timeout: 2_000 }).catch(() => assert.fail('leaving fullscreen opened with f puts the focus on Pantalla completa'));
  await page.keyboard.press('p');
  await confirm.waitFor();
  await Promise.all([page.waitForURL(`${app.dashboard}/?project=Lectura&artifact=${pending.artifactId}`), page.keyboard.press('Enter')]);
  await page.locator('[data-reader-part=title] .artifact-status').filter({ hasText: 'Publicado' }).waitFor();
  assert.equal((await publicationOf(pending.artifactId))!.revisionId, pending.headRevisionId, 'confirming publishes the head revision through the publish form');
  await hydrated(page);
  const published_ = page.url();
  await page.locator('#connect-tools > summary').click();
  await page.locator('#connect-tools[open] .top-bar-panel').waitFor();
  await page.keyboard.press('Escape');
  await page.locator('#connect-tools .top-bar-panel').waitFor({ state: 'hidden' });
  await page.keyboard.press('Escape');
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  assert.equal(page.url(), published_, 'Escape closes an open panel and never leaves read mode');
  checks.push('f opens the existing fullscreen, p confirms and publishes only a pending selection and then returns to it, and Escape closes a panel without leaving read mode');

  await page.keyboard.press('t');
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'light');
  assert.equal((await context.cookies()).find(({ name }) => name === 'panel_theme')?.value, 'light', 't writes the theme cookie through the toggle');
  await page.keyboard.press('t');
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
  await page.keyboard.press('r');
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  assert.equal(page.url(), published_, 'r opens nothing');
  checks.push('t toggles the theme through the existing toggle, and r does nothing');

  const reduced = await browser.newContext({ storageState: state, viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  const moving = await browser.newContext({ storageState: state, viewport: { width: 1440, height: 900 }, reducedMotion: 'no-preference' });
  contexts.push(reduced, moving);
  const motion: Record<string, unknown> = {};
  for (const [label, target] of [['reduce', reduced], ['no-preference', moving]] as const) {
    const probe = await target.newPage();
    probe.on('pageerror', (error) => errors.push(error.message));
    await probe.goto(`${app.dashboard}/?project=Lectura`);
    await hydrated(probe);
    const document_ = await probe.locator('.reader-document').evaluate((element) => getComputedStyle(element).animationName);
    await openPalette(probe);
    const paletteAnimations = await probe.evaluate(() => [...document.querySelectorAll('.palette, .palette-backdrop')].flatMap((element) => element.getAnimations().map((animation) => (animation as CSSAnimation).animationName)).sort());
    await probe.keyboard.press('Escape');
    await palette(probe).waitFor({ state: 'detached' });
    motion[label] = { palette: paletteAnimations, readerDocument: document_ };
  }
  await json('motion.json', motion);
  assert.deepEqual(motion.reduce, { palette: [], readerDocument: 'fade' }, 'with reduced motion the palette does not animate and the document only fades');
  assert.deepEqual(motion['no-preference'], { palette: [], readerDocument: 'rise' }, 'without a preference the palette appears at once and the document rises');
  checks.push(`the palette never animates, and the reader document rises only without reduced motion: ${JSON.stringify(motion)}`);

  const phone = await browser.newContext({ storageState: state, viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  contexts.push(phone);
  await phone.addInitScript(() => document.addEventListener('transitionrun', (event) => {
    if (event.target instanceof Element && event.target.matches('.reader-list')) document.documentElement.dataset.sheetMoves = `${document.documentElement.dataset.sheetMoves ?? ''} ${event.propertyName}`.trim();
  }, true));
  const touch = active = await phone.newPage();
  touch.on('pageerror', (error) => errors.push(error.message));
  await touch.goto(`${app.dashboard}/?project=Lectura`);
  await hydrated(touch);
  // With the styles cached, a slow link hands the parser the page in chunks, as a loaded runner does, so the list is styled before the parser reaches the dock.
  const link = await phone.newCDPSession(touch);
  await link.send('Network.enable');
  await link.send('Network.emulateNetworkConditions', { offline: false, latency: 40, downloadThroughput: 200 * 1024, uploadThroughput: 200 * 1024 });
  await link.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  await touch.reload();
  await hydrated(touch);
  await link.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  await link.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  assert.equal(await touch.evaluate(() => document.documentElement.dataset.sheetMoves ?? ''), '', 'the closed list sheet is closed from the first paint and does not slide away while the page loads');
  assert.deepEqual(await visibleKbd(touch), [], 'the phone shows no keyboard hint');
  assert.equal(await touch.locator('.top-bar-walk').isVisible(), false, 'the phone bar drops the j and k walk');
  const phoneTrigger = touch.locator('#reader-list').getByRole('button', { name: /^Buscar artefactos/ });
  assert.equal(await phoneTrigger.isVisible(), false, 'the closed list sheet hides the search');
  await touch.locator('[data-reader-part=dock]').getByRole('button', { name: /^Lista/ }).tap();
  await phoneTrigger.waitFor();
  const box = (await phoneTrigger.boundingBox())!;
  assert(box.width >= 24 && box.height >= 24, `the trigger is a usable touch target: ${JSON.stringify(box)}`);
  await phoneTrigger.tap();
  await paletteInput(touch).waitFor();
  const paletteBox = (await palette(touch).boundingBox())!;
  assert(paletteBox.x >= 0 && paletteBox.x + paletteBox.width <= 390, `the palette fits the phone: ${JSON.stringify(paletteBox)}`);
  assert.equal(await touch.locator('.palette-footer').isVisible(), false, 'the phone palette drops the keyboard footer');
  await paletteInput(touch).fill('notas');
  await Promise.all([touch.waitForURL(/artifact=/), options(touch).filter({ hasText: 'Notas sin publicar' }).tap()]);
  assert.equal(new URL(touch.url()).searchParams.get('artifact'), draft.artifactId);
  await touch.screenshot({ path: join(evidence, 'phone-after-palette.png') });
  checks.push('at 390 with touch the list sheet is closed from the first paint of a page parsed in chunks, the bar shows no keyboard hint or walk, the palette opens from Buscar artefactos at the top of the Lista sheet, fits the screen without the keyboard footer, and a tapped result navigates');

  const plain = await browser.newContext({ storageState: state, viewport: { width: 1440, height: 900 }, javaScriptEnabled: false });
  contexts.push(plain);
  const noScript = active = await plain.newPage();
  await noScript.goto(`${app.dashboard}/?project=Lectura`);
  assert.deepEqual(await visibleKbd(noScript), [], 'without JavaScript no keyboard hint shows');
  assert.equal(await noScript.locator('[data-palette-open]').isVisible(), false, 'without JavaScript the palette trigger stays hidden');
  await noScript.getByRole('searchbox', { name: 'Buscar artefactos', exact: true }).fill('Notas');
  await Promise.all([noScript.waitForURL(`${app.dashboard}/?q=Notas&project=Lectura`), noScript.getByRole('searchbox', { name: 'Buscar artefactos', exact: true }).press('Enter')]);
  assert.deepEqual(await noScript.locator('.reader-item-title').allTextContents(), ['Notas sin publicar'], 'without JavaScript the search field is a working GET form');
  checks.push('without JavaScript no keyboard hint or palette trigger shows, and the search field atop the reading list submits its GET search');

  assert.deepEqual(errors, []);
  await json('result.json', { status: 'passed', browser: browser.version(), checks, errors });
  console.log(JSON.stringify({ status: 'passed', evidence, checks: checks.length }));
} catch (error) {
  if (active && !active.isClosed()) await active.screenshot({ path: join(evidence, 'failure.png'), fullPage: true }).catch(() => {});
  await json('failure.json', { status: 'failed', error: String(error), checks, errors });
  throw error;
} finally {
  for (const item of contexts) await item.close().catch(() => {});
  await browser.close();
  await app.close();
}
