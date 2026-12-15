import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { createArtifactStore } from '../packages/artifacts/src/index.ts';
import type { Actor, ArtifactRead } from '../packages/contracts/src/index.ts';
import { chosenTheme, lookLabel, parseThemeForm, submitTheme, themeView, type ThemeCommand } from '../apps/dashboard/src/theme-picker.ts';
import { fixture } from './helpers.ts';

type Content = ArtifactRead['revision']['snapshot']['content'];

const origin = 'https://panel.example.test';
const form = (fields: [string, string][]) => new Request(`${origin}/artifacts/a/theme`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(fields) });

async function setup() {
  const app = await fixture();
  const signedIn = await app.auth.api.getSession({ headers: new Headers({ cookie: app.cookie }) });
  assert(signedIn);
  const actor: Actor = { userId: app.ownerId, sessionId: signedIn.session.id, clientId: 'panel-theme-picker-test', scopes: ['artifacts:read', 'artifacts:write', 'artifacts:publish'] };
  const store = createArtifactStore(app.db, { access: { ownerEmail: 'owner@example.test', allowGuests: false }, publishOrigin: 'https://published.example.test' });
  const created = await store.create(actor, { requestId: randomUUID(), snapshot: { metadata: { title: 'Guía', description: 'Una guía con un adjunto.' }, content: { kind: 'markdown', text: '# Guía\n\nCuerpo.\n' }, files: [{ path: 'notes.txt', mediaType: 'text/plain', encoding: 'utf8', data: 'Adjunto.\n' }] } });
  const choose = (expectedRevisionId: string, axis: ThemeCommand['choice']['axis'], value: string, requestId = randomUUID()) => submitTheme(store, actor, created.artifactId, { requestId, expectedRevisionId, choice: { axis, value }, returnPath: '/' });
  const revisions = async () => (await store.history(actor, { artifactId: created.artifactId })).items.length;
  return { app, actor, store, created, choose, revisions };
}

test('a theme, an accent and a shape each write one revision that changes only the theme', async () => {
  const { app, actor, store, created, choose } = await setup();
  try {
    const steps: [ThemeCommand['choice']['axis'], string, object][] = [
      ['theme', 'editorial', { name: 'editorial' }],
      ['accent', 'teal', { name: 'editorial', accent: 'teal' }],
      ['shape', 'block', { name: 'editorial', accent: 'teal', shape: 'block' }],
      ['theme', 'catppuccin', { name: 'catppuccin' }],
    ];
    let previous: ArtifactRead = await store.read(actor, { artifactId: created.artifactId, response: 'full' });
    assert.deepEqual(previous.revision.snapshot.content.theme, { name: 'catppuccin' });
    for (const [axis, value, theme] of steps) {
      assert.deepEqual(await choose(previous.revision.id, axis, value), { kind: 'saved' }, `${axis} ${value} saves`);
      const next = await store.read(actor, { artifactId: created.artifactId, response: 'full' });
      assert.equal(next.revision.sequence, previous.revision.sequence + 1, `${axis} ${value} writes one revision`);
      const { theme: written, ...content } = next.revision.snapshot.content;
      const { theme: _, ...before } = previous.revision.snapshot.content;
      assert.deepEqual(written, theme, `${axis} ${value} writes ${JSON.stringify(theme)}`);
      assert.deepEqual([next.revision.snapshot.metadata, content, next.revision.snapshot.files], [previous.revision.snapshot.metadata, before, previous.revision.snapshot.files], `${axis} ${value} keeps the metadata, the text and the files`);
      previous = next;
    }
  } finally { await app.close(); }
});

test('the current value, a stale head and an invalid choice write nothing', async (t) => {
  t.mock.method(console, 'error', () => {});
  const { app, store, actor, created, choose, revisions } = await setup();
  try {
    assert.deepEqual(await choose(created.headRevisionId, 'theme', 'catppuccin'), { kind: 'unchanged' });
    assert.deepEqual(await choose(created.headRevisionId, 'accent', 'blue'), { kind: 'unchanged' }, 'the default accent is the current one');
    assert.deepEqual(await choose(created.headRevisionId, 'accent', 'copper'), { kind: 'invalid' }, 'Catppuccin takes only its own accents');
    assert.equal(await revisions(), 1);
    assert.deepEqual(await choose(created.headRevisionId, 'theme', 'modern'), { kind: 'saved' });
    assert.deepEqual(await choose(created.headRevisionId, 'theme', 'bold'), { kind: 'conflict' }, 'a choice made on the old head conflicts');
    assert.equal(await revisions(), 2);
    assert.deepEqual((await store.read(actor, { artifactId: created.artifactId })).revision.snapshot.content.theme, { name: 'modern' });
    const failing = { read: store.read, edit: async () => { throw new Error('the database is gone'); } };
    const head = await store.read(actor, { artifactId: created.artifactId });
    assert.deepEqual(await submitTheme(failing, actor, created.artifactId, { requestId: randomUUID(), expectedRevisionId: head.revision.id, choice: { axis: 'theme', value: 'bold' }, returnPath: '/' }), { kind: 'uncertain' });
    const requestId = randomUUID();
    assert.deepEqual(await choose(head.revision.id, 'theme', 'bold', requestId), { kind: 'saved' });
    assert.deepEqual(await choose(head.revision.id, 'theme', 'bold', requestId), { kind: 'saved' }, 'a retry with the same request replays its revision');
    assert.equal(await revisions(), 3);
  } finally { await app.close(); }
});

test('a choice changes only the setting it names, and a legacy direction takes only a theme', () => {
  const content = (look: Partial<Content> = {}): Content => ({ kind: 'page', text: '<h1>A</h1>', ...look });
  assert.deepEqual(chosenTheme(content(), { axis: 'accent', value: 'mauve' }), { name: 'catppuccin', accent: 'mauve' }, 'a revision with neither renders as Catppuccin');
  assert.equal(chosenTheme(content(), { axis: 'theme', value: 'catppuccin' }), null);
  assert.deepEqual(chosenTheme(content({ theme: { name: 'technical', shape: 'soft' } }), { axis: 'accent', value: 'teal' }), { name: 'technical', accent: 'teal', shape: 'soft' });
  assert.deepEqual(chosenTheme(content({ theme: { name: 'technical', accent: 'teal' } }), { axis: 'shape', value: 'block' }), { name: 'technical', accent: 'teal', shape: 'block' });
  assert.deepEqual(chosenTheme(content({ theme: { name: 'technical', accent: 'teal' } }), { axis: 'theme', value: 'elegant' }), { name: 'elegant' }, 'a new theme takes its own defaults');
  assert.equal(chosenTheme(content({ theme: { name: 'technical' } }), { axis: 'shape', value: 'hairline' }), null, "the theme's default shape is current");
  assert.equal(chosenTheme(content({ theme: { name: 'technical' } }), { axis: 'shape', value: 'round' }), undefined);
  assert.equal(chosenTheme(content({ theme: { name: 'technical' } }), { axis: 'theme', value: 'sepia' }), undefined);
  const legacy = content({ direction: { ground: 'warm', accent: 'copper', type: 'literary', shape: 'soft' } });
  assert.deepEqual(chosenTheme(legacy, { axis: 'theme', value: 'catppuccin' }), { name: 'catppuccin' }, 'choosing a theme replaces a legacy direction');
  assert.equal(chosenTheme(legacy, { axis: 'accent', value: 'copper' }), undefined);
});

test('the view marks the current values and a legacy look lists only the themes', () => {
  const read = (look: Partial<Content>) => ({ artifactId: 'a', revision: { id: 'r3', sequence: 3, snapshot: { metadata: { title: 'Guía', description: '' }, content: { kind: 'page' as const, text: '', ...look }, files: [] } } });
  const view = themeView(read({ theme: { name: 'bold', accent: 'teal' } }), '/?artifact=a');
  assert.deepEqual([view.expectedRevisionId, view.returnPath, view.action, view.legacy], ['r3', '/?artifact=a', '/artifacts/a/theme', false]);
  assert.deepEqual(view.groups.map(({ axis, label, options }) => [axis, label, options.filter((option) => option.current).map(({ value }) => value), options.filter((option) => option.fallback).map(({ value }) => value)]), [['theme', 'Tema', ['bold'], ['catppuccin']], ['accent', 'Acento', ['teal'], ['indigo']], ['shape', 'Forma', ['bordered'], ['bordered']]]);
  const legacy = themeView(read({ direction: { ground: 'warm', accent: 'copper', type: 'literary', shape: 'soft' } }), '/');
  assert.deepEqual([legacy.legacy, legacy.groups.map(({ axis }) => axis), legacy.groups[0]!.options.some((option) => option.current)], [true, ['theme'], false]);
});

test('the form takes exactly one choice and returns only to a local path', async () => {
  const fields: [string, string][] = [['requestId', 'request-0001'], ['expectedRevisionId', 'r1']];
  assert.deepEqual(await parseThemeForm(form([...fields, ['accent', 'teal'], ['return', '/?artifact=a']]), 'a', origin), { requestId: 'request-0001', expectedRevisionId: 'r1', choice: { axis: 'accent', value: 'teal' }, returnPath: '/?artifact=a' });
  assert.equal((await parseThemeForm(form([...fields, ['theme', 'bold'], ['return', 'https://attacker.example/']]), 'a b', origin)).returnPath, '/artifacts/a%20b', 'a foreign return path falls back to the detail page');
  for (const body of [[...fields], [...fields, ['theme', 'bold'], ['shape', 'block']], [...fields, ['theme', 'bold'], ['extra', '1']], [['requestId', 'short'], ['expectedRevisionId', 'r1'], ['theme', 'bold']]] as [string, string][][]) {
    await assert.rejects(parseThemeForm(form(body), 'a', origin), (error: unknown) => error instanceof Response && error.status === 400, JSON.stringify(body));
  }
});

test('the panel names a revision\'s look with the theme\'s defaults filled in, a legacy direction by its axes, and no look for a kind without a theme', () => {
  assert.equal(lookLabel({ kind: 'page', text: '', theme: { name: 'catppuccin' } }), 'Catppuccin (acento Blue, forma Bordered)');
  assert.equal(lookLabel({ kind: 'markdown', text: '' }), 'Catppuccin (acento Blue, forma Bordered)', 'a revision with neither renders Catppuccin');
  assert.equal(lookLabel({ kind: 'page', text: '', theme: { name: 'editorial', shape: 'block' } }), 'Editorial (acento Copper, forma Block)');
  assert.equal(lookLabel({ kind: 'page', text: '', direction: { ground: 'warm', accent: 'olive', type: 'book', shape: 'hairline' } }), 'un aspecto heredado (warm, olive, book, hairline)');
  assert.equal(lookLabel({ kind: 'html', text: '' }), null);
});
