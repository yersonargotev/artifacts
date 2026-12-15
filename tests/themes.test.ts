import assert from 'node:assert/strict';
import { execFile as execFileCallback } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { strFromU8, unzipSync } from 'fflate';
import { createArtifactStore } from '../packages/artifacts/src/index.ts';
import { composite } from '../packages/artifacts/src/page/palette.ts';
import { palette, renderPage, specimenDirections, themePalette } from '../packages/artifacts/src/page/index.ts';
import { scaledHeadingRules } from '../packages/artifacts/src/page/design.ts';
import { pairings } from '../packages/artifacts/src/page/themes.ts';
import { markdownDocument } from '../packages/artifacts/src/panel/markdown.ts';
import { createArtifactHttpClient } from '../packages/client/src/index.ts';
import { accents, catppuccinAccents, pageThemes, shapes, snapshotSchema, themeNames, themeSchema, type Actor, type Direction, type Snapshot } from '../packages/contracts/src/index.ts';
import { restBase } from '../packages/contracts/src/http.ts';
import { publicationContent } from '../apps/publication/src/document.ts';
import { previewResponse } from '../apps/dashboard/src/preview.ts';
import { fixture, grant, storeHead } from './helpers.ts';

const execFile = promisify(execFileCallback);
const fullScope = 'openid profile offline_access artifacts:read artifacts:write artifacts:publish';
const legacy: Direction = { ground: 'warm', accent: 'olive', type: 'book', shape: 'hairline' };
const page = (text: string): Snapshot => ({ metadata: { title: 'Informe', description: '' }, content: { kind: 'page', text }, files: [] });
const markdown = (text: string): Snapshot => ({ metadata: { title: 'Notas', description: '' }, content: { kind: 'markdown', text }, files: [] });
const facesIn = (document: string) => new Set([...document.matchAll(/@font-face\{font-family:"([^"]+)"/g)].map(([, family]) => family));

function ratio(first: string, second: string) {
  const luminance = (hex: string) => {
    const [red, green, blue] = [1, 3, 5].map((start) => Number.parseInt(hex.slice(start, start + 2), 16) / 255).map((value) => value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
    return 0.2126 * red! + 0.7152 * green! + 0.0722 * blue!;
  };
  const [lighter, darker] = [luminance(first), luminance(second)].sort((left, right) => right - left);
  return (lighter! + 0.05) / (darker! + 0.05);
}

/** The Catppuccin look in both appearances: Latte base and blue in light, Mocha base and blue in dark, set in Inter and JetBrains Mono only. */
function assertCatppuccin(document: string, label: string) {
  for (const value of ['--page:#eff1f5;', '--accent:#1e66f5;', '--page:#1e1e2e;', '--accent:#89b4fa;', '--f-body:Inter,', '--f-mono:"JetBrains Mono"', '--text-md:14px']) assert.ok(document.includes(value), `${label} carries ${value}`);
  assert.deepEqual(facesIn(document), new Set(['Inter', 'JetBrains Mono']), `${label} inlines only Inter and JetBrains Mono`);
}

async function storeFixture(options: Parameters<typeof fixture>[0] = {}) {
  const app = await fixture(options);
  const signedIn = await app.auth.api.getSession({ headers: new Headers({ cookie: app.cookie }) });
  assert(signedIn);
  const actor: Actor = { userId: app.ownerId, sessionId: signedIn.session.id, clientId: 'themes-test', scopes: ['artifacts:read', 'artifacts:write'] };
  return { ...app, actor, store: createArtifactStore(app.db, { access: app.config.access, publishOrigin: 'https://published.example.test' }) };
}

test('every theme and each of its accents keeps text at 4.5:1 and interface marks at 3:1, in light and in dark, solid fills included', () => {
  const failures: string[] = [];
  for (const { name, accents } of pageThemes) {
    for (const accent of accents) {
      for (const appearance of ['light', 'dark'] as const) {
        const colors = themePalette(name, accent, appearance);
        const check = (foreground: string, background: string, minimum: number, label: string) => {
          const measured = ratio(foreground, background);
          if (measured < minimum) failures.push(`${name} ${accent} ${appearance}: ${label} is ${measured.toFixed(2)}:1`);
        };
        for (const background of ['page', 'surface', 'sunken'] as const) {
          for (const text of ['fg', 'muted', 'accent-ink', 'ok-ink', 'warn-ink', 'bad-ink'] as const) check(colors[text], colors[background], 4.5, `${text} on ${background}`);
          for (const mark of ['accent', 'ok', 'warn', 'bad', 'line-strong'] as const) check(colors[mark], colors[background], 3, `${mark} on ${background}`);
          for (const text of ['fg', 'muted'] as const) check(colors[text], composite(colors['neutral-soft'], colors[background]), 4.5, `${text} on neutral-soft over ${background}`);
        }
        for (const tone of ['accent', 'ok', 'warn', 'bad'] as const) {
          for (const text of ['fg', 'muted', `${tone}-ink`] as const) check(colors[text], colors[`${tone}-soft`], 4.5, `${text} on ${tone}-soft`);
        }
        check(colors['on-accent'], colors['accent-ink'], 4.5, 'on-accent on accent-ink');
        for (const tone of ['accent', 'ok', 'warn', 'bad', 'neutral'] as const) {
          check(colors['on-solid'], colors[`${tone}-solid`], 4.5, `on-solid on ${tone}-solid`);
          // In dark a solid fill stays a dark fill under light text; in light it is the tone's ink under the page color, as before.
          if (appearance === 'dark') { if (ratio(colors[`${tone}-solid`], '#000000') >= ratio(colors['on-solid'], '#000000')) failures.push(`${name} ${accent} dark: ${tone}-solid is not darker than its text`); }
          else if (colors[`${tone}-solid`] !== (tone === 'neutral' ? colors.fg : colors[`${tone}-ink`]) || colors['on-solid'] !== colors.page) failures.push(`${name} ${accent} light: the ${tone} solid fill is not the tone's ink under the page color`);
        }
        const subtle = [...(['page', 'surface', 'sunken'] as const).map((background) => [`neutral-soft over ${background}`, composite(colors['neutral-soft'], colors[background])] as const), ...(['accent', 'ok', 'warn', 'bad'] as const).map((tone) => [`${tone}-soft`, colors[`${tone}-soft`]] as const)];
        for (const [name, surface] of subtle) {
          for (const ring of ['muted', 'accent-ink', 'ok-ink', 'warn-ink', 'bad-ink'] as const) check(colors[ring], surface, 3, `the ${ring} ring of a pill on its page fill against a subtle ${name} surface`);        }
        check(colors['on-band'], colors.band, 4.5, 'on-band on band');
        check(colors['on-band-muted'], colors.band, 4.5, 'on-band-muted on band');
      }
    }
  }
  assert.deepEqual(failures, []);
  for (const { name, accents } of pageThemes) assert.equal(new Set(accents.map((accent) => themePalette(name, accent, 'light').accent)).size, accents.length, `every ${name} accent has its own color`);
});

test('the theme contract lists each theme with its accents and shapes, and names the valid values when one is wrong', () => {
  assert.deepEqual(themeNames, ['catppuccin', 'editorial', 'technical', 'modern', 'bold', 'elegant']);
  assert.deepEqual(pageThemes, [
    { name: 'catppuccin', accents: catppuccinAccents, shapes, accent: 'blue', shape: 'bordered' },
    { name: 'editorial', accents, shapes, accent: 'copper', shape: 'soft' },
    { name: 'technical', accents, shapes, accent: 'ink', shape: 'hairline' },
    { name: 'modern', accents, shapes, accent: 'teal', shape: 'filled' },
    { name: 'bold', accents, shapes, accent: 'indigo', shape: 'bordered' },
    { name: 'elegant', accents, shapes, accent: 'magenta', shape: 'soft' },
  ]);
  assert.deepEqual(themeSchema.parse({ name: 'catppuccin', accent: 'mauve', shape: 'soft' }), { name: 'catppuccin', accent: 'mauve', shape: 'soft' });
  assert.deepEqual(themeSchema.parse({ name: 'editorial', accent: 'olive', shape: 'block' }), { name: 'editorial', accent: 'olive', shape: 'block' });
  const issue = (input: unknown) => themeSchema.safeParse(input).error?.issues.map(({ message }) => message) ?? [];
  assert.deepEqual(issue({ name: 'catppuccin', accent: 'cyan' }), [`Use an accent: ${catppuccinAccents.join(', ')}`], 'a Catppuccin accent error lists only the Catppuccin accents');
  assert.deepEqual(issue({ name: 'technical', accent: 'mauve' }), [`Use an accent: ${accents.join(', ')}`], 'an alternative theme accent error lists only its own accents');
  assert.deepEqual(issue({ name: 'catppuccin', shape: 'round' }), [`Use a shape: ${shapes.join(', ')}`]);
  assert.deepEqual(issue({ name: 'dracula' }), ['Use a theme name: catppuccin, editorial, technical, modern, bold, elegant']);
});

test('a page or Markdown without a theme or a direction renders Catppuccin, and a theme sets its accent and shape', () => {
  for (const snapshot of [page('<h1>Notas</h1><p>Texto <code>x</code></p>'), markdown('# Notas\n\nTexto `x`')]) {
    const served = publicationContent(snapshot, false, 'render').document;
    assertCatppuccin(served, snapshot.content.kind);
    assert.equal(served, publicationContent({ ...snapshot, content: { ...snapshot.content, theme: { name: 'catppuccin' } } }, false, 'render').document, `a ${snapshot.content.kind} without a theme renders as the default theme`);
  }
  const plain = renderPage(page('<h1>Uno</h1>'));
  const styled = renderPage({ ...page('<h1>Uno</h1>'), content: { kind: 'page', text: '<h1>Uno</h1>', theme: { name: 'catppuccin', accent: 'mauve', shape: 'soft' } } });
  assert.ok(styled.includes('--accent:#8839ef;') && styled.includes('--radius:12px;') && plain.includes('--radius:8px;'), 'mauve takes the Latte mauve and soft the large radius');
  assert.ok(plain.includes('h1{font-size:var(--text-2xl)') && !plain.includes(scaledHeadingRules), 'headings follow the panel scale');
});

test('each alternative theme renders its ground and accent, its type pairing on the panel scale and its shape, in a page and in Markdown', () => {
  const starts = { editorial: ['warm', 'literary', 'Fraunces', 'Literata', '18px'], technical: ['white', 'technical', 'Geist Mono', 'Geist', '0px'], modern: ['tinted', 'modern', 'Space Grotesk', 'Inter', '10px'], bold: ['band', 'editorial', 'Newsreader', 'Public Sans', '6px'], elegant: ['white', 'elegant', 'Instrument Serif', 'Inter', '18px'] } as const;
  for (const { name, accent } of pageThemes.filter((entry) => entry.name !== 'catppuccin')) {
    const [ground, pairing, display, body, radius] = starts[name as keyof typeof starts];
    const colors = { light: palette({ ground, accent }, 'light'), dark: palette({ ground, accent }, 'dark') };
    for (const document of [renderPage({ ...page('<header><h1>Uno</h1></header>'), content: { kind: 'page', text: '<header><h1>Uno</h1></header>', theme: { name } } }), markdownDocument({ text: '# Uno', theme: { name } }, [])]) {
      for (const value of [`--page:${colors.light.page};`, `--accent:${colors.light.accent};`, `--page:${colors.dark.page};`, `--accent-ink:${colors.dark['accent-ink']};`, `--radius:${radius};`, '--text-md:14px', 'h1{font-size:var(--text-2xl)']) assert.ok(document.includes(value), `${name} carries ${value}`);
      assert.ok(facesIn(document).has(display) && facesIn(document).has(body), `${name} inlines ${display} and ${body}`);
      assert.equal(document.includes('border-image:conic-gradient(var(--band)'), name === 'bold', `only bold draws the band behind the opening element`);
      assert.ok(document.includes(`--display-scale:${pairings[pairing].scale};`) && document.includes(scaledHeadingRules), `${name} scales its headings as its pairing does`);
    }
  }
});

test('a create without a theme over MCP, REST and the CLI stores Catppuccin, served in the panel, the publication and the export', async () => {
  const app = await storeFixture({ transport: 'combined' });
  const directory = await mkdtemp(join(tmpdir(), 'artifacts-themes-'));
  try {
    const token = (await grant(app, fullScope)).access_token;
    const snapshot = page('<h1>Gastos</h1><p>Resumen con <code>código</code>.</p>');
    const mcp = await fetch(app.config.resource, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: `Bearer ${token}`, 'mcp-protocol-version': '2025-11-25' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'artifacts_create', arguments: { requestId: randomUUID(), snapshot } } }) });
    const mcpBody = await mcp.text();
    const viaMcp = JSON.parse(mcpBody.startsWith('event:') ? mcpBody.split('\n').find((line) => line.startsWith('data:'))!.slice(5) : mcpBody).result.structuredContent;
    const viaRest = await createArtifactHttpClient({ resource: app.config.resource, accessToken: token }).create({ requestId: randomUUID(), snapshot });
    const file = join(directory, 'page.json');
    await writeFile(file, JSON.stringify(snapshot));
    const env = { ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('ARTIFACTS_'))), ARTIFACTS_SERVER: app.config.resource, ARTIFACTS_STATE_DIR: join(directory, 'state'), ARTIFACTS_ACCESS_TOKEN: token };
    const viaCli = JSON.parse((await execFile(process.execPath, ['--import', 'tsx', fileURLToPath(new URL('../apps/cli/src/index.ts', import.meta.url)), 'create', '--snapshot', file], { env })).stdout);
    for (const [surface, created] of Object.entries({ mcp: viaMcp, rest: viaRest, cli: viaCli })) {
      const read = await app.store.read(app.actor, { artifactId: created.artifactId });
      assert.deepEqual(read.revision.snapshot.content, { kind: 'page', text: snapshot.content.text, theme: { name: 'catppuccin' } }, `${surface} stores the default theme`);
      assertCatppuccin(publicationContent(read.revision.snapshot, false, 'render').document, `${surface} publication`);
      assertCatppuccin(await previewResponse({ artifactId: read.artifactId, revision: read.revision, links: null }, null, 'dark').text(), `${surface} panel`);
      const archive = unzipSync(Buffer.from((await app.store.export(app.actor, { artifactId: read.artifactId, revisionId: read.headRevisionId })).base64, 'base64'));
      assertCatppuccin(strFromU8(archive['index.html']!), `${surface} export`);
      assert.deepEqual(JSON.parse(strFromU8(archive['artifact.json']!)).content.theme, { name: 'catppuccin' }, `${surface} export records the theme`);
    }
  } finally {
    await app.close();
    await rm(directory, { recursive: true, force: true });
  }
});

test('a write without a theme keeps the head\'s theme or stored direction, and a theme replaces either', async () => {
  const app = await storeFixture();
  try {
    const mauve = { name: 'catppuccin', accent: 'mauve' } as const;
    const created = await app.store.create(app.actor, { requestId: randomUUID(), snapshot: { ...page('<h1>Uno</h1>'), content: { kind: 'page', text: '<h1>Uno</h1>', theme: mauve } } });
    const target = { artifactId: created.artifactId };
    const updated = await app.store.update(app.actor, { ...target, requestId: randomUUID(), expectedRevisionId: created.headRevisionId, snapshot: page('<h1>Dos</h1>') });
    assert.deepEqual(updated.revision.snapshot.content.theme, mauve, 'an update without a theme keeps the head\'s');
    const edited = await app.store.edit(app.actor, { ...target, requestId: randomUUID(), expectedRevisionId: updated.headRevisionId, edits: [{ old: 'Dos', new: 'Tres' }] });
    assert.deepEqual(edited.revision.snapshot.content.theme, mauve, 'an edit of the text keeps the theme');

    const legacyId = await storeHead(app, created.artifactId, edited.revision, { ...page('<h1>Tres</h1>'), content: { kind: 'page', text: '<h1>Tres</h1>', direction: legacy } });
    const kept = await app.store.update(app.actor, { ...target, requestId: randomUUID(), expectedRevisionId: legacyId, snapshot: page('<h1>Cuatro</h1>') });
    assert.deepEqual(kept.revision.snapshot.content, { kind: 'page', text: '<h1>Cuatro</h1>', direction: legacy }, 'an update without a theme keeps a stored direction');
    const keptByEdit = await app.store.edit(app.actor, { ...target, requestId: randomUUID(), expectedRevisionId: kept.headRevisionId, edits: [{ old: 'Cuatro', new: 'Cinco' }] });
    assert.deepEqual(keptByEdit.revision.snapshot.content.direction, legacy, 'an edit without a theme keeps a stored direction');
    await app.store.batch(app.actor, { requestId: randomUUID(), operations: [{ op: 'update', artifactId: created.artifactId, expectedRevisionId: keptByEdit.headRevisionId, snapshot: page('<h1>Seis</h1>') }] });
    const batched = await app.store.read(app.actor, target);
    assert.deepEqual(batched.revision.snapshot.content.direction, legacy, 'a batch update without a theme keeps a stored direction');

    const restyled = await app.store.edit(app.actor, { ...target, requestId: randomUUID(), expectedRevisionId: batched.headRevisionId, theme: { name: 'catppuccin' } });
    assert.deepEqual([restyled.revision.sequence, restyled.revision.snapshot.content], [8, { kind: 'page', text: '<h1>Seis</h1>', theme: { name: 'catppuccin' } }], 'an edit with only a theme writes a revision and drops the direction');
    await app.store.batch(app.actor, { requestId: randomUUID(), operations: [{ op: 'edit', artifactId: created.artifactId, expectedRevisionId: restyled.headRevisionId, theme: { name: 'catppuccin', shape: 'block' } }] });
    assert.deepEqual((await app.store.read(app.actor, target)).revision.snapshot.content.theme, { name: 'catppuccin', shape: 'block' }, 'a batch edit changes the theme');
  } finally { await app.close(); }
});

test('a Document turned into a page or Markdown gets the default theme, a Document rejects one, and a head with neither keeps neither', async () => {
  const app = await storeFixture();
  try {
    const html: Snapshot = { metadata: { title: 'Documento', description: '' }, content: { kind: 'html', text: '<p>Hola</p>' }, files: [] };
    await assert.rejects(app.store.create(app.actor, { requestId: randomUUID(), snapshot: { ...html, content: { ...html.content, theme: { name: 'catppuccin' } } } }), { name: 'ZodError', message: /only a page or Markdown takes a theme/ });
    const created = await app.store.create(app.actor, { requestId: randomUUID(), snapshot: html });
    assert.equal(created.revision.snapshot.content.theme, undefined);
    await assert.rejects(app.store.edit(app.actor, { requestId: randomUUID(), artifactId: created.artifactId, expectedRevisionId: created.headRevisionId, theme: { name: 'catppuccin' } }), { name: 'ZodError', message: /only a page or Markdown takes a theme/ });
    const converted = await app.store.update(app.actor, { requestId: randomUUID(), artifactId: created.artifactId, expectedRevisionId: created.headRevisionId, snapshot: markdown('# Ahora Markdown') });
    assert.deepEqual(converted.revision.snapshot.content.theme, { name: 'catppuccin' });

    const bare = markdown('# Antes');
    const bareId = await storeHead(app, created.artifactId, converted.revision, bare);
    const updated = await app.store.update(app.actor, { requestId: randomUUID(), artifactId: created.artifactId, expectedRevisionId: bareId, snapshot: markdown('# Después') });
    assert.deepEqual(updated.revision.snapshot, markdown('# Después'), 'a head written before directions passes on no look');
    assertCatppuccin(markdownDocument(updated.revision.snapshot.content, []), 'a Markdown with neither');
  } finally { await app.close(); }
});

test('a write that sends direction fails with invalid_input naming theme over the store, REST, MCP and the CLI, and writes nothing', async () => {
  const app = await storeFixture({ transport: 'combined' });
  const directory = await mkdtemp(join(tmpdir(), 'artifacts-direction-'));
  try {
    const token = (await grant(app, fullScope)).access_token;
    const created = await app.store.create(app.actor, { requestId: randomUUID(), snapshot: page('<h1>Uno</h1>') });
    const { artifactId, headRevisionId } = created;
    const directed = { ...page('<h1>Dos</h1>'), content: { kind: 'page' as const, text: '<h1>Dos</h1>', direction: legacy } };
    const commands = {
      create: { requestId: randomUUID(), snapshot: directed },
      update: { requestId: randomUUID(), artifactId, expectedRevisionId: headRevisionId, snapshot: directed },
      edit: { requestId: randomUUID(), artifactId, expectedRevisionId: headRevisionId, direction: legacy },
      batch: { requestId: randomUUID(), operations: [{ op: 'create' as const, snapshot: directed }, { op: 'update' as const, artifactId, expectedRevisionId: headRevisionId, snapshot: directed }, { op: 'edit' as const, artifactId, expectedRevisionId: headRevisionId, direction: legacy }] },
    };
    const namesTheme = (messages: string[], label: string) => assert.ok(messages.some((message) => /direction is a legacy read format.*use theme \{ name, accent\?, shape\? \}/.test(message)), `${label}: ${messages.join(' | ')}`);
    const storeWrites = {
      create: () => app.store.create(app.actor, commands.create),
      update: () => app.store.update(app.actor, commands.update),
      edit: () => app.store.edit(app.actor, commands.edit),
      batch: () => app.store.batch(app.actor, commands.batch),
    };
    for (const [name, write] of Object.entries(storeWrites)) {
      await assert.rejects(write(), (error: unknown) => {
        assert.ok(error instanceof Error && error.name === 'ZodError' && 'issues' in error && Array.isArray(error.issues), `store ${name} fails validation`);
        namesTheme(error.issues.map(({ message }: { message: string }) => message), `store ${name}`);
        return true;
      });
    }
    const rest = restBase(app.config.resource);
    const routes = { create: ['POST', '/artifacts'], update: ['PUT', `/artifacts/${artifactId}`], edit: ['POST', '/edit'], batch: ['POST', '/batch'] } as const;
    for (const [name, [method, path]] of Object.entries(routes) as [keyof typeof commands, readonly [string, string]][]) {
      const response = await fetch(`${rest}${path}`, { method, headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify({ ...commands[name], requestId: randomUUID() }) });
      const body = await response.json() as { error: string | { code: string }; issues?: { message: string }[]; details?: { issues: { message: string }[] } };
      assert.equal(response.status, 400, `REST ${name}`);
      assert.equal(typeof body.error === 'string' ? body.error : body.error.code, 'invalid_input', `REST ${name}`);
      namesTheme(JSON.stringify(body).match(/direction is a legacy read format[^"]*/g) ?? [], `REST ${name}`);
    }
    for (const name of Object.keys(commands) as (keyof typeof commands)[]) {
      const response = await fetch(app.config.resource, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: `Bearer ${token}`, 'mcp-protocol-version': '2025-11-25' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: `artifacts_${name}`, arguments: { ...commands[name], requestId: randomUUID() } } }) });
      const text = await response.text();
      const { result } = JSON.parse(text.startsWith('event:') ? text.split('\n').find((line) => line.startsWith('data:'))!.slice(5) : text) as { result: { isError?: boolean; content: { text: string }[] } };
      assert.equal(result.isError, true, `MCP ${name} answers an input error`);
      assert.match(result.content[0]!.text, /^Input validation error: /, `MCP ${name} rejects the input before it reaches the store`);
      namesTheme(result.content[0]!.text.split(/, (?=operations|snapshot|direction)/), `MCP ${name}`);
    }
    const env = { ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('ARTIFACTS_'))), ARTIFACTS_SERVER: app.config.resource, ARTIFACTS_STATE_DIR: join(directory, 'state'), ARTIFACTS_ACCESS_TOKEN: token };
    const files = { snapshot: join(directory, 'snapshot.json'), edits: join(directory, 'edits.json') };
    await Promise.all([writeFile(files.snapshot, JSON.stringify(directed)), writeFile(files.edits, JSON.stringify({ direction: legacy }))]);
    for (const args of [['create', '--snapshot', files.snapshot], ['update', artifactId, '--snapshot', files.snapshot, '--expected-revision', headRevisionId], ['edit', artifactId, '--edits', files.edits, '--expected-revision', headRevisionId]]) {
      const failure = await execFile(process.execPath, ['--import', 'tsx', fileURLToPath(new URL('../apps/cli/src/index.ts', import.meta.url)), ...args], { env }).then(() => undefined, (error: { stderr: string }) => error);
      assert.ok(failure, `CLI ${args[0]} fails`);
      const { error } = JSON.parse(failure.stderr.trim().split('\n').findLast((line) => line.startsWith('{"error":'))!) as { error: { code: string; details: { issues: { message: string }[] } } };
      assert.equal(error.code, 'invalid_input', `CLI ${args[0]}`);
      namesTheme(error.details.issues.map(({ message }) => message), `CLI ${args[0]}`);
    }
    const head = await app.store.read(app.actor, { artifactId });
    assert.equal(head.headRevisionId, headRevisionId, 'no write moved the head');
    assert.deepEqual((await app.store.list(app.actor, {})).items.map((item) => item.artifactId), [artifactId], 'no write created an artifact');
  } finally {
    await app.close();
    await rm(directory, { recursive: true, force: true });
  }
});

test('a stored snapshot takes a theme or a direction, not both', () => {
  const both = { ...page('<p>Uno</p>'), content: { kind: 'page', text: '<p>Uno</p>', theme: { name: 'catppuccin' }, direction: specimenDirections[0] } };
  assert.ok(snapshotSchema.safeParse(both).error?.issues.some(({ message }) => message === 'A snapshot takes a theme or a direction, not both'));
});

test('artifacts themes prints the theme list offline', async () => {
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('ARTIFACTS_')));
  const { stdout } = await execFile(process.execPath, ['--import', 'tsx', fileURLToPath(new URL('../apps/cli/src/index.ts', import.meta.url)), 'themes', '--state-dir', join(tmpdir(), randomUUID())], { env });
  assert.deepEqual(JSON.parse(stdout), { themes: pageThemes });
});

test('MCP describes each theme with its accents and shapes, and takes theme instead of direction', async () => {
  const app = await fixture();
  try {
    const token = (await grant(app, fullScope)).access_token;
    const response = await fetch(app.config.resource, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: `Bearer ${token}`, 'mcp-protocol-version': '2025-11-25' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }) });
    const body = await response.text();
    const { tools } = JSON.parse(body.startsWith('event:') ? body.split('\n').find((line) => line.startsWith('data:'))!.slice(5) : body).result as { tools: { name: string; description: string; inputSchema: { properties: Record<string, unknown> } }[] };
    const tool = (name: string) => tools.find((candidate) => candidate.name === name)!;
    for (const name of ['artifacts_create', 'artifacts_update', 'artifacts_edit']) {
      for (const theme of pageThemes) assert.ok(tool(name).description.includes(`${theme.name}, with accent ${theme.accents.join('|')} (default ${theme.accent}) and shape ${theme.shapes.join('|')} (default ${theme.shape})`), `${name} lists ${theme.name} with its accents and shapes`);
      assert.match(tool(name).description, /direction[^.]*fails with invalid_input[^.]*theme/, `${name} says a direction write fails and names theme`);
    }
    assert.match(tool('artifacts_create').description, /default catppuccin, unless the user asks for another/);
    assert.match(tool('artifacts_batch').description, /edits, metadata, and theme/);
    assert.ok('theme' in tool('artifacts_edit').inputSchema.properties);
  } finally { await app.close(); }
});
