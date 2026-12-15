import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { createArtifactStore } from '../packages/artifacts/src/index.ts';
import { leanSnapshotSchema, snapshotBytes, type Actor, type ArtifactRead, type LeanSnapshot, type Snapshot } from '../packages/contracts/src/index.ts';
import { restBase } from '../packages/contracts/src/http.ts';
import { dataUris, elisionThreshold, formatMarker, parseMarkers } from '../packages/contracts/src/lean.ts';
import { canonicalJson, sha256Hex } from '../packages/contracts/src/serialization.ts';
import { leanSnapshot, type LeanArtifactRead } from '../packages/contracts/src/workflow.ts';
import { designSnapshot, fixture, grant } from './helpers.ts';

const fullScope = 'openid profile offline_access artifacts:read artifacts:write artifacts:publish';
const pixel = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const picture = `data:image/png;base64,${randomBytes(28_000).toString('base64')}`;

async function fontDocument(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'artifacts-lean-'));
  try {
    const path = join(directory, 'page.html');
    const starter = await readFile(new URL('../skills/artifacts-design/templates/starter.html', import.meta.url), 'utf8');
    const prose = Array.from({ length: 30 }, (_, index) => `<p>Paragraph ${index + 1} explains one finding of the measured week with <em>an emphasized phrase</em> and a figure of ${index * 7} percent.</p>`).join('\n');
    await writeFile(path, starter.replace('</main>', `${prose}\n<img alt="Chart" src="${picture}">\n<img alt="Dot" src="${pixel}">\n</main>`));
    await promisify(execFile)(process.execPath, [fileURLToPath(new URL('../skills/artifacts-design/scripts/embed-fonts.mjs', import.meta.url)), path]);
    return await readFile(path, 'utf8');
  } finally { await rm(directory, { recursive: true, force: true }); }
}

async function documentSnapshot(): Promise<Snapshot> {
  return {
    metadata: { title: 'Weekly report', description: 'A document with embedded fonts', custom: { owner: 'research' } },
    content: { kind: 'html', text: await fontDocument() },
    files: [
      { path: 'data/table.csv', mediaType: 'text/csv', encoding: 'utf8', data: 'week,value\n1,10\n2,12\n' },
      { path: 'images/cover.bin', mediaType: 'application/octet-stream', encoding: 'base64', data: randomBytes(12_000).toString('base64') },
    ],
  };
}

async function storeFixture() {
  const app = await fixture({ transport: 'combined' });
  const signedIn = await app.auth.api.getSession({ headers: new Headers({ cookie: app.cookie }) });
  assert(signedIn);
  const actor: Actor = { userId: app.ownerId, sessionId: signedIn.session.id, clientId: 'lean-test', scopes: ['artifacts:read', 'artifacts:write', 'artifacts:publish'] };
  const token = (await grant(app, fullScope)).access_token;
  const store = createArtifactStore(app.db, { access: app.config.access, publishOrigin: 'https://published.example.test' });
  async function mcp<T>(name: string, input: unknown): Promise<T> {
    const response = await fetch(app.config.resource, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: `Bearer ${token}`, 'mcp-protocol-version': '2025-11-25' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: input } }) });
    const body = await response.text();
    return JSON.parse(body.startsWith('event:') ? body.split('\n').find((line) => line.startsWith('data:'))!.slice(5) : body).result.structuredContent as T;
  }
  const rest = (path: string, method = 'GET', body?: unknown) => fetch(`${restBase(app.config.resource)}${path}`, { method, headers: { authorization: `Bearer ${token}`, ...(body === undefined ? {} : { 'content-type': 'application/json' }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  return { ...app, actor, store, mcp, rest };
}

const kilobytes = (value: unknown) => Math.round(Buffer.byteLength(JSON.stringify(value)) / 102.4) / 10;

test('a lean snapshot marks each data: URI above 1 KB and elides attachments, and counts the bytes it stands for', async () => {
  const snapshot = await documentSnapshot();
  const lean = leanSnapshot(snapshot);
  const markers = parseMarkers(lean.content.text);
  const elided = dataUris(snapshot.content.text).filter((uri) => Buffer.byteLength(uri) > elisionThreshold);
  assert.equal(markers.length, elided.length);
  assert.ok(markers.length >= 4, 'three font faces and the picture become markers');
  assert.deepEqual(markers.map(({ marker }) => marker), elided.map((uri) => formatMarker(sha256Hex(uri), Buffer.byteLength(uri))));
  assert.ok(lean.content.text.includes(pixel), 'a data: URI of 1 KB or less stays inline');
  assert.doesNotMatch(lean.content.text, /font\/woff2;base64/);
  assert.deepEqual(lean.files, [
    { path: 'data/table.csv', mediaType: 'text/csv', encoding: 'utf8', sha256: sha256Hex(snapshot.files[0]!.data), size: 21 },
    { path: 'images/cover.bin', mediaType: 'application/octet-stream', encoding: 'base64', sha256: sha256Hex(Buffer.from(snapshot.files[1]!.data, 'base64')), size: 12_000 },
  ]);
  assert.deepEqual(leanSnapshotSchema.parse(lean), lean);
  assert.equal(snapshotBytes(lean), snapshotBytes(snapshot));
});

test('a lean design keeps its boards as text with markers and elides its other files', () => {
  const design = designSnapshot(2);
  const font = `data:font/woff2;base64,${randomBytes(2000).toString('base64')}`;
  const snapshot: Snapshot = { ...design, files: [...design.files.map((file) => ({ ...file, data: file.data.replace('</h1>', `</h1><style>@font-face{src:url(${font})}</style>`) })), { path: 'notes.txt', mediaType: 'text/plain', encoding: 'utf8', data: 'Board notes' }] };
  const lean = leanSnapshot(snapshot);
  const boards = lean.files.filter((file) => file.path.startsWith('boards/'));
  assert.equal(boards.length, 2);
  for (const board of boards) {
    assert('data' in board);
    assert.ok(board.data.includes(formatMarker(sha256Hex(font), font.length)));
  }
  assert.equal('data' in lean.files.at(-1)!, false);
  assert.deepEqual(leanSnapshotSchema.parse(lean), lean);
});

test('reads default to lean in MCP and REST, full returns every stored byte, and the median document shrinks', async () => {
  const app = await storeFixture();
  try {
    const snapshot = await documentSnapshot();
    const created = await app.mcp<LeanArtifactRead>('artifacts_create', { requestId: randomUUID(), snapshot });
    assert.deepEqual(created.revision.snapshot, leanSnapshot(snapshot));
    const full = await app.mcp<ArtifactRead>('artifacts_read', { artifactId: created.artifactId, response: 'full' });
    assert.deepEqual(full.revision.snapshot, snapshot);
    assert.deepEqual(full, await app.store.read(app.actor, { artifactId: created.artifactId }));
    const lean = await app.mcp<LeanArtifactRead>('artifacts_read', { artifactId: created.artifactId });
    assert.deepEqual(lean, { ...full, revision: { ...full.revision, snapshot: leanSnapshot(snapshot) } });
    assert.deepEqual(await (await app.rest(`/artifacts/${created.artifactId}`)).json(), lean);
    assert.deepEqual(await (await app.rest(`/artifacts/${created.artifactId}?response=lean`)).json(), lean);
    assert.deepEqual(await (await app.rest(`/artifacts/${created.artifactId}?response=full`)).json(), full);
    const history = await app.mcp<{ items: LeanArtifactRead['revision'][] }>('artifacts_history', { artifactId: created.artifactId });
    assert.deepEqual(history.items, [lean.revision]);
    const sizes = { full: kilobytes(full), lean: kilobytes(lean) };
    console.log(`lean read measurement: full ${sizes.full} KB, lean ${sizes.lean} KB`);
    assert.ok(sizes.full >= 190, `the fixture is a median-size document (${sizes.full} KB)`);
    assert.ok(sizes.lean <= 30, `a lean read stays within 30 KB (${sizes.lean} KB)`);
  } finally { await app.close(); }
});

test('an update that sends the lean read back with new text keeps every data: URI and attachment byte', async () => {
  const app = await storeFixture();
  try {
    const snapshot = await documentSnapshot();
    const created = await app.store.create(app.actor, { requestId: randomUUID(), snapshot });
    const lean = await app.mcp<LeanArtifactRead>('artifacts_read', { artifactId: created.artifactId });
    const edited: LeanSnapshot = { ...lean.revision.snapshot, content: { ...lean.revision.snapshot.content, text: lean.revision.snapshot.content.text.replace('Paragraph 1 ', 'Paragraph one ') } };
    const updated = await app.mcp<LeanArtifactRead>('artifacts_update', { requestId: randomUUID(), artifactId: created.artifactId, expectedRevisionId: lean.revision.id, snapshot: edited });
    assert.deepEqual(updated.revision.snapshot, edited);
    const saved = (await app.store.read(app.actor, { artifactId: created.artifactId })).revision;
    assert.equal(saved.parentRevisionId, created.revision.id);
    assert.equal(saved.snapshot.content.text, snapshot.content.text.replace('Paragraph 1 ', 'Paragraph one '));
    assert.deepEqual(dataUris(saved.snapshot.content.text), dataUris(snapshot.content.text));
    assert.deepEqual(saved.snapshot.files, snapshot.files);
    assert.equal(saved.sha256, sha256Hex(canonicalJson(saved.snapshot)));

    const response = await app.rest(`/artifacts/${created.artifactId}`, 'PUT', { requestId: randomUUID(), artifactId: created.artifactId, expectedRevisionId: saved.id, snapshot: { ...edited, metadata: { ...edited.metadata, title: 'Renamed report' } }, response: 'compact' });
    assert.equal(response.status, 200);
    const renamed = (await app.store.read(app.actor, { artifactId: created.artifactId })).revision;
    assert.deepEqual({ ...renamed.snapshot, metadata: { ...renamed.snapshot.metadata, title: 'Weekly report' } }, saved.snapshot);
  } finally { await app.close(); }
});

test('an unknown marker or SHA-256 fails the whole write with unresolved_elision and writes nothing', async () => {
  const app = await storeFixture();
  try {
    const snapshot = await documentSnapshot();
    const created = await app.store.create(app.actor, { requestId: randomUUID(), snapshot });
    const lean = leanSnapshot(snapshot);
    const stranger = formatMarker('f'.repeat(64), 4096);
    const withStranger: LeanSnapshot = { ...lean, content: { ...lean.content, text: lean.content.text.replace('</main>', `<img src="${stranger}"></main>`) } };
    const wrongFile: LeanSnapshot = { ...lean, files: [lean.files[0]!, { ...lean.files[1]!, sha256: 'e'.repeat(64) } as LeanSnapshot['files'][number]] };
    const wrongSize = parseMarkers(lean.content.text)[0]!;
    const resized: LeanSnapshot = { ...lean, content: { ...lean.content, text: lean.content.text.replace(wrongSize.marker, formatMarker(wrongSize.sha256, wrongSize.size + 1)) } };
    const update = (body: LeanSnapshot) => ({ requestId: randomUUID(), artifactId: created.artifactId, expectedRevisionId: created.revision.id, snapshot: body });

    const mcpFailure = await app.mcp<{ error: string; marker: string; path: string }>('artifacts_update', update(withStranger));
    assert.deepEqual([mcpFailure.error, mcpFailure.marker, mcpFailure.path], ['unresolved_elision', stranger, 'content.text']);
    const restFailure = await app.rest(`/artifacts/${created.artifactId}`, 'PUT', update(wrongFile));
    assert.equal(restFailure.status, 422);
    assert.deepEqual((await restFailure.json() as { error: { code: string; details: unknown } }).error, { code: 'unresolved_elision', message: `File images/cover.bin names SHA-256 ${'e'.repeat(64)} with base64 encoding and 12000 bytes, which matches no file in revision ${created.revision.id}`, details: { path: 'files/images/cover.bin', sha256: 'e'.repeat(64) } });
    await assert.rejects(app.store.update(app.actor, update(resized)), { code: 'unresolved_elision', details: { marker: formatMarker(wrongSize.sha256, wrongSize.size + 1), path: 'content.text' } });
    await assert.rejects(app.store.create(app.actor, { requestId: randomUUID(), snapshot: lean }), (error: Error & { code?: string }) => error.code === 'unresolved_elision' && /a create, which has no previous revision/.test(error.message));
    await assert.rejects(app.store.batch(app.actor, { requestId: randomUUID(), operations: [
      { op: 'update', artifactId: created.artifactId, expectedRevisionId: created.revision.id, snapshot: { ...lean, metadata: { ...lean.metadata, title: 'Batch title' } } },
      { op: 'update', artifactId: created.artifactId, snapshot: withStranger },
    ] }), { code: 'unresolved_elision', details: { index: 1, marker: stranger, path: 'content.text' } });
    await assert.rejects(app.store.batch(app.actor, { requestId: randomUUID(), operations: [{ op: 'create', snapshot: lean }] }), (error: Error & { code?: string; details?: { index?: number } }) => error.code === 'unresolved_elision' && error.details?.index === 0);

    const history = await app.store.history(app.actor, { artifactId: created.artifactId });
    assert.deepEqual(history.items.map((item) => item.id), [created.revision.id]);
    assert.equal((await app.store.list(app.actor, {})).items.length, 1);
  } finally { await app.close(); }
});

test('a batch restores each update from the head before it, including a head written earlier in the batch', async () => {
  const app = await storeFixture();
  try {
    const snapshot = await documentSnapshot();
    const created = await app.store.create(app.actor, { requestId: randomUUID(), snapshot });
    const lean = leanSnapshot(snapshot);
    const { results } = await app.store.batch(app.actor, { requestId: randomUUID(), operations: [
      { op: 'update', artifactId: created.artifactId, expectedRevisionId: created.revision.id, snapshot: { ...lean, metadata: { ...lean.metadata, title: 'First pass' } } },
      { op: 'update', artifactId: created.artifactId, snapshot: { ...lean, metadata: { ...lean.metadata, title: 'Second pass' } } },
      { op: 'create', snapshot: { ...snapshot, metadata: { ...snapshot.metadata, title: 'Copy' } } },
    ] });
    const head = await app.store.read(app.actor, { artifactId: created.artifactId });
    assert.equal(head.revision.id, results[1]!.revisionId);
    assert.deepEqual(head.revision.snapshot, { ...snapshot, metadata: { ...snapshot.metadata, title: 'Second pass' } });
    assert.equal((await app.store.read(app.actor, { artifactId: results[2]!.artifactId })).revision.snapshot.content.text, snapshot.content.text);
  } finally { await app.close(); }
});
