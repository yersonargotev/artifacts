import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { publicationContent } from '../apps/publication/src/document.ts';
import { pageComponents } from '../packages/contracts/src/page.ts';
import { defaultTheme, directionStyle, pageDesign, renderPage, specimenDirections, themeStyle, validatePage } from '../packages/artifacts/src/page/index.ts';
import * as componentStyles from '../packages/artifacts/src/page/components.ts';
import { contentLook, themeRules } from '../packages/artifacts/src/page/design.ts';
import { specimen } from '../packages/artifacts/src/page/specimen.ts';
import { barStyle } from '../packages/artifacts/src/page/chart.ts';
import { vocabulary } from '../packages/artifacts/src/page/vocabulary.ts';

const cover = { path: 'portada.png', mediaType: 'image/png', encoding: 'base64' as const, data: 'iVBORw0KGgo=' };
const body = (text: string) => {
  const html = renderPage({ metadata: { title: 'Prueba', description: '' }, content: { kind: 'page', text }, files: [cover] });
  return html.slice(html.indexOf('<main class="page">') + 19, html.lastIndexOf('</main>'));
};
const document = (text: string) => renderPage({ metadata: { title: 'Prueba', description: '' }, content: { kind: 'page', text }, files: [cover] });
const messages = (text: string, files = [cover]) => validatePage(text, files).map(({ message }) => message);
const valid = (text: string) => assert.deepEqual(messages(text), [], text);
const svgOf = (html: string) => html.slice(html.indexOf('<svg'), html.indexOf('</svg>') + 6);

test('the contract lists every component with its attributes, and the vocabulary admits exactly those values', () => {
  for (const [name, spec] of Object.entries(pageComponents)) {
    assert.ok(vocabulary[name], `the vocabulary has <${name}>`);
    const entry = vocabulary[name].block ?? vocabulary[name];
    assert.deepEqual(Object.keys(entry.attributes ?? {}), Object.keys(spec.attributes), `<${name}> takes the attributes the contract lists`);
    assert.deepEqual(entry.required ?? [], Object.entries(spec.attributes).filter(([, attribute]) => 'required' in attribute).map(([attribute]) => attribute), `<${name}> requires what the contract requires`);
    for (const [attribute, { values }] of Object.entries(spec.attributes) as [string, { values?: readonly string[] }][]) {
      for (const value of values ?? []) assert.equal(entry.attributes![attribute]!(value, { files: new Map() }, () => ''), undefined, `<${name} ${attribute}="${value}"> passes`);
      if (values) assert.match(entry.attributes![attribute]!('loud', { files: new Map() }, () => '') ?? '', /^must be /, `<${name} ${attribute}="loud"> fails`);
    }
  }
});

test('the specimen page uses every component and passes validation', () => {
  assert.deepEqual(validatePage(specimen.content.text, specimen.files), []);
  for (const name of Object.keys(pageComponents)) assert.match(specimen.content.text, new RegExp(`<${name}[\\s>]`), `the specimen shows <${name}>`);
});

test('stats read as a description list of figures and their labels', () => {
  valid('<stats><stat value="34">Registros</stat><stat value="98,6 %">Pruebas <em>en verde</em></stat></stats>');
  assert.equal(body('<stats><stat value="34">Registros</stat><stat value="98,6 %">Pruebas <em>en verde</em></stat></stats>'), '<dl class="stats"><div class="stat"><dt>Registros</dt><dd>34</dd></div><div class="stat"><dt>Pruebas <em>en verde</em></dt><dd>98,6 %</dd></div></dl>');
  assert.deepEqual(messages('<stats><stat>Registros</stat><p>Uno</p></stats><stat value="1">Dos</stat>'), ['<stat> at 1:8 is missing its value attribute', '<p> at 1:30 cannot be inside <stats>, which holds only <stat>', '<stat> at 1:48 belongs inside <stats>']);
});

test('a pill is an inline status label in its tone, neutral by default', () => {
  valid('<p>Estado: <pill>Borrador</pill> <pill tone="ok">Pagado</pill></p><table><tr><td><pill tone="bad">Fallido</pill></td></tr></table>');
  assert.equal(body('<p><pill>Borrador</pill> <pill tone="ok" title="Pagado el sábado">Pagado</pill></p>'), '<p><span class="pill neutral">Borrador</span> <span class="pill ok" title="Pagado el sábado">Pagado</span></p>');
  assert.deepEqual(messages('<pill tone="green">Listo</pill>'), ['Attribute tone of <pill> at 1:7 must be neutral, accent, ok, warn or bad']);
});

test('a note is a role=note block whose tone colours its rule', () => {
  assert.equal(body('<note><p>Uno</p></note><note tone="ok"><p>Dos</p></note><note tone="bad" id="riesgo"><p>Tres</p></note>'), '<div class="note" role="note"><p>Uno</p></div><div class="note ok" role="note"><p>Dos</p></div><div class="note bad" role="note" id="riesgo"><p>Tres</p></div>');
});

test('a panel groups content on a raised surface', () => {
  valid('<panel><h3>Ficha</h3><p>Uno</p></panel>');
  assert.equal(body('<panel id="ficha"><h3>Ficha</h3></panel>'), '<div class="panel" id="ficha"><h3>Ficha</h3></div>');
});

test('expandable rows are details elements that open without a script', () => {
  const source = '<rows><details><summary><b>#2088</b> Búsqueda <pill tone="ok">Lista</pill></summary><p>Detalle.</p></details><details open><summary>Otra</summary><p>Abierta.</p></details></rows>';
  valid(source);
  assert.equal(body(source), '<div class="rows"><details><summary><b>#2088</b> Búsqueda <span class="pill ok">Lista</span></summary><p>Detalle.</p></details><details open=""><summary>Otra</summary><p>Abierta.</p></details></div>');
  assert.deepEqual(messages('<rows><p>Uno</p></rows>'), ['<p> at 1:7 cannot be inside <rows>, which holds only <details>']);
});

test('a table cell that holds a figure stays on one line, and a cell of words wraps', () => {
  const html = body('<table><tr><td>Transporte y almuerzo</td><td>120 000</td><td>−12 500 COP</td><td>98,6 %</td><td><strong>3</strong></td><td>Sábado 12 de diciembre</td></tr></table>');
  assert.equal(html, '<div class="table"><table><tr><td>Transporte y almuerzo</td><td class="num">120 000</td><td class="num">−12 500 COP</td><td class="num">98,6 %</td><td class="num"><strong>3</strong></td><td>Sábado 12 de diciembre</td></tr></table></div>');
  assert.match(pageDesign.stylesheet, /td\.num\{white-space:nowrap\}/);
  assert.match(pageDesign.stylesheet, /td\{[^}]*font-variant-numeric:tabular-nums/);
});

test('a footer closes the page with its sources', () => {
  valid('<p>Uno</p><footer><p>Fuente: recibos.</p></footer>');
  assert.equal(body('<footer><p>Fuente: recibos.</p></footer>'), '<footer><p>Fuente: recibos.</p></footer>');
});

test('columns, sidebar and grid lay out their children and stack on narrow screens', () => {
  const source = '<columns><div>Uno</div><div>Dos</div></columns><sidebar><div>Principal</div><aside>Lateral</aside></sidebar><grid><panel>A</panel><panel>B</panel></grid>';
  valid(source);
  assert.equal(body(source), '<div class="columns"><div>Uno</div><div>Dos</div></div><div class="sidebar"><div>Principal</div><aside>Lateral</aside></div><div class="grid"><div class="panel">A</div><div class="panel">B</div></div>');
  const narrow = pageDesign.stylesheet.match(/@media \(max-width:720px\)\{(.*)\}$/m)![1]!;
  assert.match(narrow, /\.columns\{grid-auto-flow:row\}/, 'columns stack');
  assert.match(narrow, /\.sidebar,\.sidebar:has\(>aside:first-child\)\{grid-template-columns:minmax\(0,1fr\)\}/, 'a sidebar stacks');
  assert.match(pageDesign.stylesheet, /\.grid\{grid-template-columns:repeat\(auto-fit,minmax\(min\(240px,100%\),1fr\)\)/, 'a grid fits one cell per row when a row has less than 240 px');
});

const charts = {
  bar: '<chart type="bar" label="Gasto por día" unit="COP"><data value="120000">Sábado</data><data value="85000">Domingo</data><data value="-9500.5">Lunes</data></chart>',
  line: '<chart type="line" label="Visitas por mes"><data value="1200">Ene</data><data value="1350">Feb</data><data value="980">Mar</data></chart>',
  donut: '<chart type="donut" label="Reparto" unit="COP"><data value="120000">Transporte</data><data value="80000">Lancha</data><data value="-5">Error</data></chart>',
};

test('a chart is an SVG image named by its label, with every value in a table for screen readers', () => {
  for (const [type, source] of Object.entries(charts)) {
    valid(source);
    const html = body(source);
    const label = /label="([^"]+)"/.exec(source)![1]!;
    assert.ok(html.startsWith(`<div class="chart ${type}">`), type);
    assert.ok(svgOf(html).includes(`role="img" aria-label="${label}"><title>${label}</title>`), `the ${type} chart is an image named ${label}`);
    assert.ok(html.includes(`<table class="sr-only"><caption>${label}</caption>`), `the ${type} chart's table is captioned ${label}`);
    assert.equal(html.includes('<script'), false);
  }
  assert.ok(body(charts.bar).includes('<tr><th scope="row">Sábado</th><td>120.000 COP</td></tr><tr><th scope="row">Domingo</th><td>85.000 COP</td></tr><tr><th scope="row">Lunes</th><td>-9.500,5 COP</td></tr>'), 'a bar chart lists each label and value');
  assert.ok(body(charts.line).includes('<tr><th scope="row">Ene</th><td>1.200</td></tr><tr><th scope="row">Feb</th><td>1.350</td></tr><tr><th scope="row">Mar</th><td>980</td></tr>'), 'a line chart lists each label and value');
  assert.ok(body(charts.donut).includes('<tr><th scope="row">Transporte</th><td>120.000 COP</td><td>60\u00a0%</td></tr><tr><th scope="row">Lancha</th><td>80.000 COP</td><td>40\u00a0%</td></tr><tr><th scope="row">Error</th><td>0 COP</td><td>0\u00a0%</td></tr>'), 'a donut lists each share and counts a value below zero as nothing');
});

test('a donut in % shows each value once, without a share that repeats it', () => {
  const source = '<chart type="donut" label="Uso" unit="%"><data value="55">Móvil</data><data value="45">Escritorio</data></chart>';
  valid(source);
  const html = body(source);
  assert.ok(html.includes('<ul aria-hidden="true" class="chart-legend"><li><span class="chart-swatch c1"></span><span>Móvil</span><b>55 %</b></li><li><span class="chart-swatch c2"></span><span>Escritorio</span><b>45 %</b></li></ul>'), 'the legend lists each value once');
  assert.ok(html.includes('<tbody><tr><th scope="row">Móvil</th><td>55 %</td></tr><tr><th scope="row">Escritorio</th><td>45 %</td></tr></tbody>'), 'the table lists each value once');
  assert.equal(svgOf(html), svgOf(body(source.replace('unit="%"', 'unit="pts"'))), 'the unit changes no mark');
});

test('a chart draws the same SVG from the same data, and different SVG from different data', () => {
  for (const source of Object.values(charts)) {
    const svg = svgOf(body(source));
    assert.equal(svgOf(body(`<h2>Otra página</h2><panel>${source.replace('<chart ', '<chart id="otro" ')}</panel>`)), svg);
    assert.notEqual(svgOf(body(source.replace('value="85000"', 'value="86000"').replace('value="1350"', 'value="1400"').replace('value="80000"', 'value="81000"'))), svg);
  }
  assert.equal(svgOf(body(charts.bar)), '<svg class="chart-marks" viewBox="0 0 100 96" preserveAspectRatio="none" width="100%" height="96" role="img" aria-label="Gasto por día"><title>Gasto por día</title><rect class="chart-track" x="0" y="7" width="100" height="18"></rect><rect class="chart-bar" x="7.34" y="7" width="92.66" height="18"></rect><rect class="chart-track" x="0" y="39" width="100" height="18"></rect><rect class="chart-bar" x="7.34" y="39" width="65.64" height="18"></rect><rect class="chart-track" x="0" y="71" width="100" height="18"></rect><rect class="chart-bar" x="0" y="71" width="7.34" height="18"></rect><path class="chart-axis" d="M7.34 0V96" vector-effect="non-scaling-stroke"></path></svg>');
});

test('a chart takes its colours from the theme tokens only', () => {
  const rules = pageDesign.stylesheet.split('\n').filter((rule) => /\.(chart|c[1-6])\b/.test(rule));
  assert.ok(rules.length > 10);
  for (const rule of rules) assert.doesNotMatch(rule, /#[0-9a-f]{3,8}\b|\b(rgba?|hsla?)\(/i, rule);
  for (const source of Object.values(charts)) assert.doesNotMatch(svgOf(body(source)), /fill=|stroke=|style=/);
});

test('the stylesheet paints only with colors the theme or the direction derives', () => {
  for (const [look, css, stylesheet] of [['theme', themeStyle(defaultTheme).css, `${pageDesign.stylesheet}\n${themeRules}`], ['direction', directionStyle(specimenDirections[0]!).css, pageDesign.stylesheet]] as const) {
    const set = new Set([...`${css}\n${stylesheet}`.matchAll(/(--[\w-]+):/g)].map(([, name]) => name));
    const read = new Set([...stylesheet.matchAll(/var\((--[\w-]+)\)/g)].map(([, name]) => name));
    assert.deepEqual([...read].filter((name) => !set.has(name)), [], `every custom property the stylesheet reads is set by the ${look}`);
    assert.doesNotMatch(stylesheet, /#[0-9a-f]{3,8}\b|\b(rgba?|hsla?|oklch|oklab)\(/i);
  }
});

test('a chart rejects data it cannot draw with a precise message', () => {
  assert.deepEqual(messages('<chart label="Gasto"><data value="1">Uno</data></chart>'), ['<chart> at 1:1 is missing its type attribute']);
  assert.deepEqual(messages('<chart type="pie" label="Gasto"><data value="1">Uno</data></chart>'), ['Attribute type of <chart> at 1:8 must be bar, line, donut, area, stacked or scatter']);
  assert.deepEqual(messages('<chart type="bar" label="Gasto"><data value="120.000,50">Uno</data></chart>'), ['Attribute value of <data> at 1:39 must be a plain number with a dot for decimals and no grouping, such as 120000 or 98.6']);
  assert.deepEqual(messages('<chart type="bar" label="Gasto"><p>Uno</p></chart><data value="1">Dos</data>'), ['<p> at 1:33 cannot be inside <chart>, which holds only <data> and <series>', '<data> at 1:51 belongs inside <chart> or <series>']);
  assert.deepEqual(messages('<chart type="bar" label="Gasto"><data value="1"><b>Uno</b></data></chart>'), ['<b> at 1:49 cannot be inside <data>, which holds only text']);
});

test('an inline SVG paints only with direction tokens, currentColor or none, and loads nothing', () => {
  const diagram = '<svg viewBox="0 0 200 80" width="200" height="80" aria-label="Flujo" xmlns="http://www.w3.org/2000/svg"><title>Flujo</title><g stroke="line" fill="surface"><rect x="2" y="2" width="80" height="40" rx="6"></rect><path d="M90 22 L120 22" stroke="accent" stroke-width="2"/></g><circle cx="150" cy="22" r="10" fill="currentColor"></circle><text x="10" y="70" fill="muted" font-size="12" text-anchor="start">Fuente</text></svg>';
  valid(diagram);
  assert.equal(body(diagram), '<svg class="diagram fill-fg" viewBox="0 0 200 80" width="200" height="80" aria-label="Flujo" role="img"><title>Flujo</title><g class="stroke-line fill-surface"><rect x="2" y="2" width="80" height="40" rx="6"></rect><path class="stroke-accent" d="M90 22 L120 22" stroke-width="2"></path></g><circle cx="150" cy="22" r="10" fill="currentColor"></circle><text class="fill-muted" x="10" y="70" font-size="12" text-anchor="start">Fuente</text></svg>');
  assert.match(pageDesign.stylesheet, /\.fill-accent\{fill:var\(--accent\)\}\.stroke-accent\{stroke:var\(--accent\)\}/);
  assert.deepEqual(messages('<svg viewBox="0 0 10 10" aria-label="X"><rect width="4" height="4" fill="#ff0000"></rect></svg>'), ['Attribute fill of <rect> at 1:68 must be fg, muted, accent, ok, warn, bad, line, surface, sunken, page, currentColor or none']);
  assert.deepEqual(messages('<svg viewBox="0 0 10 10" aria-label="X"><image href="https://example.com/a.png"></image><a href="https://example.com"><text>X</text></a><foreignObject><p>X</p></foreignObject></svg>'), [
    '<image> at 1:41 is not allowed in a page',
    '<a> at 1:89 cannot be inside <svg>, which holds only <g>, <path>, <rect>, <circle>, <ellipse>, <line>, <polyline>, <polygon>, <text>, <title> and <desc>',
    '<text> at 1:119 belongs inside <svg> or <g>',
    '<foreignObject> at 1:137 is not allowed in a page',
  ]);
  assert.deepEqual(messages('<svg viewBox="0 0 10 10" aria-label="X"><path d="M0 0" fill="url(data:image/png;base64,AAAA)" style="fill:red"></path><use href="#a"></use></svg>'), [
    'Attribute fill of <path> at 1:56 holds a data: URI, but a page embeds no bytes, so attach them as a file and name its path',
    'Attribute style of <path> at 1:95 is not allowed: a page takes its look from the platform',
    '<use> at 1:119 is not allowed in a page',
  ]);
  assert.deepEqual(messages('<svg viewBox="0 0 10 10"><rect width="4" height="4"></rect></svg>'), ['<svg> at 1:1 is missing its aria-label attribute']);
});

test('a card draws its cover, eyebrow, title, link, metadata and status, and its title is a heading rather than a tooltip', () => {
  const source = '<card title="Viaje" eyebrow="Proyecto" meta="12 dic" status="Confirmado" tone="ok" href="https://example.com/viaje" image="portada.png" id="viaje"><p>Reservado.</p></card>';
  valid(source);
  assert.equal(body(source), '<div class="card ok" id="viaje"><img class="card-image" src="data:image/png;base64,iVBORw0KGgo=" alt=""><div class="card-head"><div><p class="card-eyebrow">Proyecto</p><h3><a href="https://example.com/viaje" target="_blank" rel="noopener noreferrer">Viaje</a></h3><p class="card-meta">12 dic</p></div><span class="pill ok">Confirmado</span></div><div class="card-body"><p>Reservado.</p></div></div>');
  assert.equal(body('<card title="Solo">  </card>'), '<div class="card neutral"><div class="card-head"><div><h3>Solo</h3></div></div></div>');
  assert.deepEqual(messages('<card eyebrow="#1"><p>Sin título</p></card><card title="X" image="falta.png" href="ftp://x"></card>'), [
    '<card> at 1:1 is missing its title attribute',
    'Attribute image of <card> at 1:60 names falta.png, which is not an attached file',
    'Attribute href of <card> at 1:78 must be an http, https or mailto URL, or a #fragment',
  ]);
});

test('steps number each step on a track, and a timeline dates each event, both in their tones', () => {
  const steps = '<steps><step title="Reservar" tone="ok">Bus de las seis.</step><step>Subir.</step></steps>';
  const timeline = '<timeline><event date="10 dic 2026" title="Propuesta">Elegimos el destino.</event><event date="14 dic 2026" tone="neutral"><p>Regreso.</p></event></timeline>';
  valid(steps + timeline);
  assert.equal(body(steps), '<ol class="steps"><li class="step ok"><p class="step-title">Reservar</p>Bus de las seis.</li><li class="step accent">Subir.</li></ol>');
  assert.equal(body(timeline), '<ol class="timeline"><li class="event accent"><p class="event-date">10 dic 2026</p><p class="event-title">Propuesta</p>Elegimos el destino.</li><li class="event neutral"><p class="event-date">14 dic 2026</p><p>Regreso.</p></li></ol>');
  assert.deepEqual(messages('<step>Uno</step><steps><li>Dos</li></steps><timeline><event>Tres</event></timeline>'), [
    '<step> at 1:1 belongs inside <steps>',
    '<li> at 1:24 belongs inside <ul> or <ol>',
    '<event> at 1:54 is missing its date attribute',
  ]);
});

test('a callout is a note with the icon and color of its tone, info by default', () => {
  valid('<callout title="Dato">Uno</callout><callout tone="tip"><p>Dos</p></callout>');
  const html = body('<callout title="Dato">El parqueadero cobra por hora.</callout>');
  assert.match(html, /^<div class="callout info" role="note"><svg class="callout-icon" viewBox="0 0 24 24" aria-hidden="true"[^>]*><path d="[^"]+"><\/path><\/svg><div><p class="callout-title">Dato<\/p>El parqueadero cobra por hora\.<\/div><\/div>$/);
  const icons = new Set(['info', 'ok', 'warn', 'bad', 'tip'].map((tone) => /<path d="([^"]+)"/.exec(body(`<callout tone="${tone}">X</callout>`))![1]));
  assert.equal(icons.size, 5, 'each tone draws its own icon');
  assert.deepEqual(messages('<callout tone="neutral">X</callout>'), ['Attribute tone of <callout> at 1:10 must be info, ok, warn, bad or tip']);
});

test('tabs show without scripts as stacked sections, each titled by its label', () => {
  const source = '<tabs><tab label="pnpm"><code lang="shell">pnpm add x</code></tab><tab label="npm"><p>npm install x</p></tab></tabs>';
  valid(source);
  const html = body(source);
  assert.deepEqual([...html.matchAll(/<section class="tab"><h3 class="tab-label">([^<]+)<\/h3>/g)].map(([, label]) => label), ['pnpm', 'npm']);
  assert.ok(html.endsWith('<section class="tab"><h3 class="tab-label">npm</h3><p>npm install x</p></section></div>'));
  assert.deepEqual(messages('<tabs><tab>Uno</tab><p>Dos</p></tabs><tab label="Tres">x</tab>'), [
    '<tab> at 1:7 is missing its label attribute',
    '<p> at 1:21 cannot be inside <tabs>, which holds only <tab>',
    '<tab> at 1:38 belongs inside <tabs>',
  ]);
});

test('a meter shows its label, its share as a percentage and a bar drawn to that share', () => {
  valid('<meter value="3" max="8" tone="warn" size="sm">Tareas</meter><meter value="72"><b>Cobertura</b></meter>');
  assert.equal(body('<meter value="3" max="8" tone="warn" size="sm">Tareas</meter>'), '<div class="meter warn sm"><p class="meter-label"><span>Tareas</span><b>37,5\u{a0}%</b></p><svg class="meter-bar" viewBox="0 0 100 1" preserveAspectRatio="none" aria-hidden="true"><rect class="meter-track" width="100" height="1"></rect><rect class="meter-fill" width="37.5" height="1"></rect></svg></div>');
  assert.match(body('<meter value="140">Exceso</meter>'), /^<div class="meter accent">.*<b>100\u{a0}%<\/b>.*<rect class="meter-fill" width="100"/u);
  assert.match(body('<meter value="-5">Nada</meter>'), /<rect class="meter-fill" width="0"/);
  assert.deepEqual(messages('<meter value="72 %">A</meter><meter value="1" max="0">B</meter><meter>C</meter>'), [
    'Attribute value of <meter> at 1:8 must be a number',
    'Attribute max of <meter> at 1:47 must be a number above zero',
    '<meter> at 1:64 is missing its value attribute',
  ]);
});

test('a tree nests each line under the closest line above it with less indentation', () => {
  valid('<tree>src/\n  index.ts</tree>');
  assert.deepEqual(messages('<tree><b>src</b></tree>'), ['<b> at 1:7 cannot be inside <tree>, which holds only text']);
  assert.equal(body('<tree>\n  src/\n    page/\n      index.ts  # entrada &amp; salida\n    a.ts\n  README.md\n</tree>'), '<div class="tree"><ul><li><span class="tree-folder">src/</span><ul><li><span class="tree-folder">page/</span><ul><li>index.ts<span class="tree-note">entrada &amp; salida</span></li></ul></li><li>a.ts</li></ul></li><li>README.md</li></ul></div>');
});

test('compare sets its sides next to each other, each under its label', () => {
  const source = '<compare><side label="Antes" tone="bad"><p>A mano.</p></side><side label="Después">Solo.</side></compare>';
  valid(source);
  assert.equal(body(source), '<div class="compare"><section class="side bad"><p class="side-label">Antes</p><p>A mano.</p></section><section class="side neutral"><p class="side-label">Después</p>Solo.</section></div>');
  assert.deepEqual(messages('<compare><div>X</div></compare><side>Y</side>'), ['<div> at 1:10 cannot be inside <compare>, which holds only <side>', '<side> at 1:32 belongs inside <compare>', '<side> at 1:32 is missing its label attribute']);
});

test('a table of contents links every h2 by an id the platform gives it, keeping the ids the author wrote', () => {
  const source = '<toc></toc><h2>Instalación rápida</h2><section><h2 id="propio">Otra <em>sección</em></h2></section><h2>Instalación rápida</h2><h2 id="instalacion-rapida-2">Choque</h2><h2>2026</h2><h3>No entra</h3>';
  valid(source);
  const html = body(source);
  assert.equal(html.slice(0, html.indexOf('</nav>') + 6), '<nav class="toc" aria-label="Contenido"><p class="toc-title" aria-hidden="true">Contenido</p><ol><li><a href="#instalacion-rapida">Instalación rápida</a></li><li><a href="#propio">Otra sección</a></li><li><a href="#instalacion-rapida-3">Instalación rápida</a></li><li><a href="#instalacion-rapida-2">Choque</a></li><li><a href="#seccion-2026">2026</a></li></ol></nav>');
  assert.deepEqual([...html.matchAll(/<h2 id="([^"]+)">/g)].map(([, id]) => id), ['instalacion-rapida', 'propio', 'instalacion-rapida-3', 'instalacion-rapida-2', 'seccion-2026']);
  const long = '2026 roadmap for the platform migration and the new design system review';
  const anchored = body(`<toc></toc><h2>${long}</h2><h2>${long}</h2><h2><svg aria-label="i" viewBox="0 0 1 1"><title>Icono</title></svg>Real</h2>`);
  const ids = [...anchored.matchAll(/<h2 id="([^"]+)"/g)].map((match) => match[1]!);
  assert.deepEqual([...anchored.matchAll(/<a href="#([^"]+)"/g)].map((match) => match[1]), ids, 'every toc link names the id its heading carries');
  assert.deepEqual(ids.map((id) => id.length <= 64), [true, true, true], 'a long heading repeated still takes an id within 64 characters');
  assert.match(anchored, /<li><a href="#real">Real<\/a><\/li>/, 'the toc takes the shown text of a heading, without an icon title');
  assert.equal(body('<h2>Sin índice</h2>'), '<h2>Sin índice</h2>', 'a page without a toc keeps its headings as written');
  assert.equal(body('<toc/><p>Sin secciones</p>'), '<p>Sin secciones</p>', 'a toc without h2 headings draws nothing');
  assert.deepEqual(messages('<toc>Índice</toc>'), ['Text at 1:6 cannot be inside <toc>, which holds nothing']);
});

test('the common attributes take only their values, and each component rejects one it does not take by name', () => {
  valid('<grid><panel variant="subtle" span="2">A</panel><card title="B" variant="solid" tone="accent" size="lg" span="3">B</card><callout variant="outline" span="1">C</callout></grid>');
  assert.equal(body('<grid><panel variant="outline" span="2">A</panel><panel span="1">B</panel></grid>'), '<div class="grid"><div class="panel outline span-2 neutral">A</div><div class="panel">B</div></div>');
  assert.equal(body('<card title="B" variant="solid" tone="accent" size="lg" span="3"></card>'), '<div class="card accent solid lg span-3"><div class="card-head"><div><h3>B</h3></div></div></div>');
  assert.deepEqual(messages('<panel tone="ok">A</panel><card title="B" size="xl" span="4" variant="ghost"></card><steps><step size="sm">C</step></steps>'), [
    'Attribute tone of <panel> at 1:8 is not allowed; <panel> takes id, title, lang, variant and span',
    'Attribute size of <card> at 1:43 must be sm, md or lg',
    'Attribute span of <card> at 1:53 must be 1, 2 or 3',
    'Attribute variant of <card> at 1:62 must be subtle, solid or outline',
    'Attribute size of <step> at 1:98 is not allowed; <step> takes id, title, lang and tone',
  ]);
});

// A page with a bar chart adds one rule, which lets a long label yield to the bars on a phone; without it the page serves the captured bytes.
const withoutBarRule = (html: string) => {
  assert.equal(html.split(`${barStyle}\n`).length, 2, 'a page with a bar chart carries the label rule once');
  return html.replace(`${barStyle}\n`, '');
};

test('a page carries the CSS of a component only when it uses it, so a page without the new components serves as before', async () => {
  const plain = document('<panel><p>Uno</p></panel>');
  for (const style of [componentStyles.cardStyle, componentStyles.toneStyle, componentStyles.variantStyle, componentStyles.spanStyle, componentStyles.tocStyle]) assert.equal(plain.includes(style), false);
  assert.equal(plain.includes('position:sticky'), false, 'only a page with a toc carries the sticky toc rule');
  const used = document('<toc></toc><h2>A</h2><grid><card title="B" variant="subtle">C</card><card title="D">E</card></grid>');
  for (const style of [componentStyles.tocStyle, componentStyles.toneStyle, componentStyles.cardStyle, componentStyles.variantStyle]) assert.equal(used.split(style).length, 2, 'each style once');
  assert.equal(used.includes(componentStyles.spanStyle), false);
  assert.equal(plain.includes('--accent-solid:'), false, 'only a page with a variant carries the dark solid fills');
  assert.equal(used.split('--accent-solid:').length, 3, 'a page with a variant sets the dark solid fills once, in the system and the forced dark rule');
  // Captured at 0611d31, before the new components, by rendering this fixture's page in each look.
  const golden = JSON.parse(await readFile(new URL('fixtures/component-renders.json', import.meta.url), 'utf8')) as { page: string; looks: Record<string, object>; renders: Record<string, string> };
  const digest = (text: string) => createHash('sha256').update(text).digest('hex');
  const served: Record<string, string> = {};
  for (const [name, look] of Object.entries(golden.looks)) {
    const snapshot = { metadata: { title: 'Componentes', description: '' }, content: { kind: 'page' as const, text: golden.page, ...look }, files: [] };
    for (const theme of [undefined, 'light', 'dark'] as const) served[`${name}/${theme ?? 'system'}`] = digest(withoutBarRule(renderPage(snapshot, { theme })));
    served[`publication/${name}`] = digest(withoutBarRule(publicationContent(snapshot, false, 'render').document));
  }
  assert.deepEqual(served, golden.renders);
});

test('the component styles paint only with tokens the theme, the direction or the tone sets', () => {
  const css = Object.values(componentStyles).filter((value): value is string => typeof value === 'string').join('\n');
  const set = new Set([...`${themeStyle(defaultTheme).css}\n${contentLook({ theme: defaultTheme }, '').solid()}\n${directionStyle(specimenDirections[0]!).css}\n${pageDesign.stylesheet}\n${css}`.matchAll(/(--[\w-]+):/g)].map(([, name]) => name));
  const read = new Set([...css.matchAll(/var\((--[\w-]+)\)/g)].map(([, name]) => name));
  assert.deepEqual([...read].filter((name) => !set.has(name)), []);
  assert.doesNotMatch(css, /#[0-9a-f]{3,8}\b|\b(rgba?|hsla?|oklch|oklab)\(/i);
});

test('a reference page written with the new components is smaller than the same page written with today\'s', async () => {
  const [today, components] = await Promise.all(['today', 'components'].map((name) => readFile(new URL(`fixtures/reference-page-${name}.html`, import.meta.url), 'utf8')));
  valid(today!);
  valid(components!);
  const bytes = (text: string) => Buffer.byteLength(text);
  assert.ok(bytes(components!) <= bytes(today!), `${bytes(components!)} bytes with the components against ${bytes(today!)} today`);
});

test('a code inside a new component follows the block rule: a block where it stands among blocks, inline code beside text', () => {
  for (const source of ['<tabs><tab label="a"><code lang="sh">pnpm i</code></tab></tabs>', '<card title="t"><code lang="ts">const a = 1;</code></card>', '<steps><step title="s"><code lang="sh">pnpm i</code></step></steps>', '<compare><side label="a"><code lang="ts">a</code></side></compare>']) assert.match(body(source), /<figure class="code/, source);
  for (const source of ['<steps><step title="s">Corre <code lang="en">x</code> ahora</step></steps>', '<callout title="x"><p>Usa <code lang="en">x</code></p></callout>']) assert.doesNotMatch(body(source), /class="code/, source);
  for (const source of ['<tabs><tab label="a"><code lang="en">hello</code></tab></tabs>', '<card title="t"><code lang="en">hello</code></card>', '<steps><step title="s"><code lang="en">hello</code></step></steps>', '<compare><side label="a"><code lang="en">hello</code></side></compare>']) {
    valid(source);
    assert.match(body(source), /<code lang="en">hello<\/code>/, `${source} keeps a human language tag inline`);
    assert.doesNotMatch(document(source), /th-code/, `${source} carries no code stylesheet`);
  }
  assert.deepEqual(messages('<steps><step title="s">Corre <code lang="sh" lines>x</code></step></steps>').map((message) => message.replace(/ at \d+:\d+/, '')), ['Attribute lines of <code> is not allowed, because this <code> is inline: a <code> is a block only when it holds only text and stands among blocks, outside <p> and <pre> and with no text or inline element beside it']);
});
