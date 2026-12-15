import type { PageChartType } from '@yargote/artifacts-contracts/page';
import { escapeText, tag } from './html.ts';

type Chart = { readonly type: PageChartType; readonly label: string; readonly unit?: string; readonly data: readonly { readonly label: string; readonly value: number }[] };

// A page is in Spanish, so its figures use Spanish grouping and decimals.
const number = new Intl.NumberFormat('es', { maximumFractionDigits: 2, useGrouping: 'always' });
export const percent = new Intl.NumberFormat('es', { style: 'percent', maximumFractionDigits: 1 });
const coordinate = (value: number) => String(Math.round(value * 100) / 100);
const list = (className: string, items: string[]) => `<ol aria-hidden="true" class="${className}">${items.join('')}</ol>`;
const item = (text: string) => `<li>${escapeText(text)}</li>`;

function marks({ label }: Chart, attributes: [string, string][], inner: string) {
  return tag('svg', [...attributes, ['role', 'img'], ['aria-label', label]], `<title>${escapeText(label)}</title>${inner}`);
}

function table({ label }: Chart, rows: string[][]) {
  return `<table class="sr-only"><caption>${escapeText(label)}</caption><tbody>${rows.map(([name, ...cells]) => `<tr><th scope="row">${escapeText(name!)}</th>${cells.map((cell) => `<td>${escapeText(cell)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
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

const draw = { bar, line, donut };

/** Draws a chart as deterministic SVG coloured by the direction's tokens, with its values as a table for screen readers. */
export function renderChart(chart: Chart, globals: [string, string][]) {
  if (!chart.data.length) return '';
  const shown = (value: number) => (chart.unit ? `${number.format(value)} ${chart.unit}` : number.format(value));
  return tag('div', [['class', `chart ${chart.type}`], ...globals], draw[chart.type](chart, shown));
}
