import { spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

/**
 * Measures what an agent pays in tokens to read and revise three representative artifacts through the MCP tools.
 * Run it from this checkout with a checkout of the pre-Pages commit beside it:
 *   node --import tsx scripts/measure-tokens.ts --before ../pages-before
 * Each phase starts a disposable local MCP server from its own checkout (tests/helpers.ts) and records the exact tool arguments
 * the agent writes and the tool result text it receives. Tokens come from Anthropic's count_tokens endpoint when ANTHROPIC_API_KEY
 * is set, and only this synthetic content is sent; otherwise the report gives bytes and a labeled estimate.
 */

type Section = { heading: string; paragraphs: string[]; table?: { caption: string; head: string[]; rows: string[][] }; note?: { tone: 'warn' | 'ok'; text: string } };
type Report = { name: string; title: string; eyebrow: string; lede: string; stats?: [string, string][]; sections: Section[]; footer: string };
type Fixture = { name: string; title: string; document: string; page: string; old: string; new: string };
type Call = { input: unknown; result: string };
type Phase = Record<string, Record<string, Call>>;

const here = fileURLToPath(new URL('.', import.meta.url));
const repository = resolve(here, '..');
const model = 'claude-opus-5-5';
// Calibrated on spec #317's count_tokens measurement of the owner's median Document: 171 KB of base64 fonts cost about 68,000 tokens and the other 31 KB about 9,000.
const bytesPerToken = { base64: 2.5, text: 3.5 };
const base64Runs = /[A-Za-z0-9+/]{64,}={0,2}/g;

const subjects = ['el inventario de bodega', 'la migración de pagos', 'el tablero de ventas', 'la auditoría de accesos', 'el plan de capacitación', 'la renovación del sitio', 'el soporte de primer nivel', 'la integración con el banco'];
const clauses = [
  'avanzó según lo previsto durante la semana y no presentó bloqueos nuevos',
  'requiere una decisión del comité antes del cierre del trimestre',
  'redujo el tiempo de respuesta promedio en casi un tercio frente al mes anterior',
  'depende de que el proveedor entregue las credenciales de prueba a tiempo',
  'quedó documentado en la wiki del equipo con los pasos para repetirlo',
  'muestra una variación que conviene revisar con los datos de producción',
  'necesita una persona más para cumplir la fecha comprometida con el cliente',
  'se puede cerrar en cuanto el área legal apruebe el texto final',
];

function paragraph(seed: number) {
  const sentence = (offset: number) => {
    const subject = subjects[(seed + offset) % subjects.length]!;
    return subject[0]!.toUpperCase() + subject.slice(1) + ' ' + clauses[(seed * 3 + offset) % clauses.length] + ' (punto ' + (seed + 1) + '.' + (offset + 1) + ').';
  };
  return [0, 1, 2].map(sentence).join(' ');
}

function table(caption: string, size: number, seed: number) {
  const states = ['Al día', 'En riesgo', 'Atrasado', 'Cerrado'];
  return {
    caption,
    head: ['Frente', 'Responsable', 'Estado', 'Avance', 'Costo'],
    rows: Array.from({ length: size }, (_, index) => [subjects[(seed + index) % subjects.length]!, ['Ana', 'Luis', 'Marta', 'Jorge', 'Sofía'][(seed + index) % 5]!, states[(seed + index) % 4]!, String((seed * 7 + index * 13) % 100) + ' %', String(1200 + ((seed + index) * 3517) % 9000) + ' 000 COP']),
  };
}

function report(name: string, title: string, sectionCount: number, paragraphsPerSection: number, tables: number[]): Report {
  return {
    name,
    title,
    eyebrow: 'Informe semanal · Operaciones',
    lede: 'Resumen del estado de los frentes abiertos, con lo que cambió desde la semana pasada y lo que necesita una decisión.',
    ...(tables.length ? { stats: [['34', 'Frentes abiertos'], ['23', 'Al día'], ['4', 'En riesgo'], ['98,6 %', 'Pruebas en verde']] as [string, string][] } : {}),
    sections: Array.from({ length: sectionCount }, (_, index) => ({
      heading: 'Sección ' + (index + 1) + ': ' + subjects[index % subjects.length],
      paragraphs: Array.from({ length: paragraphsPerSection }, (_, offset) => paragraph(index * 10 + offset)),
      ...(tables.includes(index) ? { table: table('Frentes de la sección ' + (index + 1), 10, index) } : {}),
      ...(index % 3 === 1 ? { note: { tone: 'warn' as const, text: 'Conviene revisar ' + subjects[(index + 2) % subjects.length] + ' antes del próximo comité.' } } : {}),
    })),
    footer: 'Fuente: datos sintéticos de la medición de tokens. Diciembre de 2026.',
  };
}

const reports = [
  report('short-note', 'Nota de seguimiento', 1, 3, []),
  report('median-report', 'Informe de operaciones', 4, 3, [1]),
  report('long-report', 'Informe trimestral de operaciones', 10, 4, [1, 5]),
];

const tone = (state: string) => state === 'Al día' || state === 'Cerrado' ? 'ok' : state === 'En riesgo' ? 'warn' : 'bad';

function documentBody(input: Report) {
  const stats = input.stats ? '<section class="strip" aria-label="Resumen">' + input.stats.map(([value, label]) => '<div class="stat"><b>' + value + '</b><span>' + label + '</span></div>').join('') + '</section>\n' : '';
  const sections = input.sections.map((section) => '<section class="prose">\n<h2>' + section.heading + '</h2>\n' + section.paragraphs.map((text) => '<p>' + text + '</p>').join('\n')
    + (section.note ? '\n<div class="note warn"><b>Atención.</b><p><em>' + section.note.text + '</em></p></div>' : '')
    + (section.table ? '\n<div class="table"><table><thead><tr>' + section.table.head.map((cell, index) => '<th' + (index > 2 ? ' class="num"' : '') + '>' + cell + '</th>').join('') + '</tr></thead><tbody>\n' + section.table.rows.map((row) => '<tr>' + row.map((cell, index) => index === 2 ? '<td><span class="pill ' + tone(cell) + '">' + cell + '</span></td>' : '<td' + (index > 2 ? ' class="num"' : '') + '>' + cell + '</td>').join('') + '</tr>').join('\n') + '\n</tbody></table></div>' : '')
    + '\n</section>').join('\n');
  return '<main class="wrap">\n<header><div class="eyebrow">' + input.eyebrow + '</div><h1>' + input.title + '</h1><p class="lede">' + input.lede + '</p></header>\n' + stats + sections + '\n<footer><span>' + input.footer + '</span></footer>\n</main>';
}

function pageBody(input: Report) {
  const stats = input.stats ? '<stats>' + input.stats.map(([value, label]) => '<stat value="' + value + '">' + label + '</stat>').join('') + '</stats>\n' : '';
  const sections = input.sections.map((section) => '<section>\n<h2>' + section.heading + '</h2>\n' + section.paragraphs.map((text) => '<p>' + text + '</p>').join('\n')
    + (section.note ? '\n<note tone="warn"><p><strong>Atención.</strong> <em>' + section.note.text + '</em></p></note>' : '')
    + (section.table ? '\n<table><caption>' + section.table.caption + '</caption><thead><tr>' + section.table.head.map((cell) => '<th scope="col">' + cell + '</th>').join('') + '</tr></thead><tbody>\n' + section.table.rows.map((row) => '<tr>' + row.map((cell, index) => index === 2 ? '<td><pill tone="' + tone(cell) + '">' + cell + '</pill></td>' : '<td>' + cell + '</td>').join('') + '</tr>').join('\n') + '\n</tbody></table>' : '')
    + '\n</section>').join('\n');
  return '<header><p>' + input.eyebrow + '</p><h1>' + input.title + '</h1><p>' + input.lede + '</p></header>\n' + stats + sections + '\n<footer><p>' + input.footer + '</p></footer>';
}

function run(command: string, args: string[], cwd: string) {
  return new Promise<string>((resolvePromise, reject) => {
    const child = spawn(command, args, { cwd, stdio: ['ignore', 'pipe', 'inherit'] });
    let stdout = '';
    child.stdout.setEncoding('utf8').on('data', (chunk: string) => { stdout += chunk; });
    child.once('error', reject);
    child.once('close', (code) => code === 0 ? resolvePromise(stdout) : reject(new Error(command + ' ' + args.join(' ') + ' exited with ' + code)));
  });
}

async function buildFixtures(): Promise<Fixture[]> {
  const starter = await readFile(join(repository, 'skills/artifacts-design/templates/starter.html'), 'utf8');
  const directory = await mkdtemp(join(tmpdir(), 'artifacts-measure-'));
  try {
    return await Promise.all(reports.map(async (input) => {
      const path = join(directory, input.name + '.html');
      const head = starter.slice(0, starter.indexOf('<body>')).replace('<title>Artifact starter</title>', '<title>' + input.title + '</title>');
      await writeFile(path, head + '<body>\n' + documentBody(input) + '\n</body>\n</html>\n');
      await run(process.execPath, [join(repository, 'skills/artifacts-design/scripts/embed-fonts.mjs'), path], repository);
      const old = input.sections[0]!.paragraphs[1]!;
      return { name: input.name, title: input.title, document: await readFile(path, 'utf8'), page: pageBody(input), old, new: old.replace(' (punto', ', según el último corte (punto') };
    }));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

async function measurePhase(phase: 'before' | 'after', root: string, fixtures: Fixture[]): Promise<Phase> {
  const { fixture, grant } = await import(pathToFileURL(join(root, 'tests/helpers.ts')).href) as typeof import('../tests/helpers.ts');
  const app = await fixture({ rateLimit: false });
  try {
    const { access_token: token } = await grant(app, 'openid profile artifacts:read artifacts:write');
    const call = async (name: string, input: Record<string, unknown>): Promise<Call> => {
      const response = await fetch(app.config.resource, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: 'Bearer ' + token, 'mcp-protocol-version': '2025-11-25' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: input } }) });
      const body = await response.text();
      const message = JSON.parse(body.startsWith('event:') ? body.split('\n').find((line) => line.startsWith('data:'))!.slice(5) : body) as { result?: { isError?: boolean; content: { text: string }[] }; error?: unknown };
      if (!message.result || message.result.isError) throw new Error(name + ' failed: ' + JSON.stringify(message.error ?? message.result));
      return { input, result: message.result.content[0]!.text };
    };
    // The same replacement in reverse on the head the full edit wrote, so it costs as much to write and returns only the summary.
    const compactEdit = (artifactId: string, edited: Call, item: Fixture) => call('artifacts_edit', { requestId: randomUUID(), artifactId, expectedRevisionId: (JSON.parse(edited.result) as { headRevisionId: string }).headRevisionId, edits: [{ old: item.new, new: item.old }], response: 'compact' });
    const snapshot = (fixture: Fixture, kind: 'html' | 'page', text: string) => ({ metadata: { title: fixture.title, description: '' }, content: { kind, text }, files: [] });
    const results: Phase = {};
    for (const item of fixtures) {
      const document = await call('artifacts_create', { requestId: randomUUID(), snapshot: snapshot(item, 'html', item.document) });
      const created = JSON.parse(document.result) as { artifactId: string; headRevisionId: string };
      const read = await call('artifacts_read', { artifactId: created.artifactId });
      const steps: Record<string, Call> = { 'document.create': document, 'document.read': read };
      if (phase === 'before') {
        steps['document.update'] = await call('artifacts_update', { requestId: randomUUID(), artifactId: created.artifactId, expectedRevisionId: created.headRevisionId, snapshot: snapshot(item, 'html', item.document.replace(item.old, item.new)) });
      } else {
        steps['document.edit'] = await call('artifacts_edit', { requestId: randomUUID(), artifactId: created.artifactId, expectedRevisionId: created.headRevisionId, edits: [{ old: item.old, new: item.new }] });
        steps['document.edit.compact'] = await compactEdit(created.artifactId, steps['document.edit'], item);
        const page = await call('artifacts_create', { requestId: randomUUID(), snapshot: snapshot(item, 'page', item.page) });
        const pageCreated = JSON.parse(page.result) as { artifactId: string; headRevisionId: string };
        steps['page.create'] = page;
        steps['page.read'] = await call('artifacts_read', { artifactId: pageCreated.artifactId });
        steps['page.edit'] = await call('artifacts_edit', { requestId: randomUUID(), artifactId: pageCreated.artifactId, expectedRevisionId: pageCreated.headRevisionId, edits: [{ old: item.old, new: item.new }] });
        steps['page.edit.compact'] = await compactEdit(pageCreated.artifactId, steps['page.edit'], item);
      }
      results[item.name] = steps;
    }
    return results;
  } finally {
    await app.close();
  }
}

const counted = new Map<string, number>();
let countFailure = process.env.ANTHROPIC_API_KEY ? undefined : 'ANTHROPIC_API_KEY is not set';
async function tokens(text: string): Promise<number | undefined> {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key || countFailure) return undefined;
  const count = async (content: string) => {
    const digest = createHash('sha256').update(content).digest('hex');
    if (!counted.has(digest)) {
      const response = await fetch('https://api.anthropic.com/v1/messages/count_tokens', { method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' }, body: JSON.stringify({ model, messages: [{ role: 'user', content }] }) });
      if (!response.ok) {
        countFailure = 'count_tokens answered ' + response.status + ': ' + await response.text();
        return undefined;
      }
      counted.set(digest, ((await response.json()) as { input_tokens: number }).input_tokens);
    }
    return counted.get(digest);
  };
  // A one-character message measures the request's fixed overhead, which is not part of the text.
  const [whole, overhead] = [await count(text), await count('.')];
  return whole === undefined || overhead === undefined ? undefined : whole - overhead + 1;
}

function estimate(text: string) {
  const base64 = [...text.matchAll(base64Runs)].reduce((total, [run]) => total + run.length, 0);
  return Math.round(base64 / bytesPerToken.base64 + (Buffer.byteLength(text) - base64) / bytesPerToken.text);
}

async function measure(text: string) {
  const bytes = Buffer.byteLength(text);
  const exact = await tokens(text);
  return exact === undefined ? { bytes, estimatedTokens: estimate(text) } : { bytes, tokens: exact };
}

const { values } = parseArgs({ options: { before: { type: 'string' }, phase: { type: 'string' }, root: { type: 'string' }, fixtures: { type: 'string' }, out: { type: 'string', default: join(repository, '.test-artifacts/token-measure') } } });

if (values.phase === 'before' || values.phase === 'after') {
  const fixtures = JSON.parse(await readFile(values.fixtures!, 'utf8')) as Fixture[];
  process.stdout.write(JSON.stringify(await measurePhase(values.phase, values.root!, fixtures)));
} else {
  if (!values.before) throw new Error('Usage: node --import tsx scripts/measure-tokens.ts --before PATH_TO_A_CHECKOUT_OF_3126a5f [--out DIRECTORY]');
  const out = resolve(values.out);
  await mkdir(out, { recursive: true });
  const fixtures = await buildFixtures();
  const fixturePath = join(out, 'fixtures.json');
  await writeFile(fixturePath, JSON.stringify(fixtures));
  const script = fileURLToPath(import.meta.url);
  const phase = async (name: 'before' | 'after', root: string) => JSON.parse(await run(process.execPath, ['--import', 'tsx', script, '--phase', name, '--root', root, '--fixtures', fixturePath], root)) as Phase;
  const before = await phase('before', resolve(values.before));
  const after = await phase('after', repository);
  const results = [];
  for (const item of fixtures) {
    const steps: Record<string, { input: Awaited<ReturnType<typeof measure>>; result: Awaited<ReturnType<typeof measure>> }> = {};
    for (const [name, call] of [...Object.entries(before[item.name]!).map(([step, value]) => ['before.' + step, value] as const), ...Object.entries(after[item.name]!).map(([step, value]) => ['after.' + step, value] as const)]) {
      steps[name] = { input: await measure(JSON.stringify(call.input)), result: await measure(call.result) };
    }
    results.push({ name: item.name, documentBytes: Buffer.byteLength(item.document), pageBytes: Buffer.byteLength(item.page), steps });
  }
  const method = countFailure ? 'ESTIMATE, not counted (' + countFailure.split('\n')[0] + '): base64 runs at ' + bytesPerToken.base64 + ' bytes per token and other text at ' + bytesPerToken.text : 'count_tokens with ' + model + ', minus the overhead of a one-character message';
  await writeFile(join(out, 'results.json'), JSON.stringify({ method, measuredAt: new Date().toISOString(), results }, null, 2) + '\n');
  const amount = (value: { tokens?: number; estimatedTokens?: number }) => (value.tokens ?? value.estimatedTokens ?? 0).toLocaleString('en-US');
  const total = (step: { input: { tokens?: number; estimatedTokens?: number }; result: { tokens?: number; estimatedTokens?: number } }) => ((step.input.tokens ?? step.input.estimatedTokens ?? 0) + (step.result.tokens ?? step.result.estimatedTokens ?? 0)).toLocaleString('en-US');
  const rows = results.map(({ name, documentBytes, steps }) => {
    const s = (key: string) => steps[key]!;
    return '| ' + name + ' | ' + Math.round(documentBytes / 1024) + ' KB | ' + amount(s('before.document.read').result) + ' | ' + amount(s('after.document.read').result) + ' | ' + amount(s('after.page.read').result) + ' | ' + total(s('before.document.update')) + ' | ' + total(s('after.document.edit')) + ' | ' + total(s('after.document.edit.compact')) + ' | ' + total(s('after.page.edit')) + ' | ' + total(s('after.page.edit.compact')) + ' |';
  });
  const table = ['Tokens by ' + method + '. Read is the tool result text; an update or edit is its arguments plus its result text. A compact edit passes response: "compact", so its result is the revision summary.', '', '| Artifact | Document size | Read before (full) | Read after (lean Document) | Read after (Page) | Update before (full snapshot) | Edit after (Document) | Edit after (Document, compact) | Edit after (Page) | Edit after (Page, compact) |', '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |', ...rows].join('\n');
  await writeFile(join(out, 'results.md'), table + '\n');
  process.stdout.write(table + '\n');
}
