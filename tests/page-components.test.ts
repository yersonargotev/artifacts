import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pageComponents } from '../packages/contracts/src/page.ts';
import { defaultTheme, directionStyle, pageDesign, renderPage, specimenDirections, themeStyle, validatePage } from '../packages/artifacts/src/page/index.ts';
import { themeRules } from '../packages/artifacts/src/page/design.ts';
import { specimen } from '../packages/artifacts/src/page/specimen.ts';
import { vocabulary } from '../packages/artifacts/src/page/vocabulary.ts';

const body = (text: string) => {
  const html = renderPage({ metadata: { title: 'Prueba', description: '' }, content: { kind: 'page', text }, files: [] });
  return html.slice(html.indexOf('<main class="page">') + 19, html.lastIndexOf('</main>'));
};
const messages = (text: string) => validatePage(text, []).map(({ message }) => message);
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
  valid(specimen.content.text);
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
  assert.deepEqual(messages('<chart type="pie" label="Gasto"><data value="1">Uno</data></chart>'), ['Attribute type of <chart> at 1:8 must be bar, line or donut']);
  assert.deepEqual(messages('<chart type="bar" label="Gasto"><data value="120.000,50">Uno</data></chart>'), ['Attribute value of <data> at 1:39 must be a plain number with a dot for decimals and no grouping, such as 120000 or 98.6']);
  assert.deepEqual(messages('<chart type="bar" label="Gasto"><p>Uno</p></chart><data value="1">Dos</data>'), ['<p> at 1:33 cannot be inside <chart>, which holds only <data>', '<data> at 1:51 belongs inside <chart>']);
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
