import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { strFromU8, unzipSync } from 'fflate';
import { createArtifactStore } from '../packages/artifacts/src/index.ts';
import { codeLanguages } from '../packages/artifacts/src/page/code.ts';
import { expandPage, palette, renderPage, specimenDirections, themePalette, validatePage } from '../packages/artifacts/src/page/index.ts';
import { pageThemes, type Actor, type Snapshot } from '../packages/contracts/src/index.ts';
import { pageCodeLanguages } from '../packages/contracts/src/page.ts';
import { publicationContent } from '../apps/publication/src/document.ts';
import { previewResponse } from '../apps/dashboard/src/preview.ts';
import { fixture } from './helpers.ts';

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

test('a TypeScript code block is served highlighted, in light and dark and without a script, in the panel, the publication and the export', async () => {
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
      assert.equal(/<script/i.test(document), false, `${surface} runs no script`);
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

test('code without attributes stays inline, and a code block stands outside text', () => {
  assert.equal(body('<p>Corre <code id="cmd">pnpm test</code>.</p>'), '<p>Corre <code id="cmd">pnpm test</code>.</p>');
  assert.deepEqual(messages('<p>Corre <code lang="shell">pnpm test</code>.</p>\n<pre><code lang="ts">let a</code></pre>'), [
    '<code> at 1:10 cannot be inside <p>, which holds only text and inline elements; a <code> with lang, filename, lines, highlight or diff is a block',
    '<code> at 2:6 cannot be inside <pre>, which holds only text and inline elements; a <code> with lang, filename, lines, highlight or diff is a block',
  ]);
  for (const stored of ['<pre><code lang="ts">let a</code></pre>', '<p>Di <code lang="en">hello</code> ahora.</p>']) assert.equal(body(stored), stored, 'a code with lang that a page saved inside text before code blocks existed renders inline as it did');
  assert.equal(body('<code lang="ts" id="ej" title="Ejemplo">let a</code>'), body('<code lang="ts">let a</code>').replace('<figure class="code">', '<figure class="code" id="ej" title="Ejemplo">'), 'a code block keeps its id and title');
  assert.deepEqual(messages('<code lang="html"><b>x</b></code>'), ['<b> at 1:19 cannot be inside <code>, which holds only text']);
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
