import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { strFromU8, unzipSync } from 'fflate';
import { createArtifactStore } from '../packages/artifacts/src/index.ts';
import { codeLanguages } from '../packages/artifacts/src/page/code.ts';
import { enhancementScript, expandPage, palette, renderPage, specimenDirections, themePalette, validatePage } from '../packages/artifacts/src/page/index.ts';
import { pageThemes, type Actor, type Snapshot } from '../packages/contracts/src/index.ts';
import { pageCodeLanguages } from '../packages/contracts/src/page.ts';
import { publicationContent } from '../apps/publication/src/document.ts';
import { previewResponse } from '../apps/dashboard/src/preview.ts';
import { fixture, storeHead } from './helpers.ts';

const page = (text: string, content: Partial<Snapshot['content']> = {}): Snapshot => ({ metadata: { title: 'Código', description: '' }, content: { kind: 'page', text, ...content }, files: [] });
const body = (text: string) => expandPage(page(text));
const messages = (text: string) => validatePage(text, []).map(({ message }) => message);
const typescript = '<h1>Total</h1>\n<code lang="ts">const total: number = 1;</code>';
const highlighted = '<span class="th-token th-keyword">const</span> total: <span class="th-token th-type">number</span> = <span class="th-token th-number">1</span>;';

function ratio(first: string, second: string) {
  const luminance = (hex: string) => {
    const [red, green, blue] = [1, 3, 5].map((start) => Number.parseInt(hex.slice(start, start + 2), 16) / 255).map((value) => value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
    return 0.2126 * red! + 0.7152 * green! + 0.0722 * blue!;
  };
  const [lighter, darker] = [luminance(first), luminance(second)].sort((left, right) => right - left);
  return (lighter! + 0.05) / (darker! + 0.05);
}

/** The code custom properties a document sets in light and in dark, read from its stylesheet. */
function codeColors(document: string) {
  const read = (selector: string) => Object.fromEntries([...new RegExp(`${selector}\\{(--code-text:[^}]*)\\}`).exec(document)![1]!.matchAll(/--([\w-]+):(#[0-9a-f]{6})/g)].map(([, name, value]) => [name!, value!]));
  return { light: read(':root'), dark: read(':root\\[data-theme=dark\\]') };
}

async function storeFixture() {
  const app = await fixture();
  const signedIn = await app.auth.api.getSession({ headers: new Headers({ cookie: app.cookie }) });
  assert(signedIn);
  const actor: Actor = { userId: app.ownerId, sessionId: signedIn.session.id, clientId: 'page-code-test', scopes: ['artifacts:read', 'artifacts:write', 'artifacts:publish'] };
  return { ...app, actor, store: createArtifactStore(app.db, { access: app.config.access, publishOrigin: 'https://published.example.test' }) };
}

test('a TypeScript code block is served highlighted, in light and dark, in the panel, the publication and the export, with no script but the export\'s enhancement', async () => {
  const app = await storeFixture();
  try {
    const created = await app.store.create(app.actor, { requestId: randomUUID(), snapshot: page(typescript) });
    const archive = unzipSync(Buffer.from((await app.store.export(app.actor, { artifactId: created.artifactId, revisionId: created.headRevisionId })).base64, 'base64'));
    const served = {
      export: strFromU8(archive['index.html']!),
      publication: publicationContent(created.revision.snapshot, false, 'render').document,
      'panel light': await previewResponse({ artifactId: created.artifactId, revision: created.revision, links: null }, 'Chrome', 'light').text(),
      'panel dark': await previewResponse({ artifactId: created.artifactId, revision: created.revision, links: null }, 'Chrome', 'dark').text(),
    };
    for (const [surface, document] of Object.entries(served)) {
      assert.ok(document.includes(`<figure class="code"><pre class="th-code th-code--ts" data-language="ts"><code><span class="th-line" data-line="1">${highlighted}</span></code></pre></figure>`), `${surface} serves the block highlighted`);
      assert.equal(document.replace(`<script>${enhancementScript}</script>`, '').includes('<script'), false, `${surface} runs no other script`);
      const colors = codeColors(document);
      assert.notEqual(colors.light['syntax-keyword'], colors.dark['syntax-keyword'], `${surface} colors the keyword for light and for dark`);
    }
    assert.ok(served['panel dark'].startsWith('<!doctype html><html lang="es" data-theme="dark">'));
    await assert.rejects(app.store.create(app.actor, { requestId: randomUUID(), snapshot: page('<code lang="ts" highlight="4-2">const a = 1;</code>') }), { name: 'ZodError', message: /Attribute highlight of <code> at 1:17 holds 4-2, which ends before it starts/ });
  } finally { await app.close(); }
});

test('a file name heads the block, lines takes numbers, highlight marks lines and diff marks added and removed lines', () => {
  const source = '<code lang="python" filename="presupuesto.py" lines highlight="1,3" diff>\n def restante(total):\n-    return total\n+    return max(total, 0)\n</code>';
  assert.deepEqual(messages(source), []);
  assert.equal(body(source), '<figure class="code diff"><figcaption>presupuesto.py</figcaption><pre class="th-code th-code--python th-code--line-numbers" data-language="python"><code>'
    + '<span class="th-line th-line--highlighted" data-line="1"><span class="th-token th-keyword">def</span> <span class="th-token th-function">restante</span>(total):</span>\n'
    + '<span class="th-line th-line--deleted" data-line="2">    <span class="th-token th-keyword">return</span> total</span>\n'
    + '<span class="th-line th-line--inserted th-line--highlighted" data-line="3">    <span class="th-token th-keyword">return</span> max(total, <span class="th-token th-number">0</span>)</span>'
    + '</code></pre></figure>');
  const css = renderPage(page(source));
  for (const rule of ['.code>figcaption{', '.code .th-code--line-numbers .th-line::before{content:attr(data-line);', '.code .th-line--highlighted{background:var(--code-mark);', '.code.diff .th-line--inserted::before{content:"+";', '.code.diff .th-line--deleted::before{content:"−";']) assert.ok(css.includes(rule), rule);
  assert.deepEqual(messages('<code lang="ts" highlight="2-">a</code><code highlight="0">b</code><code highlight="">c</code><code highlight="3, 5-4">d</code>'), [
    'Attribute highlight of <code> at 1:17 holds 2-, which is not a line number or a range such as 3-5',
    'Attribute highlight of <code> at 1:46 holds 0, but lines count from 1',
    'Attribute highlight of <code> at 1:74 must list line numbers or ranges such as 3 or 2,4-6',
    'Attribute highlight of <code> at 1:101 holds 5-4, which ends before it starts',
  ]);
  assert.deepEqual(messages('<code lang="ts" highlight="2,3-9">a\nb\nc</code><code lang="ts" highlight="9">a</code>'), [
    'Attribute highlight of <code> at 1:17 holds 3-9, but the code has 3 lines',
    'Attribute highlight of <code> at 3:25 holds 9, but the code has 1 line',
  ]);
});

test('a lang the platform does not highlight shows the code as escaped plain text', () => {
  const source = '<code lang="cobol">IF A &lt; B &amp;&amp; C\n  DISPLAY "<ok>".</code>';
  assert.deepEqual(messages(source.replace('<ok>', 'ok')), []);
  assert.equal(body(source.replace('<ok>', '&lt;ok&gt;')), '<figure class="code"><pre class="th-code th-code--plaintext" data-language="plaintext"><code><span class="th-line" data-line="1">IF A &lt; B &amp;&amp; C</span>\n<span class="th-line" data-line="2">  DISPLAY &quot;&lt;ok&gt;&quot;.</span></code></pre></figure>');
});

test('the code block highlights every language the contract lists, named by its language or an alias', () => {
  assert.deepEqual(codeLanguages.map(({ name }) => name), [...pageCodeLanguages]);
  for (const lang of pageCodeLanguages) assert.ok(body(`<code lang="${lang}">x</code>`).includes(`data-language="${lang}"`), lang);
  for (const [alias, lang] of [['TS', 'ts'], ['typescript', 'ts'], ['bash', 'shell'], ['py', 'python'], ['yml', 'yaml']]) assert.ok(body(`<code lang="${alias}">x</code>`).includes(`data-language="${lang}"`), alias);
});

test('code without attributes stays inline, and a code with them is a block only where it holds only text and stands among blocks', () => {
  assert.equal(body('<p>Corre <code id="cmd">pnpm test</code>.</p>'), '<p>Corre <code id="cmd">pnpm test</code>.</p>');
  const block = (code: string) => body(`<code lang="ts">${code}</code>`);
  for (const [text, expected] of [
    ['<ul><li><code lang="ts">let a</code></li></ul>', `<ul><li>${block('let a')}</li></ul>`],
    ['<table><tr><td><code lang="ts">let a</code></td></tr></table>', `<div class="table"><table><tr><td>${block('let a')}</td></tr></table></div>`],
    ['<div>\n<p>Corre:</p>\n<code lang="ts">let a</code>\n<code lang="ts">let b</code>\n</div>', `<div>\n<p>Corre:</p>\n${block('let a')}\n${block('let b')}\n</div>`],
  ]) {
    assert.deepEqual(messages(text), [], text);
    assert.equal(body(text), expected, `${text} draws a block`);
  }
  for (const text of [
    '<div>Run <code lang="ts">y</code> text after</div>',
    '<ul><li>Di <code lang="en">hello</code></li></ul>',
    '<table><tr><td><em>Di</em> <code lang="en">hello</code></td></tr></table>',
    '<ul><li><code lang="en"><b>hello</b></code></li></ul>',
    '<p>Di <code lang="en">hello</code> ahora.</p>',
    '<pre><code lang="ts">let a</code></pre>',
  ]) {
    assert.deepEqual(messages(text), [], text);
    assert.doesNotMatch(body(text), /<figure/, `${text} keeps the code inline`);
    assert.match(body(text), /<code lang="(en|ts)">/, `${text} keeps lang on the inline code`);
  }
  assert.equal(body('<code lang="ts" id="ej" title="Ejemplo">let a</code>'), block('let a').replace('<figure class="code">', '<figure class="code" id="ej" title="Ejemplo">'), 'a code block keeps its id and title');
  const inline = 'is inline: a <code> is a block only when it holds only text and stands among blocks, outside <p> and <pre> and with no text or inline element beside it';
  assert.deepEqual(messages('<p>Corre <code lang="shell">pnpm test</code>.</p>\n<pre><code lang="ts" lines>let a</code></pre>\n<div>Corre <code filename="a.ts">a</code></div>\n<code lang="ts" diff><b>x</b></code>'), [
    `Attribute lang of <code> at 1:16 must be a language tag such as es or en-US, because this <code> ${inline}`,
    `Attribute lines of <code> at 2:22 is not allowed, because this <code> ${inline}`,
    `Attribute filename of <code> at 3:18 is not allowed, because this <code> ${inline}`,
    `Attribute diff of <code> at 4:17 is not allowed, because this <code> ${inline}`,
  ]);
});

test('a lang that is a human language tag keeps a code inline, and a lang that names a code language or no language makes a block', () => {
  for (const lang of ['en', 'es', 'pt-BR']) {
    for (const [text, expected] of [
      [`<ul><li><code lang="${lang}">hola</code></li></ul>`, `<ul><li><code lang="${lang}">hola</code></li></ul>`],
      [`<table><tr><td><code lang="${lang}">EUR</code></td></tr></table>`, `<div class="table"><table><tr><td><code lang="${lang}">EUR</code></td></tr></table></div>`],
      [`<note><code lang="${lang}">hola</code></note>`, `<div class="note" role="note"><code lang="${lang}">hola</code></div>`],
      [`<code lang="${lang}" id="saludo">hola</code>`, `<code lang="${lang}" id="saludo">hola</code>`],
    ]) {
      assert.deepEqual(messages(text), [], text);
      assert.equal(body(text), expected, `${text} stays inline`);
    }
  }
  for (const lang of ['cobol', 'fortran']) assert.ok(body(`<code lang="${lang}">MOVE A TO B</code>`).startsWith('<figure class="code"><pre class="th-code th-code--plaintext" data-language="plaintext">'), lang);
  assert.ok(body('<code lang="ts">const total: number = 1;</code>').includes(`<pre class="th-code th-code--ts" data-language="ts"><code><span class="th-line" data-line="1">${highlighted}</span>`));
  assert.ok(body('<code lang="en" filename="saludo.txt">hola</code>').startsWith('<figure class="code"><figcaption>saludo.txt</figcaption>'), 'filename makes a block whatever lang says');
});

test('a page that validated before code blocks existed still validates when a write revalidates it', async () => {
  const app = await storeFixture();
  try {
    const stored = [
      '<p>Di <code lang="en">hello</code> ahora.</p>',
      '<pre><code lang="ts">let a</code></pre>',
      '<div>Run <code lang="ts">y</code> text after</div>',
      '<ul><li><code lang="en"><b>hello</b></code></li></ul>',
    ].join('\n');
    const created = await app.store.create(app.actor, { requestId: randomUUID(), snapshot: page('<h1>Antes</h1>') });
    const headId = await storeHead(app, created.artifactId, created.revision, page(`<h1>Antes</h1>\n${stored}`, { theme: { name: 'catppuccin' } }));
    const edited = await app.store.edit(app.actor, { artifactId: created.artifactId, requestId: randomUUID(), expectedRevisionId: headId, edits: [{ old: '<h1>Antes</h1>', new: '<h1>Después</h1>' }] });
    assert.equal(edited.revision.snapshot.content.text, `<h1>Después</h1>\n${stored}`, 'an edit of a stored page keeps its inline code');
    const updated = await app.store.update(app.actor, { artifactId: created.artifactId, requestId: randomUUID(), expectedRevisionId: edited.headRevisionId, snapshot: page(`<h1>Otra vez</h1>\n${stored}`) });
    assert.equal(updated.revision.sequence, 4, 'an update of the same text is accepted');
    assert.doesNotMatch(expandPage(updated.revision.snapshot), /<figure/, 'the stored inline code still renders inline');
  } finally { await app.close(); }
});

test('a document carries the code stylesheet only when it holds a code block, reading only colors it sets', () => {
  assert.equal(renderPage(page('<p><code>a</code></p><pre><code>b</code></pre>')).includes('--code-text'), false);
  const document = renderPage(page(typescript));
  const set = new Set([...document.matchAll(/(--[\w-]+):/g)].map(([, name]) => name));
  const read = new Set([...document.matchAll(/var\((--[\w-]+)\)/g)].map(([, name]) => name));
  assert.deepEqual([...read].filter((name) => !set.has(name)), []);
  assert.doesNotMatch(document.slice(document.indexOf('.code{')), /#[0-9a-f]{3,8}\b/i, 'the code rules paint only with custom properties');
});

test('syntax colors, code text and line numbers reach 4.5:1 on the block and on marked, added and removed lines, for every Catppuccin accent and every specimen direction', () => {
  const failures: string[] = [];
  const check = (label: string, document: string, sunken: Record<'light' | 'dark', string>) => {
    for (const [appearance, colors] of Object.entries(codeColors(document)) as ['light' | 'dark', Record<string, string>][]) {
      for (const [name, value] of Object.entries(colors).filter(([name]) => name.startsWith('syntax-') || name === 'code-text' || name === 'code-gutter')) {
        for (const [background, under] of [['the block', sunken[appearance]], ['a marked line', colors['code-mark']!], ['an added line', colors['code-ins']!], ['a removed line', colors['code-del']!]] as const) {
          const measured = ratio(value, under);
          if (measured < 4.5) failures.push(`${label} ${appearance}: ${name} on ${background} is ${measured.toFixed(2)}:1`);
        }
      }
    }
  };
  for (const { name, accents } of pageThemes) {
    for (const accent of accents) check(`${name} ${accent}`, renderPage(page(typescript, { theme: { name, accent } })), { light: themePalette(name, accent, 'light').sunken, dark: themePalette(name, accent, 'dark').sunken });
  }
  for (const direction of specimenDirections) check(Object.values(direction).join('-'), renderPage(page(typescript, { direction })), { light: palette(direction, 'light').sunken, dark: palette(direction, 'dark').sunken });
  assert.deepEqual(failures, []);
});

test('Catppuccin colors code with its official syntax mapping, moved only as far as contrast needs', () => {
  const { light, dark } = codeColors(renderPage(page(typescript)));
  assert.deepEqual({ keyword: dark['syntax-keyword'], string: dark['syntax-string'], number: dark['syntax-number'], operator: dark['syntax-operator'], function: dark['syntax-function'], type: dark['syntax-type'] },
    { keyword: '#cba6f7', string: '#a6e3a1', number: '#fab387', operator: '#89dceb', function: '#89b4fa', type: '#f9e2af' }, 'Mocha keeps the colors that already reach 4.5:1');
  assert.ok(ratio(dark['syntax-comment']!, '#9399b2') < 1.15, 'Mocha lifts overlay2 comments only slightly');
  assert.ok(ratio(light['syntax-keyword']!, '#8839ef') < 1.6 && ratio(light['syntax-string']!, '#40a02b') < 2.2, 'Latte darkens mauve and green only toward 4.5:1');
});
