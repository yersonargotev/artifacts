import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { directionStyle, pageDesign, palette, renderPage, specimenDirections } from '../packages/artifacts/src/page/index.ts';
import { barStyle } from '../packages/artifacts/src/page/chart.ts';
import { composite } from '../packages/artifacts/src/page/palette.ts';
import { markdownDocument } from '../packages/artifacts/src/panel/markdown.ts';
import { accents, grounds, shapes, snapshotSchema, typePairings, type Direction, type Snapshot } from '../packages/contracts/src/index.ts';
import { canonicalJson } from '../packages/contracts/src/serialization.ts';
import { publicationContent } from '../apps/publication/src/document.ts';

function luminance(hex: string) {
  const channels = [1, 3, 5].map((start) => Number.parseInt(hex.slice(start, start + 2), 16) / 255).map((value) => value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
  return 0.2126 * channels[0]! + 0.7152 * channels[1]! + 0.0722 * channels[2]!;
}
const ratio = (first: string, second: string) => {
  const [lighter, darker] = [luminance(first), luminance(second)].sort((left, right) => right - left);
  return (lighter! + 0.05) / (darker! + 0.05);
};

const directions = grounds.flatMap((ground) => accents.flatMap((accent) => typePairings.flatMap((type) => shapes.map((shape): Direction => ({ ground, accent, type, shape })))));
const cool = specimenDirections[0]!;
const page = (text: string, direction: Direction): Snapshot => ({ metadata: { title: 'Informe', description: '' }, content: { kind: 'page', text, direction }, files: [] });
const html: Snapshot = { metadata: { title: 'Documento', description: '' }, content: { kind: 'html', text: '<!doctype html><title>Documento</title><p>Hola</p>' }, files: [] };
const facesIn = (document: string) => new Set([...document.matchAll(/@font-face\{font-family:"([^"]+)"/g)].map(([, family]) => family));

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
      for (const tone of ['accent', 'ok', 'warn', 'bad', 'neutral'] as const) check('on-solid', `${tone}-solid`, 4.5);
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

test('two directions render with different colors, fonts and shapes, and inline only the faces they use', () => {
  const text = '<header><h1>Informe</h1><p>Resumen</p></header><details><summary>Más</summary><p>Detalle <code>x</code></p></details>';
  const plain = renderPage(page(text, cool));
  const technical = renderPage(page(text, { ground: 'white', accent: 'ink', type: 'technical', shape: 'hairline' }));
  const banded = renderPage(page(text, { ground: 'band', accent: 'indigo', type: 'literary', shape: 'soft' }));
  assert.deepEqual(facesIn(plain), new Set(['Bricolage Grotesque', 'Public Sans', 'JetBrains Mono']));
  assert.deepEqual(facesIn(technical), new Set(['Geist', 'Geist Mono']));
  assert.deepEqual(facesIn(banded), new Set(['Fraunces', 'Literata', 'JetBrains Mono']));
  assert.ok(plain.includes(`--page:${palette(cool, 'light').page};`));
  assert.ok(technical.includes('--page:#ffffff;') && technical.includes('--radius:0px'));
  assert.ok(banded.includes('.page>header:first-child{') && !plain.includes('.page>header:first-child{'), 'only the band ground draws a band behind the opening header');
  assert.ok(plain.length < pageDesign.faces.reduce((total, face) => total + face.woff2.length, 0), 'a page carries a fraction of the font catalog');
  assert.notEqual(directionStyle(cool).css, directionStyle({ ...cool, shape: 'block' }).css);
});

test('Markdown takes its direction but no components, and keeps its links and escaping', () => {
  const direction: Direction = { ground: 'warm', accent: 'teal', type: 'book', shape: 'filled' };
  const document = markdownDocument({ text: '# Título\n\n<note>Uno</note> [web](https://example.com)', direction }, []);
  assert.deepEqual(facesIn(document), new Set(['Newsreader', 'JetBrains Mono']));
  assert.ok(document.includes(`--accent-ink:${palette(direction, 'light')['accent-ink']};`));
  assert.ok(document.includes('&lt;note&gt;Uno&lt;/note&gt;'), 'a component stays escaped text in Markdown');
  assert.ok(document.includes('<a href="https://example.com" target="_blank" rel="noopener noreferrer">web</a>'));
});

// A page with a bar chart adds one rule, which lets a long label yield to the bars on a phone; without it the page serves the captured bytes.
const withoutBarRule = (html: string) => {
  assert.equal(html.split(`${barStyle}\n`).length, 2, 'a page with a bar chart carries the label rule once');
  return html.replace(`${barStyle}\n`, '');
};

test('a stored direction serves the same HTML as before themes, in the panel\'s light, dark and system appearance and in the publication', async () => {
  // Captured from main at 905115e, before themes existed, by rendering this fixture's page and Markdown with each direction.
  const golden = JSON.parse(await readFile(new URL('fixtures/direction-renders.json', import.meta.url), 'utf8')) as { page: string; markdown: string; directions: Direction[]; renders: Record<string, string> };
  const digest = (text: string) => createHash('sha256').update(text).digest('hex');
  const served: Record<string, string> = {};
  for (const direction of golden.directions) {
    const name = [direction.ground, direction.accent, direction.type, direction.shape].join('-');
    const pageSnapshot = { metadata: { title: 'Direcciones', description: '' }, content: { kind: 'page' as const, text: golden.page, direction }, files: [] };
    const markdownSnapshot = { metadata: { title: 'Notas', description: '' }, content: { kind: 'markdown' as const, text: golden.markdown, direction }, files: [] };
    for (const theme of [undefined, 'light', 'dark'] as const) {
      served[`page/${name}/${theme ?? 'system'}`] = digest(withoutBarRule(renderPage(pageSnapshot, { theme })));
      served[`markdown/${name}/${theme ?? 'system'}`] = digest(markdownDocument(markdownSnapshot.content, [], theme));
    }
    served[`publication/page/${name}`] = digest(withoutBarRule(publicationContent(pageSnapshot, false, 'render').document));
    served[`publication/markdown/${name}`] = digest(publicationContent(markdownSnapshot, false, 'render').document);
  }
  assert.equal(Object.keys(served).length, 64);
  assert.deepEqual(served, golden.renders);
});

test('only a page or Markdown takes a direction', () => {
  for (const kind of ['html', 'text', 'design'] as const) {
    const result = snapshotSchema.safeParse({ ...html, content: { kind, text: '{}', direction: cool } });
    assert.equal(result.success, false);
    assert.ok(result.error!.issues.some(({ path, message }) => canonicalJson(path) === canonicalJson(['content', 'direction']) && message === `A ${kind} carries its own look, so only a page or Markdown takes a direction`), kind);
  }
  assert.equal(snapshotSchema.safeParse({ ...html, content: { kind: 'page', text: '<p>Uno</p>', direction: { ...cool, accent: 'red' } } }).success, false, 'an unknown axis value is rejected');
});

