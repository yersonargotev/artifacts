import assert from 'node:assert/strict';
import { test } from 'node:test';
import { accents, grounds, pageThemes } from '../packages/contracts/src/index.ts';
import { pageChartTypes } from '../packages/contracts/src/page.ts';
import { chartStyle } from '../packages/artifacts/src/page/chart.ts';
import { renderPage, validatePage } from '../packages/artifacts/src/page/index.ts';
import { contrast, directionSeries, palette, seriesGap, themePalette, themeSeries } from '../packages/artifacts/src/page/palette.ts';

const page = (text: string) => renderPage({ metadata: { title: 'Prueba', description: '' }, content: { kind: 'page', text }, files: [] });
const body = (text: string) => {
  const html = page(text);
  return html.slice(html.indexOf('<main class="page">') + 19, html.lastIndexOf('</main>'));
};
const messages = (text: string) => validatePage(text, []).map(({ message }) => message);
const valid = (text: string) => assert.deepEqual(messages(text), [], text);
const svgOf = (html: string) => html.slice(html.indexOf('<svg'), html.indexOf('</svg>') + 6);
const months = (values: number[]) => values.map((value, index) => `<data value="${value}">${['Ene', 'Feb', 'Mar'][index]}</data>`).join('');

const charts = {
  bar: '<chart type="bar" label="Gasto" unit="COP"><data value="120000">Sábado</data><data value="-9500.5">Lunes</data></chart>',
  line: `<chart type="line" label="Visitas"><series name="Web">${months([820, 910, 870])}</series><series name="Móvil">${months([540, 620])}</series></chart>`,
  donut: '<chart type="donut" label="Reparto"><data value="3">Uno</data><data value="1">Dos</data></chart>',
  area: `<chart type="area" label="Horas" unit="h"><series name="Diseño">${months([32, 40, -4])}</series><series name="Soporte">${months([20, 18, 26])}</series></chart>`,
  stacked: '<chart type="stacked" label="Gasto por día" unit="COP"><series name="Transporte"><data value="60000">Sábado</data><data value="25000">Domingo</data></series><series name="Comida"><data value="45000">Sábado</data></series></chart>',
  scatter: '<chart type="scatter" label="Precio y distancia" unit="COP"><series name="Hoteles"><data x="0.4" value="210000">Lago</data><data x="4" value="120000">Montaña</data></series><series name="Hostales"><data x="1.5" value="70000"></data></series></chart>',
};

test('every chart type draws from <data> alone or from <series>, and its source validates', () => {
  assert.deepEqual(Object.keys(charts), [...pageChartTypes]);
  for (const source of Object.values(charts)) valid(source);
  valid('<chart type="area" label="Horas"><data value="3">Uno</data><data value="5">Dos</data></chart>');
  valid('<chart type="scatter" label="Puntos"><data x="1" value="3">Uno</data><data x="2" value="5"></data></chart>');
});

test('a chart of several series draws each in its own color, names them in a legend, and lists every value under its series for screen readers', () => {
  const html = body(charts.line);
  assert.ok(html.startsWith('<div class="chart line">'));
  assert.ok(html.includes('<ul aria-hidden="true" class="chart-key"><li><span class="chart-swatch s1"></span><span>Web</span></li><li><span class="chart-swatch s2"></span><span>Móvil</span></li></ul>'), 'the legend names each series beside its color');
  assert.ok(html.includes('<div class="sr-only"><table><caption>Visitas</caption><thead><tr><td></td><th scope="col">Web</th><th scope="col">Móvil</th></tr></thead><tbody><tr><th scope="row">Ene</th><td>820</td><td>540</td></tr><tr><th scope="row">Feb</th><td>910</td><td>620</td></tr><tr><th scope="row">Mar</th><td>870</td><td>sin dato</td></tr></tbody></table></div>'), 'the table heads each column with its series and says where a series has no value');
  const svg = svgOf(html);
  assert.match(svg, /<path class="chart-trace s1" d="M50 [\d.]+L150 [\d.]+L250 [\d.]+"/);
  assert.match(svg, /<path class="chart-trace s2" d="M50 [\d.]+L150 [\d.]+"/, 'a missing value ends the line rather than drawing a slope to nothing');
  assert.ok(svg.includes('role="img" aria-label="Visitas"><title>Visitas</title>'));
});

test('area and stacked bars stack only values above zero and show each total, and a scatter lists each point with its x', () => {
  const area = body(charts.area);
  assert.ok(area.startsWith('<div class="chart line area">'));
  assert.ok(area.includes('<li>58 h</li><li>0 h</li>'), 'the scale runs from zero to the highest stack');
  assert.ok(area.includes('<tr><th scope="row">Mar</th><td>-4 h</td><td>26 h</td><td>26 h</td></tr>'), 'the table keeps the value written and totals what the stack draws');
  assert.equal(svgOf(area).match(/class="chart-band s\d"/g)!.length, 2);
  const stacked = body(charts.stacked);
  assert.ok(stacked.startsWith('<div class="chart bar stacked">'));
  assert.ok(stacked.includes('<ol aria-hidden="true" class="chart-values"><li>105.000 COP</li><li>25.000 COP</li></ol>'), 'each bar shows its total');
  assert.ok(svgOf(stacked).includes('<rect class="chart-track" x="0" y="7" width="100" height="18"></rect><rect class="chart-segment s1" x="0" y="7" width="57.14" height="18"></rect><rect class="chart-segment s2" x="57.14" y="7" width="42.86" height="18"></rect>'), 'the segments of a bar follow each other on its track');
  assert.ok(stacked.includes('<thead><tr><td></td><th scope="col">Transporte</th><th scope="col">Comida</th><th scope="col">Total</th></tr></thead>'));
  const scatter = body(charts.scatter);
  assert.ok(scatter.startsWith('<div class="chart line scatter">'));
  assert.ok(scatter.includes('<thead><tr><th scope="col">Punto</th><th scope="col">Serie</th><th scope="col">x</th><th scope="col">y</th></tr></thead><tbody><tr><th scope="row">Lago</th><td>Hoteles</td><td>0,4</td><td>210.000 COP</td></tr><tr><th scope="row">Montaña</th><td>Hoteles</td><td>4</td><td>120.000 COP</td></tr><tr><th scope="row">Punto 1</th><td>Hostales</td><td>1,5</td><td>70.000 COP</td></tr></tbody>'), 'each point is a row with its series, x and value, and a point without a label gets a number');
  assert.ok(scatter.includes('<ol aria-hidden="true" class="chart-xscale"><li>0,4</li><li>4</li></ol>'));
  assert.equal(svgOf(scatter).match(/M[\d.]+ [\d.]+h0/g)!.length, 3, 'a dot per point');
});

test('a chart of one series keeps the markup it had before series, and only a chart that needs them carries the series styles', () => {
  const plain = '<chart type="line" label="Visitas"><data value="1">Ene</data><data value="2">Feb</data></chart>';
  for (const source of [plain, charts.bar, charts.donut]) {
    const html = page(source);
    assert.equal(html.includes(chartStyle), false, source);
    assert.equal(html.includes('--s1:'), false, source);
  }
  for (const source of [charts.line, charts.area, charts.stacked, charts.scatter, '<chart type="area" label="A"><data value="1">B</data></chart>']) {
    const html = page(source);
    assert.equal(html.split(chartStyle).length, 2, `${source} carries the chart styles once`);
    assert.match(html, /:root\{--s1:#[0-9a-f]{6};--s2:[^}]*--s6:#[0-9a-f]{6}\}/, 'the series colors in light');
    assert.match(html, /:root\[data-theme=dark\]\{--s1:#[0-9a-f]{6};/, 'the series colors in dark');
  }
});

test('a chart rejects series and points it cannot draw with a precise message', () => {
  const seven = Array.from({ length: 7 }, (_, index) => `<series name="S${index}"><data value="1">A</data></series>`).join('');
  assert.deepEqual(messages('<chart type="line" label="A"><data value="1">B</data><series name="C"><data value="2">B</data></series></chart>'), ['<chart> at 1:1 holds both <data> and <series>; put every <data> inside a <series>, or write no <series> for a single series']);
  assert.deepEqual(messages('<chart type="bar" label="A"><series name="B"><data value="1">C</data></series><series name="D"><data value="2">C</data></series></chart>'), ['<chart> at 1:1 holds 2 <series>, but a bar chart draws one; use type line, area, stacked or scatter for several']);
  assert.deepEqual(messages(`<chart type="line" label="A">${seven}</chart>`), ['<chart> at 1:1 holds 7 <series>, but a chart tells at most 6 apart']);
  assert.deepEqual(messages('<chart type="scatter" label="A"><data value="1">B</data><data x="2" value="1">C</data></chart>'), ['<data> at 1:33 is missing its x attribute, which every point of a scatter chart needs']);
  assert.deepEqual(messages('<chart type="line" label="A"><data x="1" value="1">C</data></chart>'), ['<data> at 1:30 takes x only in a scatter chart, and this chart is line']);
  for (const type of pageChartTypes) assert.deepEqual(messages(`<chart type="${type}" label="A"><series name="B"><data${type === 'scatter' ? ' x="1"' : ''} value="1">C</data></series></chart>`), ['<chart> at 1:1 holds one <series>, whose name a chart shows only beside other series; write its <data> straight inside <chart> and let the chart\'s label name it'], `a lone series in a ${type} chart`);
  assert.deepEqual(messages('<chart type="scatter" label="A"><data x="1,5" value="1">B</data></chart>'), ['Attribute x of <data> at 1:39 must be a plain number with a dot for decimals and no grouping, such as 120000 or 98.6']);
  assert.deepEqual(messages('<chart type="line" label="A"><series><data value="1">B</data></series><series name="D"><data value="2">B</data></series></chart><series name="C"></series>'), ['<series> at 1:30 is missing its name attribute', '<series> at 1:129 belongs inside <chart>']);
});

// The platform names its own marks with class, makes the drawing an image with role and stretches it with preserveAspectRatio; a donut also measures its ring with pathLength and starts each slice with stroke-dashoffset, as it did before series. An author may write none of these, so the page validator flags them and nothing else.
const platformOnly = /^Attribute (class|role|preserveaspectratio|pathlength|stroke-dashoffset) of <\w+> at \d+:\d+ is not allowed;/;

test('every chart type draws SVG within the page allowlist, painting through classes and never with style, fill or stroke values', () => {
  for (const [type, source] of Object.entries(charts)) {
    const svg = svgOf(body(source));
    assert.deepEqual(messages(svg).filter((message) => !platformOnly.test(message)), [], type);
    assert.doesNotMatch(svg, /\s(fill|stroke|style|tabindex|data-[\w-]+)=/, type);
  }
});

test('the series colors take the accent first, keep every pair apart in OKLab, and reach 3:1 on every background, in every theme, accent and direction, light and dark', () => {
  const oklab = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((start) => { const c = Number.parseInt(hex.slice(start, start + 2), 16) / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }) as [number, number, number];
    const [l, m, s] = [0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b, 0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b, 0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b].map(Math.cbrt) as [number, number, number];
    return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
  };
  const looks = [
    ...pageThemes.flatMap(({ name, accents: themeAccents }) => themeAccents.flatMap((accent) => (['light', 'dark'] as const).map((appearance) => ({ label: `${name}/${accent}/${appearance}`, series: themeSeries(name, accent, appearance), colors: themePalette(name, accent, appearance) })))),
    ...grounds.flatMap((ground) => accents.flatMap((accent) => (['light', 'dark'] as const).map((appearance) => ({ label: `${ground}/${accent}/${appearance}`, series: directionSeries({ ground, accent }, appearance), colors: palette({ ground, accent }, appearance) })))),
  ];
  const belowAim: string[] = [];
  for (const { label, series, colors } of looks) {
    assert.equal(series.length, 6, label);
    assert.equal(series[0], colors.accent, `${label} starts with the accent`);
    for (const color of series) for (const background of [colors.page, colors.surface, colors.sunken]) assert(contrast(color, background) >= 3, `${label} ${color} on ${background}`);
    let nearest = Infinity;
    for (const [index, color] of series.entries()) for (const other of series.slice(index + 1)) {
      const [a, b] = [oklab(color), oklab(other)];
      const apart = Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!);
      assert(apart >= seriesGap.floor, `${label} tells ${color} from ${other} (${apart.toFixed(3)} apart)`);
      nearest = Math.min(nearest, apart);
    }
    if (nearest < seriesGap.aim) belowAim.push(label);
  }
  assert.deepEqual(belowAim, ['catppuccin/flamingo/dark'], 'every look keeps its series the aimed distance apart, but Catppuccin Mocha with flamingo, whose pastels allow no more than the floor');
  assert.deepEqual(themeSeries('editorial', 'indigo', 'light'), ['#6c72dd', '#c55f1d', '#be5590', '#2e9848', '#008fab', '#928100'], 'editorial indigo keeps violet out, which stood 0.066 from the accent');
  assert.deepEqual(themeSeries('catppuccin', 'blue', 'dark').slice(0, 3), ['#89b4fa', '#fab387', '#94e2d5'], 'Catppuccin follows its chart series: blue, peach, teal');
});
