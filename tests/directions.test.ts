import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { eq } from 'drizzle-orm';
import { artifact, artifactRevision } from '../packages/db/src/schema.ts';
import { createArtifactStore } from '../packages/artifacts/src/index.ts';
import { revisionMetadata } from '../packages/artifacts/src/revision.ts';
import { dealDirection, defaultDirection, directionStyle, pageDesign, palette, renderPage, specimenDirections } from '../packages/artifacts/src/page/index.ts';
import { composite } from '../packages/artifacts/src/page/palette.ts';
import { markdownDocument } from '../packages/artifacts/src/panel/markdown.ts';
import { accents, directionSchema, grounds, shapes, snapshotSchema, typePairings, type Actor, type Direction, type Snapshot } from '../packages/contracts/src/index.ts';
import { canonicalJson, sha256 } from '../packages/contracts/src/serialization.ts';
import { leanSnapshot } from '../packages/contracts/src/workflow.ts';
import { publicationContent } from '../apps/publication/src/document.ts';
import { fixture } from './helpers.ts';

function luminance(hex: string) {
  const channels = [1, 3, 5].map((start) => Number.parseInt(hex.slice(start, start + 2), 16) / 255).map((value) => value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
  return 0.2126 * channels[0]! + 0.7152 * channels[1]! + 0.0722 * channels[2]!;
}
const ratio = (first: string, second: string) => {
  const [lighter, darker] = [luminance(first), luminance(second)].sort((left, right) => right - left);
  return (lighter! + 0.05) / (darker! + 0.05);
};

const directions = grounds.flatMap((ground) => accents.flatMap((accent) => typePairings.flatMap((type) => shapes.map((shape): Direction => ({ ground, accent, type, shape })))));
const markdown = (text: string, direction?: Direction): Snapshot => ({ metadata: { title: 'Notas', description: '' }, content: { kind: 'markdown', text, ...(direction ? { direction } : {}) }, files: [] });
const page = (text: string, direction?: Direction): Snapshot => ({ metadata: { title: 'Informe', description: '' }, content: { kind: 'page', text, ...(direction ? { direction } : {}) }, files: [] });
const html: Snapshot = { metadata: { title: 'Documento', description: '' }, content: { kind: 'html', text: '<!doctype html><title>Documento</title><p>Hola</p>' }, files: [] };
const facesIn = (document: string) => new Set([...document.matchAll(/@font-face\{font-family:"([^"]+)"/g)].map(([, family]) => family));

async function storeFixture() {
  const app = await fixture();
  const signedIn = await app.auth.api.getSession({ headers: new Headers({ cookie: app.cookie }) });
  assert(signedIn);
  const actor: Actor = { userId: app.ownerId, sessionId: signedIn.session.id, clientId: 'directions-test', scopes: ['artifacts:read', 'artifacts:write'] };
  return { ...app, actor, store: createArtifactStore(app.db, { access: app.config.access, publishOrigin: 'https://published.example.test' }) };
}

test('every direction keeps text at 4.5:1 and the marks that carry meaning at 3:1, in light and in dark', () => {
  assert.equal(directions.length, grounds.length * accents.length * typePairings.length * shapes.length);
  const failures: string[] = [];
  for (const direction of directions) {
    for (const theme of ['light', 'dark'] as const) {
      const colors = palette(direction, theme);
      const check = (foreground: keyof typeof colors, background: keyof typeof colors, minimum: number) => {
        const measured = ratio(colors[foreground], colors[background]);
        if (measured < minimum) failures.push(`${JSON.stringify(direction)} ${theme}: ${foreground} ${colors[foreground]} on ${background} ${colors[background]} is ${measured.toFixed(2)}:1`);
      };
      for (const background of ['page', 'surface', 'sunken'] as const) {
        for (const text of ['fg', 'muted', 'accent-ink', 'ok-ink', 'warn-ink', 'bad-ink'] as const) check(text, background, 4.5);
        for (const mark of ['accent', 'ok', 'warn', 'bad', 'line-strong'] as const) check(mark, background, 3);
      }
      for (const background of ['page', 'surface', 'sunken'] as const) {
        const neutral = composite(colors['neutral-soft'], colors[background]);
        for (const text of ['fg', 'muted'] as const) {
          const measured = ratio(colors[text], neutral);
          if (measured < 4.5) failures.push(`${JSON.stringify(direction)} ${theme}: ${text} on neutral-soft over ${background} is ${measured.toFixed(2)}:1`);
        }
      }
      for (const tone of ['accent', 'ok', 'warn', 'bad'] as const) {
        for (const text of ['fg', 'muted', `${tone}-ink`] as const) check(text, `${tone}-soft`, 4.5);
      }
      check('on-accent', 'accent-ink', 4.5);
      check('on-band', 'band', 4.5);
      check('on-band-muted', 'band', 4.5);
    }
  }
  assert.deepEqual(failures, []);
});

test('the axes give distinct palettes, and dark differs from light', () => {
  const pages = new Set(grounds.map((ground) => palette({ ground, accent: 'blue' }, 'light').page));
  assert.equal(pages.size, grounds.length, 'every ground has its own page color');
  assert.equal(new Set(accents.map((accent) => palette({ ground: 'white', accent }, 'light').accent)).size, accents.length);
  for (const direction of specimenDirections) assert.notEqual(palette(direction, 'light').page, palette(direction, 'dark').page);
  assert.notEqual(palette({ ground: 'band', accent: 'indigo' }, 'light').band, palette({ ground: 'band', accent: 'indigo' }, 'light').page);
});

test('dealing can draw every value of every axis', () => {
  const dealt = Array.from({ length: 12 }, (_, index) => dealDirection((size) => index % size));
  for (const direction of dealt) directionSchema.parse(direction);
  assert.deepEqual(new Set(dealt.map(({ ground }) => ground)), new Set(grounds));
  assert.deepEqual(new Set(dealt.map(({ accent }) => accent)), new Set(accents));
  assert.deepEqual(new Set(dealt.map(({ type }) => type)), new Set(typePairings));
  assert.deepEqual(new Set(dealt.map(({ shape }) => shape)), new Set(shapes));
  assert.ok(new Set(Array.from({ length: 20 }, () => canonicalJson(dealDirection()))).size > 1, 'the server deals at random');
});

test('two directions render with different colors, fonts and shapes, and inline only the faces they use', () => {
  const text = '<header><h1>Informe</h1><p>Resumen</p></header><details><summary>Más</summary><p>Detalle <code>x</code></p></details>';
  const plain = renderPage(page(text, defaultDirection));
  const technical = renderPage(page(text, { ground: 'white', accent: 'ink', type: 'technical', shape: 'hairline' }));
  const banded = renderPage(page(text, { ground: 'band', accent: 'indigo', type: 'literary', shape: 'soft' }));
  assert.deepEqual(facesIn(plain), new Set(['Bricolage Grotesque', 'Public Sans', 'JetBrains Mono']));
  assert.deepEqual(facesIn(technical), new Set(['Geist', 'Geist Mono']));
  assert.deepEqual(facesIn(banded), new Set(['Fraunces', 'Literata', 'JetBrains Mono']));
  assert.ok(plain.includes(`--page:${palette(defaultDirection, 'light').page};`));
  assert.ok(technical.includes('--page:#ffffff;') && technical.includes('--radius:0px'));
  assert.ok(banded.includes('.page>header:first-child{') && !plain.includes('.page>header:first-child{'), 'only the band ground draws a band behind the opening header');
  assert.ok(plain.length < pageDesign.faces.reduce((total, face) => total + face.woff2.length, 0), 'a page carries a fraction of the font catalog');
  assert.notEqual(directionStyle(defaultDirection).css, directionStyle({ ...defaultDirection, shape: 'block' }).css);
});

test('Markdown takes its direction but no components, and keeps its links and escaping', () => {
  const direction: Direction = { ground: 'warm', accent: 'teal', type: 'book', shape: 'filled' };
  const document = markdownDocument({ text: '# Título\n\n<note>Uno</note> [web](https://example.com)', direction }, []);
  assert.deepEqual(facesIn(document), new Set(['Newsreader', 'JetBrains Mono']));
  assert.ok(document.includes(`--accent-ink:${palette(direction, 'light')['accent-ink']};`));
  assert.ok(document.includes('&lt;note&gt;Uno&lt;/note&gt;'), 'a component stays escaped text in Markdown');
  assert.ok(document.includes('<a href="https://example.com" target="_blank" rel="noopener noreferrer">web</a>'));
});

test('a Markdown or page revision without a direction renders with one stable default direction', () => {
  for (const snapshot of [markdown('# Notas\n\nTexto'), page('<h1>Notas</h1><p>Texto</p>')]) {
    const rendered = publicationContent(snapshot, true, 'render').document;
    const withDefault = { ...snapshot, content: { ...snapshot.content, direction: defaultDirection } };
    assert.equal(rendered, publicationContent(withDefault, true, 'render').document, snapshot.content.kind);
    assert.equal(rendered, publicationContent(snapshot, false, 'render').document, `${snapshot.content.kind} renders the same every time`);
  }
});

test('only a page or Markdown takes a direction', () => {
  for (const kind of ['html', 'text', 'design'] as const) {
    const result = snapshotSchema.safeParse({ ...html, content: { kind, text: '{}', direction: defaultDirection } });
    assert.equal(result.success, false);
    assert.ok(result.error!.issues.some(({ path, message }) => canonicalJson(path) === canonicalJson(['content', 'direction']) && message === `A ${kind} carries its own look, so only a page or Markdown takes a direction`), kind);
  }
  assert.equal(snapshotSchema.safeParse({ ...html, content: { kind: 'page', text: '<p>Uno</p>', direction: { ...defaultDirection, accent: 'red' } } }).success, false, 'an unknown axis value is rejected');
});

test('the server deals a direction on create and keeps it until a write changes it', async () => {
  const app = await storeFixture();
  try {
    const created = await app.store.create(app.actor, { requestId: randomUUID(), snapshot: page('<h1>Uno</h1>') });
    const dealt = directionSchema.parse(created.revision.snapshot.content.direction);
    assert.deepEqual(leanSnapshot(created.revision.snapshot).content.direction, dealt, 'a lean read returns the direction');
    const target = { requestId: randomUUID(), artifactId: created.artifactId };
    const updated = await app.store.update(app.actor, { ...target, expectedRevisionId: created.headRevisionId, snapshot: page('<h1>Dos</h1>') });
    assert.deepEqual(updated.revision.snapshot.content.direction, dealt, 'an update that omits the direction keeps the head\'s');
    const chosen: Direction = { ground: 'warm', accent: 'olive', type: 'book', shape: 'hairline' };
    const restyled = await app.store.edit(app.actor, { ...target, requestId: randomUUID(), expectedRevisionId: updated.headRevisionId, direction: chosen });
    assert.deepEqual([restyled.revision.sequence, restyled.revision.snapshot.content], [3, { kind: 'page', text: '<h1>Dos</h1>', direction: chosen }], 'an edit with only a direction writes a revision');
    const edited = await app.store.edit(app.actor, { ...target, requestId: randomUUID(), expectedRevisionId: restyled.headRevisionId, edits: [{ old: 'Dos', new: 'Tres' }] });
    assert.deepEqual(edited.revision.snapshot.content.direction, chosen, 'an edit of the text keeps the direction');
    const batched: Direction = { ...chosen, accent: 'cyan' };
    await app.store.batch(app.actor, { requestId: randomUUID(), operations: [{ op: 'edit', artifactId: created.artifactId, expectedRevisionId: edited.headRevisionId, direction: batched }] });
    const head = await app.store.read(app.actor, { artifactId: created.artifactId });
    assert.deepEqual([head.revision.sequence, head.revision.snapshot.content.direction], [5, batched], 'a batch edit changes the direction');
    const replaced: Direction = { ...batched, ground: 'tinted' };
    const explicit = await app.store.update(app.actor, { ...target, requestId: randomUUID(), expectedRevisionId: head.headRevisionId, snapshot: page('<h1>Tres</h1>', replaced) });
    assert.deepEqual(explicit.revision.snapshot.content.direction, replaced);
  } finally { await app.close(); }
});

test('a Document turned into a page gets a dealt direction, and a Document rejects one', async () => {
  const app = await storeFixture();
  try {
    await assert.rejects(app.store.create(app.actor, { requestId: randomUUID(), snapshot: { ...html, content: { ...html.content, direction: defaultDirection } } }), { name: 'ZodError', message: /only a page or Markdown takes a direction/ });
    const created = await app.store.create(app.actor, { requestId: randomUUID(), snapshot: html });
    assert.equal(created.revision.snapshot.content.direction, undefined);
    await assert.rejects(app.store.edit(app.actor, { requestId: randomUUID(), artifactId: created.artifactId, expectedRevisionId: created.headRevisionId, direction: defaultDirection }), { name: 'ZodError', message: /only a page or Markdown takes a direction/ });
    const converted = await app.store.update(app.actor, { requestId: randomUUID(), artifactId: created.artifactId, expectedRevisionId: created.headRevisionId, snapshot: markdown('# Ahora Markdown') });
    directionSchema.parse(converted.revision.snapshot.content.direction);
  } finally { await app.close(); }
});

test('an update to a Markdown written before directions writes no direction and keeps the default look', async () => {
  const app = await storeFixture();
  try {
    const created = await app.store.create(app.actor, { requestId: randomUUID(), snapshot: markdown('# Antes') });
    const legacy = markdown('# Antes');
    const legacyId = randomUUID();
    await app.db.insert(artifactRevision).values({ id: legacyId, artifactId: created.artifactId, parentRevisionId: created.headRevisionId, sequence: 2, authorUserId: app.actor.userId, authorClientId: app.actor.clientId, createdAt: new Date(), sha256: await sha256(canonicalJson(legacy)), ...revisionMetadata(legacy), snapshot: canonicalJson(legacy) });
    await app.db.update(artifact).set({ headRevisionId: legacyId }).where(eq(artifact.id, created.artifactId));
    assert.equal((await app.store.read(app.actor, { artifactId: created.artifactId })).revision.snapshot.content.direction, undefined);
    const updated = await app.store.update(app.actor, { requestId: randomUUID(), artifactId: created.artifactId, expectedRevisionId: legacyId, snapshot: markdown('# Después') });
    assert.deepEqual(updated.revision.snapshot, markdown('# Después'));
    assert.equal(markdownDocument(updated.revision.snapshot.content, []), markdownDocument({ text: '# Después', direction: defaultDirection }, []));
  } finally { await app.close(); }
});
