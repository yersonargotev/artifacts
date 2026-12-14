import assert from 'node:assert/strict';
import { execFile as execFileCallback } from 'node:child_process';
import { test } from 'node:test';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { eq } from 'drizzle-orm';
import { artifactCommand } from '../packages/db/src/schema.ts';
import { createArtifactStore } from '../packages/artifacts/src/index.ts';
import { applyEdits, editSchema, type Actor, type ArtifactRead, type Snapshot } from '../packages/contracts/src/index.ts';
import { formatMarker, parseMarkers } from '../packages/contracts/src/lean.ts';
import { canonicalJson, sha256 } from '../packages/contracts/src/serialization.ts';
import { leanSnapshot } from '../packages/contracts/src/workflow.ts';
import { createArtifactHttpClient } from '../packages/client/src/index.ts';
import { fixture, grant } from './helpers.ts';

const execFile = promisify(execFileCallback);
const fullScope = 'openid profile artifacts:read artifacts:write artifacts:publish';
const report: Snapshot = {
  metadata: { title: 'Informe', description: 'Primer borrador', custom: { tags: ['q4'] } },
  content: { kind: 'html', text: '<h1>Informe</h1><p>Ventas de Envigado</p><p>Nota</p><p>Nota</p>' },
  files: [{ path: 'data.csv', mediaType: 'text/csv', encoding: 'utf8', data: 'a,b' }],
};

async function editFixture() {
  const app = await fixture();
  const signedIn = await app.auth.api.getSession({ headers: new Headers({ cookie: app.cookie }) });
  assert(signedIn);
  const actor: Actor = { userId: app.ownerId, sessionId: signedIn.session.id, clientId: 'edit-test', scopes: ['artifacts:read', 'artifacts:write', 'artifacts:publish'] };
  return { ...app, actor, store: createArtifactStore(app.db, { access: app.config.access, publishOrigin: 'https://published.example.test' }) };
}

test('applyEdits replaces one exact match, every match with all, and applies replacements in order', () => {
  assert.deepEqual(applyEdits('<p>uno</p><p>dos</p>', [{ old: 'uno', new: 'one' }]), { ok: true, text: '<p>one</p><p>dos</p>' });
  assert.deepEqual(applyEdits('a-a-a', [{ old: 'a', new: 'b', all: true }]), { ok: true, text: 'b-b-b' });
  assert.deepEqual(applyEdits('alpha', [{ old: 'alpha', new: 'beta' }, { old: 'beta', new: 'gamma' }]), { ok: true, text: 'gamma' }, 'a later replacement sees the result of an earlier one');
  assert.deepEqual(applyEdits('aaaa', [{ old: 'aa', new: 'b', all: true }]), { ok: true, text: 'bb' }, 'matches do not overlap');
  assert.deepEqual(applyEdits('$1 and $&', [{ old: '$1', new: '$&$&' }]), { ok: true, text: '$&$& and $&' }, 'new is inserted literally');
});

test('applyEdits names the first replacement that matches nothing or more than once', () => {
  assert.deepEqual(applyEdits('one two', [{ old: 'one', new: '1' }, { old: 'three', new: '3' }]), { ok: false, index: 1, reason: 'not_found', count: 0 });
  assert.deepEqual(applyEdits('a b a', [{ old: 'a', new: 'c' }]), { ok: false, index: 0, reason: 'ambiguous', count: 2 });
  assert.deepEqual(applyEdits('a b', [{ old: 'a', new: 'c', all: true }, { old: 'a', new: 'd', all: true }]), { ok: false, index: 1, reason: 'not_found', count: 0 });
  assert.deepEqual(applyEdits('Case', [{ old: 'case', new: 'x' }]), { ok: false, index: 0, reason: 'not_found', count: 0 }, 'matching is case-sensitive');
});

test('the edit schema rejects empty or unchanged replacements, a missing change, and a mixed locator', () => {
  const base = { requestId: 'schema-edit', artifactId: 'artifact-one', expectedRevisionId: 'revision-one' };
  assert.deepEqual(editSchema.parse({ ...base, metadata: { title: 'Only title' } }), { ...base, edits: [], metadata: { title: 'Only title' } });
  for (const [input, message] of [
    [{ ...base, edits: [{ old: '', new: 'x' }] }, /old must not be empty/],
    [{ ...base, edits: [{ old: 'x', new: 'x' }] }, /new must differ from old/],
    [{ ...base, edits: [] }, /at least one edit, a metadata change or a direction/],
    [{ ...base, project: 'Wiki', edits: [{ old: 'a', new: 'b' }] }, /exactly one of artifactId or slug/],
    [{ ...base, edits: [{ old: 'a', new: 'b' }], snapshot: report }, /Unrecognized key/],
  ] as const) assert.throws(() => editSchema.parse(input), message);
});

test('an edit writes the next revision with the receipt, history, and search of an update', async () => {
  const app = await editFixture();
  try {
    const created = await app.store.create(app.actor, { requestId: randomUUID(), snapshot: report, project: 'Informes', slug: 'ventas' });
    const input = { requestId: randomUUID(), project: 'informes', slug: 'ventas', expectedRevisionId: created.headRevisionId, edits: [{ old: 'Envigado', new: 'Sabaneta' }, { old: 'Nota', new: 'Anexo', all: true }], metadata: { description: 'Segundo borrador' } };
    const edited = await app.store.edit(app.actor, input);
    assert.equal(edited.artifactId, created.artifactId);
    assert.deepEqual([edited.revision.sequence, edited.revision.parentRevisionId, edited.revision.authorClientId], [2, created.headRevisionId, 'edit-test']);
    assert.deepEqual(edited.revision.snapshot, { ...report, metadata: { ...report.metadata, description: 'Segundo borrador' }, content: { kind: 'html', text: '<h1>Informe</h1><p>Ventas de Sabaneta</p><p>Anexo</p><p>Anexo</p>' } });
    assert.equal(edited.revision.sha256, await sha256(canonicalJson(edited.revision.snapshot)));
    assert.deepEqual((await app.store.search(app.actor, { query: 'sabaneta' })).items.map(({ artifactId }) => artifactId), [created.artifactId]);
    assert.deepEqual((await app.store.search(app.actor, { query: 'envigado' })).items, []);
    assert.deepEqual(await app.store.edit(app.actor, input), edited, 'an exact retry returns the original result');
    const next = await app.store.edit(app.actor, { requestId: randomUUID(), artifactId: created.artifactId, expectedRevisionId: edited.headRevisionId, edits: [{ old: 'Informe</h1>', new: 'Informe final</h1>' }] });
    assert.equal(next.revision.snapshot.metadata.description, 'Segundo borrador');
    assert.deepEqual(await app.store.edit(app.actor, input), edited, 'a retry after the head moved still returns the original result');
    await assert.rejects(app.store.edit(app.actor, { ...input, metadata: { description: 'Otro' } }), { code: 'request_conflict' });
    assert.deepEqual((await app.store.history(app.actor, { artifactId: created.artifactId })).items.map(({ sequence }) => sequence), [3, 2, 1]);
  } finally { await app.close(); }
});

test('a failed replacement or a stale head writes nothing and leaves the request ID usable', async () => {
  const app = await editFixture();
  try {
    const created = await app.store.create(app.actor, { requestId: randomUUID(), snapshot: report });
    const { artifactId } = created;
    const requestId = randomUUID();
    const edits = [{ old: 'Envigado', new: 'Sabaneta' }, { old: 'Nota', new: 'Anexo' }];
    await assert.rejects(app.store.edit(app.actor, { requestId, artifactId, expectedRevisionId: created.headRevisionId, edits }), { code: 'edit_mismatch', message: 'Edit 1 matched 2 times; add context to old or set all', details: { editIndex: 1, reason: 'ambiguous', count: 2 } });
    await assert.rejects(app.store.edit(app.actor, { requestId, artifactId, expectedRevisionId: created.headRevisionId, edits: [{ old: 'Medellín', new: 'Bello' }] }), { code: 'edit_mismatch', message: 'Edit 0 matched nothing', details: { editIndex: 0, reason: 'not_found', count: 0 } });
    assert.deepEqual(await app.store.read(app.actor, { artifactId }), created, 'the replacement before the failing one was not written');
    assert.deepEqual((await app.store.search(app.actor, { query: 'sabaneta' })).items, []);
    assert.deepEqual(await app.db.select().from(artifactCommand).where(eq(artifactCommand.requestId, requestId)), []);
    const fixed = await app.store.edit(app.actor, { requestId, artifactId, expectedRevisionId: created.headRevisionId, edits: [edits[0]!, { ...edits[1]!, all: true }] });
    assert.equal(fixed.revision.sequence, 2);
    const stale = { requestId: randomUUID(), artifactId, expectedRevisionId: created.headRevisionId };
    await assert.rejects(app.store.edit(app.actor, { ...stale, edits: [{ old: 'Sabaneta', new: 'Itagüí' }] }), { code: 'conflict', details: { currentRevisionId: fixed.headRevisionId } });
    await assert.rejects(app.store.edit(app.actor, { ...stale, edits: [{ old: 'Medellín', new: 'Bello' }] }), { code: 'conflict' }, 'a stale head is reported before the replacements run');
    await assert.rejects(app.store.edit(app.actor, { requestId: randomUUID(), slug: 'missing', expectedRevisionId: fixed.headRevisionId, edits }), { code: 'not_found' });
    await assert.rejects(app.store.edit(app.actor, { requestId: randomUUID(), artifactId, expectedRevisionId: fixed.headRevisionId, edits: [{ old: '<h1>Informe</h1>', new: 'é'.repeat(600_000) }] }), { name: 'ZodError', message: /1 MiB/ });
    assert.equal((await app.store.read(app.actor, { artifactId })).headRevisionId, fixed.headRevisionId);
  } finally { await app.close(); }
});

test('an edit changes a Document with embedded fonts without sending their bytes', async () => {
  const app = await fixture({ transport: 'rest' });
  try {
    const token = (await grant(app, fullScope)).access_token;
    const font = randomBytes(150_000).toString('base64');
    const attachment = randomBytes(40_000).toString('base64');
    const document: Snapshot = {
      metadata: { title: 'Informe con fuentes', description: '' },
      content: { kind: 'html', text: `<!doctype html><style>@font-face{font-family:Body;src:url(data:font/woff2;base64,${font}) format('woff2')}</style><p>Borrador del informe</p>` },
      files: [{ path: 'fonts/display.woff2', mediaType: 'font/woff2', encoding: 'base64', data: attachment }],
    };
    const bodies: string[] = [];
    const client = createArtifactHttpClient({ resource: app.config.resource, accessToken: token, fetch: async (url, init) => {
      if (typeof init?.body === 'string') bodies.push(init.body);
      return fetch(url, init);
    } });
    const created = await client.create({ requestId: randomUUID(), snapshot: document, response: 'compact' });
    bodies.length = 0;
    const edited = await client.edit({ requestId: randomUUID(), artifactId: created.artifactId, expectedRevisionId: created.headRevisionId, edits: [{ old: 'Borrador del informe', new: 'Informe final' }], response: 'compact' });
    assert.equal(bodies.length, 1);
    assert.ok(Buffer.byteLength(bodies[0]!) < 512, `the edit request carried ${Buffer.byteLength(bodies[0]!)} bytes`);
    assert.equal(bodies[0]!.includes(font.slice(0, 64)) || bodies[0]!.includes(attachment.slice(0, 64)), false);
    const head = await client.read({ artifactId: created.artifactId, response: 'full' });
    assert.equal(head.headRevisionId, edited.headRevisionId);
    assert.deepEqual(head.revision.snapshot, { ...document, content: { kind: 'html', text: document.content.text.replace('Borrador del informe', 'Informe final') } });
  } finally { await app.close(); }
});

type ToolResult<T> = { structuredContent: T; isError?: boolean };

const mcpTool = (resource: string, token: string) => async <T>(name: string, input: unknown): Promise<ToolResult<T>> => {
  const response = await fetch(resource, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: `Bearer ${token}`, 'mcp-protocol-version': '2025-11-25' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: input } }) });
  assert.equal(response.status, 200);
  const body = await response.text();
  return JSON.parse(body.startsWith('event:') ? body.split('\n').find((line) => line.startsWith('data:'))!.slice(5) : body).result;
};

type Written = { artifactId: string; headRevisionId: string; revision: { id: string; parentRevisionId: string | null } };
type Surface = { create(): Promise<Written>; edit(artifactId: string, head: string): Promise<Written>; update(artifactId: string, head: string): Promise<Written>; head(artifactId: string): Promise<string> };

test('a compact edit or update answers with the new head revision and no content over MCP, the REST client and the CLI', async () => {
  const edits = [{ old: 'Envigado', new: 'Sabaneta' }];
  const replaced: Snapshot = { ...report, content: { kind: 'html', text: '<h1>Informe</h1><p>Ventas de Itagüí</p>' } };
  for (const transport of ['mcp', 'rest'] as const) {
    const app = await fixture({ transport });
    const directory = await mkdtemp(join(tmpdir(), 'artifacts-compact-'));
    try {
      const token = (await grant(app, fullScope)).access_token;
      const surfaces: Record<string, Surface> = {};
      if (transport === 'mcp') {
        const tool = async (name: string, input: Record<string, unknown>) => (await mcpTool(app.config.resource, token)<Written>(name, input)).structuredContent;
        surfaces.mcp = {
          create: () => tool('artifacts_create', { requestId: randomUUID(), snapshot: report }),
          edit: (artifactId, head) => tool('artifacts_edit', { requestId: randomUUID(), artifactId, expectedRevisionId: head, edits, response: 'compact' }),
          update: (artifactId, head) => tool('artifacts_update', { requestId: randomUUID(), artifactId, expectedRevisionId: head, snapshot: replaced, response: 'compact' }),
          head: async (artifactId) => (await tool('artifacts_read', { artifactId, response: 'compact' })).headRevisionId,
        };
      } else {
        const client = createArtifactHttpClient({ resource: app.config.resource, accessToken: token });
        const head = async (artifactId: string) => (await client.read({ artifactId, response: 'compact' })).headRevisionId;
        surfaces.client = {
          create: () => client.create({ requestId: randomUUID(), snapshot: report }),
          edit: (artifactId, expectedRevisionId) => client.edit({ requestId: randomUUID(), artifactId, expectedRevisionId, edits, response: 'compact' }),
          update: (artifactId, expectedRevisionId) => client.update({ requestId: randomUUID(), artifactId, expectedRevisionId, snapshot: replaced, response: 'compact' }),
          head,
        };
        const env = { ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('ARTIFACTS_'))), ARTIFACTS_SERVER: app.config.resource, ARTIFACTS_STATE_DIR: join(directory, 'state'), ARTIFACTS_ACCESS_TOKEN: token };
        const files = { report: join(directory, 'report.json'), replaced: join(directory, 'replaced.json'), edits: join(directory, 'edits.json') };
        await Promise.all([writeFile(files.report, JSON.stringify(report)), writeFile(files.replaced, JSON.stringify(replaced)), writeFile(files.edits, JSON.stringify({ edits }))]);
        const cli = async (...args: string[]) => JSON.parse((await execFile(process.execPath, ['--import', 'tsx', fileURLToPath(new URL('../apps/cli/src/index.ts', import.meta.url)), ...args], { env })).stdout);
        surfaces.cli = {
          create: () => cli('create', '--snapshot', files.report),
          edit: (artifactId, expected) => cli('edit', artifactId, '--edits', files.edits, '--expected-revision', expected, '--response', 'compact'),
          update: (artifactId, expected) => cli('update', artifactId, '--snapshot', files.replaced, '--expected-revision', expected, '--response', 'compact'),
          head,
        };
      }
      for (const [name, surface] of Object.entries(surfaces)) {
        const created = await surface.create();
        let parent = created.headRevisionId;
        for (const step of ['edit', 'update'] as const) {
          const result = await surface[step](created.artifactId, parent);
          assert.equal(result.revision.parentRevisionId, parent, `${name} ${step}`);
          assert.equal(result.headRevisionId, result.revision.id, `a compact ${name} ${step} names the revision it wrote as the head`);
          assert.equal(await surface.head(created.artifactId), result.headRevisionId, `${name} ${step} wrote the head it reports`);
          assert.doesNotMatch(JSON.stringify(result), /Sabaneta|Itagüí/, `a compact ${name} ${step} carries no content`);
          parent = result.headRevisionId;
        }
      }
    } finally {
      await app.close();
      await rm(directory, { recursive: true, force: true });
    }
  }
});

test('the MCP tool edits by slug and reports a failed replacement and an invalid result as tool errors', async () => {
  const app = await editFixture();
  try {
    const token = (await grant(app, fullScope)).access_token;
    const tool = mcpTool(app.config.resource, token);
    const created = (await tool<ArtifactRead>('artifacts_create', { requestId: randomUUID(), snapshot: report, slug: 'ventas' })).structuredContent;
    const edited = await tool<{ revision: { sequence: number; content: { utf8Bytes: number } } }>('artifacts_edit', { requestId: randomUUID(), slug: 'ventas', expectedRevisionId: created.headRevisionId, edits: [{ old: 'Envigado', new: 'Sabaneta' }], response: 'compact' });
    assert.equal(edited.isError, undefined);
    assert.equal(edited.structuredContent.revision.sequence, 2);
    assert.doesNotMatch(JSON.stringify(edited), /Sabaneta/, 'a compact result carries no content');
    const head = (await app.store.read(app.actor, { artifactId: created.artifactId })).headRevisionId;
    const stale = await tool('artifacts_edit', { requestId: randomUUID(), artifactId: created.artifactId, expectedRevisionId: created.headRevisionId, edits: [{ old: 'Nota', new: 'Anexo' }] });
    assert.deepEqual([stale.isError, stale.structuredContent], [true, { error: 'conflict', message: 'Artifact head changed', currentRevisionId: head }]);
    const ambiguous = await tool('artifacts_edit', { requestId: randomUUID(), artifactId: created.artifactId, expectedRevisionId: head, edits: [{ old: 'Nota', new: 'Anexo' }] });
    assert.deepEqual([ambiguous.isError, ambiguous.structuredContent], [true, { error: 'edit_mismatch', message: 'Edit 0 matched 2 times; add context to old or set all', editIndex: 0, reason: 'ambiguous', count: 2 }]);
    const oversized = await tool<{ error: string; issues: { message: string }[] }>('artifacts_edit', { requestId: randomUUID(), artifactId: created.artifactId, expectedRevisionId: head, edits: [{ old: 'Informe</h1>', new: 'é'.repeat(600_000) }] });
    assert.equal(oversized.isError, true);
    assert.equal(oversized.structuredContent.error, 'invalid_input');
    assert.match(oversized.structuredContent.issues[0]!.message, /1 MiB/);
    assert.equal((await app.store.read(app.actor, { artifactId: created.artifactId })).headRevisionId, head);
  } finally { await app.close(); }
});

const logo = `data:image/png;base64,${randomBytes(3_000).toString('base64')}`;
const illustrated: Snapshot = {
  metadata: { title: 'Informe ilustrado', description: '' },
  content: { kind: 'html', text: `<h1>Informe</h1><img src="${logo}" alt="Logo"><p>Pie</p>` },
  files: [],
};

function leanMarker(snapshot: Snapshot): string {
  const [marker] = parseMarkers(leanSnapshot(snapshot).content.text);
  assert(marker);
  return marker.marker;
}

test('an edit matches and keeps the markers of a lean read and stores the full bytes', async () => {
  const app = await editFixture();
  try {
    const created = await app.store.create(app.actor, { requestId: randomUUID(), snapshot: illustrated });
    const marker = leanMarker(created.revision.snapshot);
    const edited = await app.store.edit(app.actor, { requestId: randomUUID(), artifactId: created.artifactId, expectedRevisionId: created.headRevisionId, edits: [
      { old: `<img src="${marker}" alt="Logo">`, new: `<img src="${marker}" alt="Logo de la empresa">` },
      { old: '<p>Pie</p>', new: `<p>Pie</p><img src="${marker}" alt="Sello">` },
    ] });
    assert.equal(edited.revision.snapshot.content.text, `<h1>Informe</h1><img src="${logo}" alt="Logo de la empresa"><p>Pie</p><img src="${logo}" alt="Sello">`);
    assert.equal((await app.store.read(app.actor, { artifactId: created.artifactId })).revision.snapshot.content.text, edited.revision.snapshot.content.text);
    await assert.rejects(app.store.edit(app.actor, { requestId: randomUUID(), artifactId: created.artifactId, expectedRevisionId: edited.headRevisionId, edits: [{ old: logo, new: 'data:,' }] }), { code: 'edit_mismatch', details: { editIndex: 0, reason: 'not_found', count: 0 } }, 'replacements see the lean text, not the elided bytes');
  } finally { await app.close(); }
});

test('an edit whose new text carries an unknown marker fails with unresolved_elision and writes nothing', async () => {
  const app = await editFixture();
  try {
    const created = await app.store.create(app.actor, { requestId: randomUUID(), snapshot: illustrated });
    const requestId = randomUUID();
    const unknown = formatMarker('0'.repeat(64), 2048);
    await assert.rejects(app.store.edit(app.actor, { requestId, artifactId: created.artifactId, expectedRevisionId: created.headRevisionId, edits: [{ old: '<p>Pie</p>', new: `<img src="${unknown}">` }] }), { code: 'unresolved_elision', details: { marker: unknown, path: 'content.text' } });
    assert.deepEqual(await app.store.read(app.actor, { artifactId: created.artifactId }), created);
    assert.deepEqual(await app.db.select().from(artifactCommand).where(eq(artifactCommand.requestId, requestId)), []);
  } finally { await app.close(); }
});

test('a batch edit restores the markers of a lean read and an unknown marker fails the whole batch', async () => {
  const app = await editFixture();
  try {
    const created = await app.store.create(app.actor, { requestId: randomUUID(), snapshot: illustrated });
    const marker = leanMarker(created.revision.snapshot);
    const unknown = formatMarker('f'.repeat(64), 4096);
    const failed = { requestId: randomUUID(), operations: [
      { op: 'create' as const, snapshot: report },
      { op: 'edit' as const, artifactId: created.artifactId, expectedRevisionId: created.headRevisionId, edits: [{ old: '<p>Pie</p>', new: `<img src="${unknown}">` }] },
    ] };
    await assert.rejects(app.store.batch(app.actor, failed), { code: 'unresolved_elision', details: { index: 1, marker: unknown, path: 'content.text' } });
    assert.deepEqual((await app.store.list(app.actor, {})).items.map(({ artifactId }) => artifactId), [created.artifactId]);
    const { results } = await app.store.batch(app.actor, { requestId: randomUUID(), operations: [
      { op: 'edit', artifactId: created.artifactId, expectedRevisionId: created.headRevisionId, edits: [{ old: `<img src="${marker}" alt="Logo">`, new: `<img src="${marker}" alt="Logo de la empresa">` }] },
      { op: 'edit', artifactId: created.artifactId, edits: [{ old: '<p>Pie</p>', new: `<p>Pie</p><img src="${marker}" alt="Sello">` }] },
    ] });
    const head = await app.store.read(app.actor, { artifactId: created.artifactId });
    assert.equal(head.headRevisionId, results[1]!.revisionId);
    assert.equal(head.revision.snapshot.content.text, `<h1>Informe</h1><img src="${logo}" alt="Logo de la empresa"><p>Pie</p><img src="${logo}" alt="Sello">`);
  } finally { await app.close(); }
});
