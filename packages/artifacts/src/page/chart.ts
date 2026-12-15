import { pageChartSeriesLimit, type PageChartType } from '@yargote/artifacts-contracts/page';
import { escapeText, tag } from './html.ts';

type Chart = { readonly type: PageChartType; readonly label: string; readonly unit?: string; readonly data: readonly { readonly label: string; readonly value: number }[] };
export type ChartPoint = { readonly label: string; readonly value: number; readonly x?: number };
/** A series without a name is the one series of a chart written with `<data>` alone. */
export type ChartSeries = { readonly name?: string; readonly data: readonly ChartPoint[] };
type Plot = Omit<Chart, 'data'> & { readonly series: readonly ChartSeries[] };

// A page is in Spanish, so its figures use Spanish grouping and decimals.
const number = new Intl.NumberFormat('es', { maximumFractionDigits: 2, useGrouping: 'always' });
export const percent = new Intl.NumberFormat('es', { style: 'percent', maximumFractionDigits: 1 });
const coordinate = (value: number) => String(Math.round(value * 100) / 100);
const list = (className: string, items: string[]) => `<ol aria-hidden="true" class="${className}">${items.join('')}</ol>`;
const item = (text: string) => `<li>${escapeText(text)}</li>`;

function marks({ label }: Pick<Chart, 'label'>, attributes: [string, string][], inner: string) {
  return tag('svg', [...attributes, ['role', 'img'], ['aria-label', label]], `<title>${escapeText(label)}</title>${inner}`);
}

// A table of several series heads each column with its series, so a screen reader names the series of every value.
// A table is never narrower than its columns, so a wide one hides inside a box of its own rather than widening the page.
function table({ label }: Pick<Chart, 'label'>, rows: string[][], head?: string[]) {
  const columns = head ? `<thead><tr>${head.map((cell) => cell ? `<th scope="col">${escapeText(cell)}</th>` : '<td></td>').join('')}</tr></thead>` : '';
  const drawn = `<table${head ? '' : ' class="sr-only"'}><caption>${escapeText(label)}</caption>${columns}<tbody>${rows.map(([name, ...cells]) => `<tr><th scope="row">${escapeText(name!)}</th>${cells.map((cell) => `<td>${escapeText(cell)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
  return head ? `<div class="sr-only">${drawn}</div>` : drawn;
}

const rowHeight = 32;

function bar(chart: Chart, shown: (value: number) => string) {
  const values = chart.data.map(({ value }) => value);
  const low = Math.min(0, ...values);
  const span = Math.max(0, ...values) - low || 1;
  const x = (value: number) => ((value - low) / span) * 100;
  const height = chart.data.length * rowHeight;
  const bars = values.map((value, index) => {
    const y = index * rowHeight + 7;
    return `<rect class="chart-track" x="0" y="${y}" width="100" height="18"></rect><rect class="chart-bar" x="${coordinate(Math.min(x(0), x(value)))}" y="${y}" width="${coordinate(Math.abs(x(value) - x(0)))}" height="18"></rect>`;
  }).join('');
  const axis = low < 0 ? `<path class="chart-axis" d="M${coordinate(x(0))} 0V${height}" vector-effect="non-scaling-stroke"></path>` : '';
  return [
    list('chart-labels', chart.data.map(({ label }) => item(label))),
    marks(chart, [['class', 'chart-marks'], ['viewBox', `0 0 100 ${height}`], ['preserveAspectRatio', 'none'], ['width', '100%'], ['height', String(height)]], bars + axis),
    list('chart-values', values.map((value) => item(shown(value)))),
    table(chart, chart.data.map(({ label, value }) => [label, shown(value)])),
  ].join('');
}

function line(chart: Chart, shown: (value: number) => string) {
  const values = chart.data.map(({ value }) => value);
  let [low, high] = [Math.min(...values), Math.max(...values)];
  if (low === high) [low, high] = [low - 1, high + 1];
  const width = values.length * 100;
  // Each point sits at the centre of an equal column, so the labels under the chart line up with it at any width.
  const points = values.map((value, index) => [index * 100 + 50, 92 - ((value - low) / (high - low)) * 84] as const);
  const path = points.map(([px, py]) => `${coordinate(px)},${coordinate(py)}`).join(' ');
  const step = Math.ceil(values.length / 6);
  return [
    list('chart-scale', [item(shown(high)), item(shown(low))]),
    marks(chart, [['class', 'chart-marks'], ['viewBox', `0 0 ${width} 100`], ['preserveAspectRatio', 'none'], ['width', '100%'], ['height', '160']], [
      `<path class="chart-grid" d="M0 8H${width}M0 50H${width}M0 92H${width}" vector-effect="non-scaling-stroke"></path>`,
      `<polygon class="chart-area" points="50,100 ${path} ${width - 50},100"></polygon>`,
      `<polyline class="chart-line" points="${path}" vector-effect="non-scaling-stroke"></polyline>`,
      `<path class="chart-dot" d="${points.map(([px, py]) => `M${coordinate(px)} ${coordinate(py)}h0`).join('')}" vector-effect="non-scaling-stroke"></path>`,
    ].join('')),
    list('chart-labels', chart.data.map(({ label }, index) => `<li>${index % step ? '' : `<span>${escapeText(label)}</span>`}</li>`)),
    table(chart, chart.data.map(({ label, value }) => [label, shown(value)])),
  ].join('');
}

function donut(chart: Chart, shown: (value: number) => string) {
  const values = chart.data.map(({ value }) => Math.max(0, value));
  const total = values.reduce((sum, value) => sum + value, 0);
  const shares = values.map((value) => (total ? value / total : 0));
  let start = 0;
  const slices = shares.map((share, index) => {
    const from = start;
    start += share * 100;
    if (!share) return '';
    const length = values.length > 1 && share * 100 > 1 ? share * 100 - 0.6 : share * 100;
    return `<circle class="chart-slice c${(index % 6) + 1}" cx="60" cy="60" r="46" pathLength="100" stroke-dasharray="${coordinate(length)} ${coordinate(100 - length)}" stroke-dashoffset="${coordinate(-from)}" transform="rotate(-90 60 60)"></circle>`;
  }).join('');
  const sum = number.format(total);
  const center = `<text class="chart-total" x="60" y="60" text-anchor="middle" dominant-baseline="central" font-size="${coordinate(Math.min(18, 100 / sum.length))}">${escapeText(sum)}</text>`;
  // A value in % already reads as a share, so the computed share would only repeat it.
  const withShare = chart.unit !== '%';
  const legend = chart.data.map(({ label }, index) => `<li><span class="chart-swatch c${(index % 6) + 1}"></span><span>${escapeText(label)}</span><b>${escapeText(shown(values[index]!))}</b>${withShare ? `<span>${escapeText(percent.format(shares[index]!))}</span>` : ''}</li>`).join('');
  return [
    marks(chart, [['class', 'chart-marks'], ['viewBox', '0 0 120 120'], ['width', '160'], ['height', '160']], `<circle class="chart-ring" cx="60" cy="60" r="46"></circle>${slices}${center}`),
    `<ul aria-hidden="true" class="chart-legend">${legend}</ul>`,
    table(chart, chart.data.map(({ label }, index) => [label, shown(values[index]!), ...(withShare ? [percent.format(shares[index]!)] : [])])),
  ].join('');
}

// Each series takes one of the theme's six series colors, which the series style sets as --s1 to --s6.
const tint = (index: number) => `s${(index % pageChartSeriesLimit) + 1}`;
const missing = 'sin dato';

/** The legend of a chart with several series; the screen-reader table already names each series. */
function key({ series }: Plot) {
  return series.length > 1 ? `<ul aria-hidden="true" class="chart-key">${series.map(({ name }, index) => `<li><span class="chart-swatch ${tint(index)}"></span><span>${escapeText(name ?? '')}</span></li>`).join('')}</ul>` : '';
}

/**
 * The labels of a chart's series in order of first appearance, and each series' value at each label, if it has one.
 * A label a series repeats is a new column, so one series with repeated labels draws every value.
 */
function columns(series: readonly ChartSeries[]) {
  const labels: string[] = [];
  const keys = new Map<string, number>();
  const rows = series.map(({ data }) => {
    const seen = new Map<string, number>();
    const row = new Map<number, number>();
    for (const { label, value } of data) {
      const occurrence = seen.get(label) ?? 0;
      seen.set(label, occurrence + 1);
      const key = `${occurrence} ${label}`;
      if (!keys.has(key)) {
        keys.set(key, labels.length);
        labels.push(label);
      }
      row.set(keys.get(key)!, value);
    }
    return row;
  });
  return { labels, values: rows.map((row) => labels.map((_, column) => row.get(column))) };
}

/** The table of a chart whose series share labels: one row per label and one column per series, with the total of a stack. */
function seriesTable(plot: Plot, labels: readonly string[], values: readonly (number | undefined)[][], shown: (value: number) => string, totals?: readonly number[]) {
  if (plot.series.length === 1) return table(plot, labels.map((label, column) => [label, values[0]![column] === undefined ? missing : shown(values[0]![column]!)]));
  const head = ['', ...plot.series.map(({ name }) => name ?? ''), ...(totals ? ['Total'] : [])];
  return table(plot, labels.map((label, column) => [label, ...values.map((row) => row[column] === undefined ? missing : shown(row[column]!)), ...(totals ? [shown(totals[column]!)] : [])]), head);
}

// A line or an area spreads its labels over equal columns, as a single line does, with the label of every step-th column shown.
function columnLabels(labels: readonly string[]) {
  const step = Math.ceil(labels.length / 6);
  return list('chart-labels', labels.map((label, index) => `<li>${index % step ? '' : `<span>${escapeText(label)}</span>`}</li>`));
}

const frame = (plot: Plot, width: number, inner: string) =>
  marks(plot, [['class', 'chart-marks'], ['viewBox', `0 0 ${width} 100`], ['preserveAspectRatio', 'none'], ['width', '100%'], ['height', '160']], `<path class="chart-grid" d="M0 8H${width}M0 50H${width}M0 92H${width}" vector-effect="non-scaling-stroke"></path>${inner}`);

const trace = (index: number, d: string) => `<path class="chart-trace ${tint(index)}" d="${d}" vector-effect="non-scaling-stroke"></path>`;
const dots = (index: number, points: readonly (readonly [number, number])[]) =>
  `<path class="chart-dots ${tint(index)}" d="${points.map(([px, py]) => `M${coordinate(px)} ${coordinate(py)}h0`).join('')}" vector-effect="non-scaling-stroke"></path>`;
// A path that lifts the pen where a series has no value, so a missing value leaves a gap rather than a false slope.
const path = (points: readonly (readonly [number, number] | undefined)[]) =>
  points.map((point, index) => point ? `${points[index - 1] ? 'L' : 'M'}${coordinate(point[0])} ${coordinate(point[1])}` : '').join('');

/** A line per series over the same labels, each in its series color with a dot at each value. */
function lines(plot: Plot, shown: (value: number) => string) {
  const { labels, values } = columns(plot.series);
  const known = values.flat().filter((value) => value !== undefined);
  let [low, high] = [Math.min(...known), Math.max(...known)];
  if (low === high) [low, high] = [low - 1, high + 1];
  const y = (value: number) => 92 - ((value - low) / (high - low)) * 84;
  const drawn = values.map((row, index) => {
    const points = row.map((value, column) => value === undefined ? undefined : [column * 100 + 50, y(value)] as const);
    return trace(index, path(points)) + dots(index, points.filter((point) => point !== undefined));
  }).join('');
  return [list('chart-scale', [item(shown(high)), item(shown(low))]), frame(plot, labels.length * 100, drawn), columnLabels(labels), key(plot), seriesTable(plot, labels, values, shown)].join('');
}

/** The series stacked from zero over the same labels, each band filled in its series color under a line along its top. */
function area(plot: Plot, shown: (value: number) => string) {
  const { labels, values } = columns(plot.series);
  let floor = labels.map(() => 0);
  const layers = values.map((row) => {
    const top = row.map((value, column) => floor[column]! + Math.max(0, value ?? 0));
    const layer = { bottom: floor, top };
    floor = top;
    return layer;
  });
  const high = Math.max(...floor) || 1;
  const width = labels.length * 100;
  const point = (value: number, column: number) => `${coordinate(column * 100 + 50)},${coordinate(92 - (value / high) * 84)}`;
  const drawn = layers.map(({ bottom, top }, index) => {
    const band = [...top.map(point), ...bottom.map(point).reverse()].join(' ');
    return `<polygon class="chart-band ${tint(index)}" points="${band}"></polygon>${trace(index, `M${top.map(point).join('L').replaceAll(',', ' ')}`)}`;
  }).join('');
  return [list('chart-scale', [item(shown(high)), item(shown(0))]), frame(plot, width, drawn), columnLabels(labels), key(plot), seriesTable(plot, labels, values, shown, plot.series.length > 1 ? floor : undefined)].join('');
}

/** One horizontal bar per label, as a bar chart draws it, holding a segment per series in its series color, with the total beside it. */
function stacked(plot: Plot, shown: (value: number) => string) {
  const { labels, values } = columns(plot.series);
  const totals = labels.map((_, column) => values.reduce((sum, row) => sum + Math.max(0, row[column] ?? 0), 0));
  const span = Math.max(...totals) || 1;
  const bars = labels.map((_, column) => {
    const y = column * rowHeight + 7;
    let from = 0;
    return `<rect class="chart-track" x="0" y="${y}" width="100" height="18"></rect>${values.map((row, index) => {
      const width = (Math.max(0, row[column] ?? 0) / span) * 100;
      const segment = width ? `<rect class="chart-segment ${tint(index)}" x="${coordinate(from)}" y="${y}" width="${coordinate(width)}" height="18"></rect>` : '';
      from += width;
      return segment;
    }).join('')}`;
  }).join('');
  const height = labels.length * rowHeight;
  return [
    list('chart-labels', labels.map((label) => item(label))),
    marks(plot, [['class', 'chart-marks'], ['viewBox', `0 0 100 ${height}`], ['preserveAspectRatio', 'none'], ['width', '100%'], ['height', String(height)]], bars),
    list('chart-values', totals.map((total) => item(shown(total)))),
    key(plot),
    seriesTable(plot, labels, values, shown, plot.series.length > 1 ? totals : undefined),
  ].join('');
}

/** Each point at its x along the bottom and its value up the side, a dot per point in its series color. */
function scatter(plot: Plot, shown: (value: number) => string) {
  const series = plot.series.map(({ name, data }) => ({ name, data: data.filter((point): point is ChartPoint & { x: number } => point.x !== undefined) }));
  const points = series.flatMap(({ data }) => data);
  let [low, high] = [Math.min(...points.map(({ value }) => value)), Math.max(...points.map(({ value }) => value))];
  if (low === high) [low, high] = [low - 1, high + 1];
  let [left, right] = [Math.min(...points.map(({ x }) => x)), Math.max(...points.map(({ x }) => x))];
  if (left === right) [left, right] = [left - 1, right + 1];
  // The points keep 25 of the 1000 units clear on each side, as the x scale under them does, so the outermost dots stay inside the chart.
  const width = 1000;
  const drawn = series.map(({ data }, index) => data.length ? dots(index, data.map(({ x, value }) => [25 + ((x - left) / (right - left)) * 950, 92 - ((value - low) / (high - low)) * 84] as const)) : '').join('');
  const several = series.length > 1;
  let count = 0;
  const rows = series.flatMap(({ name, data }) => data.map(({ label, x, value }) => [label || `Punto ${++count}`, ...(several ? [name ?? ''] : []), number.format(x), shown(value)]));
  return [
    list('chart-scale', [item(shown(high)), item(shown(low))]),
    frame(plot, width, drawn),
    list('chart-xscale', [item(number.format(left)), item(number.format(right))]),
    key(plot),
    table(plot, rows, ['Punto', ...(several ? ['Serie'] : []), 'x', 'y']),
  ].join('');
}

// A type that draws a single series keeps the markup and classes it had before charts took several series, so a stored page serves the same bytes.
const frames: Record<PageChartType, string> = { bar: 'bar', line: 'line', donut: 'donut', area: 'line area', stacked: 'bar stacked', scatter: 'line scatter' };

/** Draws a chart as deterministic SVG coloured by the theme's tokens, with its values as a table for screen readers. */
export function renderChart(plot: Plot, globals: [string, string][]) {
  const series = plot.series.filter(({ data }) => (plot.type === 'scatter' ? data.some(({ x }) => x !== undefined) : data.length));
  if (!series.length) return '';
  const chart = { ...plot, series };
  const shown = (value: number) => (plot.unit ? `${number.format(value)} ${plot.unit}` : number.format(value));
  const single = { ...plot, data: series[0]!.data };
  const inner = {
    bar: () => bar(single, shown),
    line: () => series.length > 1 ? lines(chart, shown) : line(single, shown),
    donut: () => donut(single, shown),
    area: () => area(chart, shown),
    stacked: () => stacked(chart, shown),
    scatter: () => scatter(chart, shown),
  }[plot.type]();
  return tag('div', [['class', `chart ${frames[plot.type]}`], ...globals], inner);
}

/**
 * A bar or stacked chart gives its labels at most 30% of its width and cuts a longer label with an ellipsis, so its bars keep a usable width on a phone; the tip and the table keep the whole label.
 * The shared stylesheet's fit-content(40%) could not cut a label, since the list of labels is never narrower than its longest one. A document carries this only when it holds a bar or stacked chart.
 */
export const barStyle = ['.chart.bar{grid-template-columns:fit-content(30%) minmax(0,1fr) auto}', '.chart.bar>.chart-labels{min-width:0}'].join('\n');

/** The rules of the chart types and series added after bar, line and donut, which a document carries only when it holds one of them, so a page with a single-series bar, line or donut serves as before. */
export const chartStyle = [
  ...Array.from({ length: pageChartSeriesLimit }, (_, index) => `.s${index + 1}{--series:var(--s${index + 1})}`),
  '.chart-trace{fill:none;stroke:var(--series);stroke-width:2;stroke-linejoin:round;stroke-linecap:round}',
  '.chart-dots{fill:none;stroke:var(--series);stroke-width:7;stroke-linecap:round}',
  '.chart-band{fill:color-mix(in srgb,var(--series) 22%,transparent)}',
  '.chart-segment{fill:var(--series)}',
  '.chart-key{grid-column:2;display:flex;flex-wrap:wrap;gap:4px 16px;margin-top:10px;color:var(--fg)}',
  '.chart.bar .chart-key{grid-column:1/-1}',
  '.chart .chart-key li{display:inline-grid;grid-template-columns:.7em auto;align-items:baseline;gap:6px;height:auto;line-height:1.4;overflow:visible}',
  '.chart-xscale{grid-column:2;display:flex;justify-content:space-between;margin-top:6px;padding:0 2.5%}',
].join('\n');
