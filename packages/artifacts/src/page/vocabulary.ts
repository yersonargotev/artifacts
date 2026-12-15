import type { Snapshot } from '@yargote/artifacts-contracts';
import { pageChartSeriesLimit, pageChartTypes, pageComponents, pageMultiSeriesChartTypes, pagePaints, type PageChartType, type PageComponent, type PageComponentName } from '@yargote/artifacts-contracts/page';
import { barStyle, chartStyle, renderChart } from './chart.ts';
import { codeSource, isCodeLanguage, lineRanges, renderCode } from './code.ts';
import { calloutIcon, calloutStyle, cardStyle, compareStyle, meterStyle, renderMeter, renderToc, renderTree, spanStyle, stepsStyle, tabsStyle, timelineStyle, tocStyle, toneStyle, treeStyle, variantStyle, type Heading } from './components.ts';
import { escapeText, tag } from './html.ts';

/** `headings` lists the page's h2 headings with their ids when the page holds a table of contents. */
export type PageContext = { readonly files: ReadonlyMap<string, Snapshot['files'][number]>; readonly headings?: readonly Heading[] };
/** CSS a document carries only when it holds an element that needs it, so a page that does not use a component serves the same bytes as before the component existed. A function builds it from the page's look. */
export type Style = string | ((look: { readonly code: () => string; readonly solid: () => string; readonly series: () => string }) => string);
/** Returns why a value fails, worded to follow "Attribute NAME of <ELEMENT> at LINE:COLUMN", or nothing when it passes. `text` reads the element's text. */
type Rule = (value: string, context: PageContext, text: () => string) => string | undefined;
/** `text` admits text and no element. */
type Content = 'flow' | 'phrasing' | 'text' | readonly string[];
/** A child element with the attributes the vocabulary admits, its text and its own children, for a component that draws from its children. */
export type Child = { readonly name: string; readonly attributes: ReadonlyMap<string, string>; readonly text: string; readonly children: () => readonly Child[] };
/** An element as written, with its position, its attributes and its child elements, for a check that reads more than one element. */
export type Outline = { readonly name: string; readonly at: number; readonly attributes: ReadonlyMap<string, string>; readonly children: readonly Outline[] };
/** A problem a check finds, at a position, worded as a message that takes the position. */
export type Issue = { readonly at: number; readonly message: (where: string) => string };
export type Expansion = { readonly attributes: ReadonlyMap<string, string>; readonly inner: string; readonly text: string; readonly children: readonly Child[]; readonly context: PageContext };

/**
 * One entry per element a page may contain. Validation and rendering both read this table, so an element or component is added here and nowhere else.
 * A component is a lowercase single-word element named for what the reader sees, such as `note`; it never reaches the browser, because `expand` turns it into plain HTML. An HTML element keeps its HTML name and meaning, and `expand` may still wrap it, as `table` does.
 */
export type PageElement = {
  /** May stand where a paragraph allows only text and inline elements. */
  readonly phrasing?: true;
  readonly void?: true;
  readonly children?: Content;
  /** The only parents the element may have. */
  readonly within?: readonly string[];
  readonly attributes?: Readonly<Record<string, Rule>>;
  readonly required?: readonly string[];
  readonly expand?: (element: Expansion) => string;
  /** The element's block form, such as a code block, which alone takes its own attributes. `when` tells whether an attribute asks for it; where it applies is decided in `./index.ts`. */
  readonly block?: PageElement & { readonly when: (name: string, value: string) => boolean };
  /** The CSS the element needs, or a function that picks it from the element's attributes. */
  readonly styles?: readonly Style[] | ((attributes: ReadonlyMap<string, string>) => readonly Style[]);
  /** Finds what the element's attributes and children cannot hold together, such as a chart type with more series than it draws. */
  readonly check?: (element: Outline) => readonly Issue[];
};

const any: Rule = () => undefined;
const integer = (min: number, max: number): Rule => (value) => /^-?\d{1,7}$/.test(value) && Number(value) >= min && Number(value) <= max ? undefined : `must be a whole number from ${min} to ${max}`;
const oneOf = (...values: readonly string[]): Rule => (value) => values.includes(value) ? undefined : `must be ${values.slice(0, -1).join(', ')} or ${values.at(-1)}`;
const matches = (pattern: RegExp, expected: string): Rule => (value) => pattern.test(value) ? undefined : `must be ${expected}`;
const href: Rule = (value) => /^#\S+$/.test(value) || (/^(https?:\/\/|mailto:)/i.test(value) && URL.canParse(value)) ? undefined : 'must be an http, https or mailto URL, or a #fragment';
const attachment: Rule = (value, { files }) => {
  const file = files.get(value);
  if (!file) return `names ${value}, which is not an attached file`;
  return file.mediaType.startsWith('image/') ? undefined : `names ${value}, which is ${file.mediaType}, not an image`;
};
const decimal = '-?(\\d+\\.?\\d*|\\.\\d+)';
const number = matches(new RegExp(`^${decimal}$`), 'a number');
const positive: Rule = (value) => new RegExp(`^${decimal}$`).test(value) && Number(value) > 0 ? undefined : 'must be a number above zero';
const length = matches(new RegExp(`^${decimal}(px|%)?$`), 'a number, optionally in px or %');
const numbers = matches(new RegExp(`^\\s*${decimal}([\\s,]+${decimal})*\\s*$`), 'numbers separated by spaces or commas');
const paints: readonly string[] = pagePaints;
const paint: Rule = (value) => paints.includes(value) || value === 'none' || value.toLowerCase() === 'currentcolor' ? undefined : `must be ${pagePaints.join(', ')}, currentColor or none`;

const languageTag = /^[A-Za-z]{2,3}(-[A-Za-z0-9]{1,8})*$/;

export const globalAttributes: Readonly<Record<string, Rule>> = {
  id: (value) => /^[A-Za-z][\w-]{0,63}$/.test(value) ? undefined : 'must start with a letter and hold at most 64 letters, digits, hyphens and underscores',
  title: any,
  lang: (value) => languageTag.test(value) ? undefined : 'must be a language tag such as es or en-US',
};
/** The global attributes an element carries into its HTML, except those the component `own` takes for itself, such as the title a card shows as its heading. */
const globalsOf = (attributes: ReadonlyMap<string, string>, own?: PageComponentName) => [...attributes].filter(([name]) => Object.hasOwn(globalAttributes, name) && !(own && Object.hasOwn(pageComponents[own].attributes, name)));
const classed = (name: string, className: string, attributes: ReadonlyMap<string, string>, inner: string) => tag(name, [['class', className], ...globalsOf(attributes)], inner);
const common = (attributes: ReadonlyMap<string, string>) => {
  const [variant, size, span] = [attributes.get('variant'), attributes.get('size'), attributes.get('span')];
  return [...(variant ? [variant] : []), ...(size && size !== 'md' ? [size] : []), ...(span && span !== '1' ? [`span-${span}`] : [])];
};
const classes = (...names: string[]) => ['class', names.join(' ')] as const;
// A page frame cannot navigate the panel, so a web link opens a new tab, as in a Markdown page and an <a>.
const linkAttributes = (href: string): [string, string][] => /^https?:/i.test(href) ? [['href', href], ['target', '_blank'], ['rel', 'noopener noreferrer']] : [['href', href]];
const solidStyle: Style = (look) => look.solid();
export const attributeStyles: Readonly<Record<string, readonly Style[]>> = { variant: [toneStyle, variantStyle, solidStyle], span: [spanStyle] };

function dataUri(file: Snapshot['files'][number]) {
  const base64 = file.encoding === 'base64' ? file.data : btoa(Array.from(new TextEncoder().encode(file.data), (byte) => String.fromCharCode(byte)).join(''));
  return `data:${file.mediaType};base64,${base64}`;
}

// A cell that holds only a figure, a sign, a unit of a few letters and separators wraps nowhere, so 120 000 never splits across lines.
const numeric = (text: string) => {
  const value = text.trim();
  return value.length > 0 && value.length <= 32 && /\d/.test(value) && (value.match(/\p{L}/gu)?.length ?? 0) <= 4;
};

const inline: PageElement = { phrasing: true, children: 'phrasing' };
const heading: PageElement = { children: 'phrasing' };
const block: PageElement = { children: 'flow' };
const rows: PageElement = { children: ['tr'], within: ['table'] };
const span = integer(1, 1000);

const html: Readonly<Record<string, PageElement>> = {
  h1: heading, h2: heading, h3: heading, h4: heading, h5: heading, h6: heading,
  p: { children: 'phrasing' },
  pre: { children: 'phrasing' },
  ul: { children: ['li'] },
  ol: { children: ['li'], attributes: { start: integer(-1_000_000, 1_000_000), reversed: any } },
  li: { children: 'flow', within: ['ul', 'ol'] },
  dl: { children: ['dt', 'dd'] },
  dt: { children: 'phrasing', within: ['dl'] },
  dd: { children: 'flow', within: ['dl'] },
  blockquote: block,
  hr: { void: true },
  figure: block,
  figcaption: { children: 'flow', within: ['figure'] },
  section: block, article: block, header: block, aside: block, div: block,
  summary: { children: 'phrasing', within: ['details'] },
  caption: { children: 'phrasing', within: ['table'] },
  thead: rows, tbody: rows, tfoot: rows,
  tr: { children: ['th', 'td'], within: ['table', 'thead', 'tbody', 'tfoot'] },
  th: { children: 'flow', within: ['tr'], attributes: { colspan: span, rowspan: span, scope: oneOf('row', 'col', 'rowgroup', 'colgroup') } },
  td: { children: 'flow', within: ['tr'], attributes: { colspan: span, rowspan: span }, expand: ({ attributes, inner, text }) => tag('td', numeric(text) ? [['class', 'num'], ...attributes] : attributes, inner) },
  a: {
    ...inline,
    attributes: { href },
    expand: ({ attributes, inner }) => tag('a', /^https?:/i.test(attributes.get('href') ?? '') ? [...attributes, ['target', '_blank'], ['rel', 'noopener noreferrer']] : attributes, inner),
  },
  abbr: inline, b: inline, cite: inline, del: inline, em: inline, i: inline, ins: inline, kbd: inline,
  mark: inline, q: inline, s: inline, small: inline, span: inline, strong: inline, sub: inline, sup: inline, u: inline,
  time: { ...inline, attributes: { datetime: any } },
  br: { phrasing: true, void: true },
  img: {
    phrasing: true,
    void: true,
    attributes: { src: attachment, alt: any, width: integer(1, 10_000), height: integer(1, 10_000) },
    required: ['src', 'alt'],
    expand: ({ attributes, context }) => tag('img', [...attributes].map(([key, value]) => [key, key === 'src' ? dataUri(context.files.get(value)!) : value] as const)),
  },
};

// Paint names a token rather than a colour, so a diagram follows the direction and the theme; the renderer turns a token into a class the stylesheet colours.
// The parser lowercases attribute names, and viewBox is written in its SVG case so the exported page reads as authored.
function painted(attributes: ReadonlyMap<string, string>, classes: string[] = []): [string, string][] {
  const kept: [string, string][] = [];
  for (const [key, value] of attributes) {
    if ((key === 'fill' || key === 'stroke') && paints.includes(value)) classes.push(`${key}-${value}`);
    else if (key !== 'xmlns') kept.push([key === 'viewbox' ? 'viewBox' : key, value]);
  }
  return classes.length ? [['class', classes.join(' ')], ...kept] : kept;
}

const svgParents = ['svg', 'g'];
const presentation: Readonly<Record<string, Rule>> = {
  fill: paint, stroke: paint, 'stroke-width': length, 'stroke-dasharray': numbers,
  'stroke-linecap': oneOf('butt', 'round', 'square'), 'stroke-linejoin': oneOf('miter', 'round', 'bevel'),
  opacity: number, 'fill-opacity': number, 'stroke-opacity': number,
  transform: matches(/^(\s*(translate|rotate|scale|skewx|skewy|matrix)\s*\([-\d.,\se]*\)\s*)+$/i, 'translate, rotate, scale, skewX, skewY or matrix steps'),
  'vector-effect': oneOf('none', 'non-scaling-stroke'),
};
const lettering: Readonly<Record<string, Rule>> = {
  'font-size': length, 'font-weight': oneOf('normal', 'bold', '400', '500', '600', '700'),
  'text-anchor': oneOf('start', 'middle', 'end'), 'dominant-baseline': oneOf('auto', 'middle', 'central', 'hanging', 'alphabetic'),
};
const drawn = (name: string, entry: PageElement): PageElement => ({ ...entry, expand: ({ attributes, inner }) => tag(name, painted(attributes), inner) });
const shape = (name: string, attributes: Readonly<Record<string, Rule>>, required: readonly string[] = []) => drawn(name, {
  children: ['title'], within: svgParents, attributes: { ...presentation, ...attributes }, ...(required.length ? { required } : {}),
});
const svgContent = ['g', 'path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon', 'text', 'title', 'desc'];

const svg: Readonly<Record<string, PageElement>> = {
  g: drawn('g', { children: svgContent, within: svgParents, attributes: { ...presentation, ...lettering } }),
  path: shape('path', { d: matches(/^[MmLlHhVvCcSsQqTtAaZz\d\s.,eE+-]*$/, 'path data of commands and numbers') }, ['d']),
  rect: shape('rect', { x: length, y: length, width: length, height: length, rx: length, ry: length }, ['width', 'height']),
  circle: shape('circle', { cx: length, cy: length, r: length }, ['r']),
  ellipse: shape('ellipse', { cx: length, cy: length, rx: length, ry: length }, ['rx', 'ry']),
  line: shape('line', { x1: length, y1: length, x2: length, y2: length }),
  polyline: shape('polyline', { points: numbers }, ['points']),
  polygon: shape('polygon', { points: numbers }, ['points']),
  text: drawn('text', { children: 'text', within: svgParents, attributes: { ...presentation, ...lettering, x: length, y: length, dx: length, dy: length } }),
  title: { children: 'text', within: ['svg', 'g', 'path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon'] },
  desc: { children: 'text', within: svgParents },
};

const plainNumber = matches(/^-?\d+(\.\d+)?$/, 'a plain number with a dot for decimals and no grouping, such as 120000 or 98.6');
const seriesColors: Style = (look) => look.series();
const seriesStyles = [chartStyle, seriesColors];
const singleSeriesTypes: readonly string[] = ['bar', 'line', 'donut'];
const multiSeriesTypes: readonly string[] = pageMultiSeriesChartTypes;
const chartTypes: readonly string[] = pageChartTypes;

/** What a chart's children cannot hold together for its type: both forms at once, a lone series whose name nothing would show, more series than the type draws or than the colors tell apart, and an x where the type has none or none where it needs one. */
function checkChart({ at, attributes, children }: Outline): Issue[] {
  const type = attributes.get('type');
  const series = children.filter(({ name }) => name === 'series');
  const issues: Issue[] = [];
  const mixed = series.length > 0 && children.some(({ name }) => name === 'data');
  if (mixed) issues.push({ at, message: (where) => `<chart> at ${where} holds both <data> and <series>; put every <data> inside a <series>, or write no <series> for a single series` });
  if (series.length === 1 && !mixed) issues.push({ at, message: (where) => `<chart> at ${where} holds one <series>, whose name a chart shows only beside other series; write its <data> straight inside <chart> and let the chart's label name it` });
  if (series.length > pageChartSeriesLimit) issues.push({ at, message: (where) => `<chart> at ${where} holds ${series.length} <series>, but a chart tells at most ${pageChartSeriesLimit} apart` });
  if (!type || !chartTypes.includes(type)) return issues;
  if (series.length > 1 && !multiSeriesTypes.includes(type)) issues.push({ at, message: (where) => `<chart> at ${where} holds ${series.length} <series>, but a ${type} chart draws one; use type ${multiSeriesTypes.slice(0, -1).join(', ')} or ${multiSeriesTypes.at(-1)} for several` });
  for (const point of [...children, ...series.flatMap((each) => each.children)].filter(({ name }) => name === 'data')) {
    if (type === 'scatter' && !point.attributes.has('x')) issues.push({ at: point.at, message: (where) => `<data> at ${where} is missing its x attribute, which every point of a scatter chart needs` });
    if (type !== 'scatter' && point.attributes.has('x')) issues.push({ at: point.at, message: (where) => `<data> at ${where} takes x only in a scatter chart, and this chart is ${type}` });
  }
  return issues;
}

const lineRangeRule: Rule = (value, _context, text) => {
  const ranges = lineRanges(value);
  if (typeof ranges === 'string') return ranges;
  const count = codeSource(text()).split('\n').length;
  const past = ranges.find(([, end]) => end > count);
  return past && `holds ${past[0] === past[1] ? past[0] : past.join('-')}, but the code has ${count} ${count === 1 ? 'line' : 'lines'}`;
};

type ComponentEntry<Name extends PageComponentName> = Omit<PageElement, 'attributes' | 'required' | 'block'> & {
  /** Rules for the attributes whose contract lists no fixed values. */
  readonly rules?: { readonly [Attribute in keyof (typeof pageComponents)[Name]['attributes']]?: Rule };
  /** The form the element takes when it carries an attribute `when` accepts. */
  readonly block?: Omit<PageElement, 'attributes' | 'required' | 'block'> & { readonly when: (name: string, value: string) => boolean };
};

const components: { readonly [Name in PageComponentName]: ComponentEntry<Name> } = {
  stats: { children: ['stat'], expand: ({ attributes, inner }) => classed('dl', 'stats', attributes, inner) },
  stat: { children: 'phrasing', within: ['stats'], expand: ({ attributes, inner }) => classed('div', 'stat', attributes, `<dt>${inner}</dt><dd>${escapeText(attributes.get('value')!)}</dd>`) },
  pill: { phrasing: true, children: 'phrasing', expand: ({ attributes, inner }) => classed('span', `pill ${attributes.get('tone') ?? 'neutral'}`, attributes, inner) },
  note: {
    children: 'flow',
    expand: ({ attributes, inner }) => {
      const tone = attributes.get('tone') ?? 'accent';
      return tag('div', [['class', tone === 'accent' ? 'note' : `note ${tone}`], ['role', 'note'], ...globalsOf(attributes)], inner);
    },
  },
  panel: { children: 'flow', expand: ({ attributes, inner }) => tag('div', [classes('panel', ...common(attributes), ...(attributes.has('variant') ? ['neutral'] : [])), ...globalsOf(attributes)], inner) },
  card: {
    children: 'flow',
    rules: { href, image: attachment },
    styles: [toneStyle, cardStyle],
    expand: ({ attributes, inner, context }) => {
      const [tone, image, href, status, eyebrow, meta] = [attributes.get('tone') ?? 'neutral', attributes.get('image'), attributes.get('href'), attributes.get('status'), attributes.get('eyebrow'), attributes.get('meta')];
      const title = escapeText(attributes.get('title')!);
      const head = [
        '<div class="card-head"><div>',
        eyebrow ? `<p class="card-eyebrow">${escapeText(eyebrow)}</p>` : '',
        `<h3>${href ? tag('a', linkAttributes(href), title) : title}</h3>`,
        meta ? `<p class="card-meta">${escapeText(meta)}</p>` : '',
        '</div>',
        status ? `<span class="pill ${tone}">${escapeText(status)}</span>` : '',
        '</div>',
      ].join('');
      const cover = image ? tag('img', [['class', 'card-image'], ['src', dataUri(context.files.get(image)!)], ['alt', '']]) : '';
      return tag('div', [classes('card', tone, ...common(attributes)), ...globalsOf(attributes, 'card')], `${cover}${head}${inner.trim() ? `<div class="card-body">${inner}</div>` : ''}`);
    },
  },
  steps: { children: ['step'], styles: [stepsStyle], expand: ({ attributes, inner }) => classed('ol', 'steps', attributes, inner) },
  step: {
    children: 'flow',
    within: ['steps'],
    styles: [toneStyle],
    expand: ({ attributes, inner }) => {
      const title = attributes.get('title');
      return tag('li', [classes('step', attributes.get('tone') ?? 'accent'), ...globalsOf(attributes, 'step')], `${title ? `<p class="step-title">${escapeText(title)}</p>` : ''}${inner}`);
    },
  },
  timeline: { children: ['event'], styles: [timelineStyle], expand: ({ attributes, inner }) => classed('ol', 'timeline', attributes, inner) },
  event: {
    children: 'flow',
    within: ['timeline'],
    styles: [toneStyle],
    expand: ({ attributes, inner }) => {
      const title = attributes.get('title');
      return tag('li', [classes('event', attributes.get('tone') ?? 'accent'), ...globalsOf(attributes, 'event')], `<p class="event-date">${escapeText(attributes.get('date')!)}</p>${title ? `<p class="event-title">${escapeText(title)}</p>` : ''}${inner}`);
    },
  },
  callout: {
    children: 'flow',
    styles: [toneStyle, calloutStyle],
    expand: ({ attributes, inner }) => {
      const tone = (attributes.get('tone') ?? 'info') as Parameters<typeof calloutIcon>[0];
      const title = attributes.get('title');
      return tag('div', [classes('callout', tone, ...common(attributes)), ['role', 'note'], ...globalsOf(attributes, 'callout')], `${calloutIcon(tone)}<div>${title ? `<p class="callout-title">${escapeText(title)}</p>` : ''}${inner}</div>`);
    },
  },
  tabs: { children: ['tab'], styles: [tabsStyle], expand: ({ attributes, inner }) => classed('div', 'tabs', attributes, inner) },
  tab: { children: 'flow', within: ['tabs'], expand: ({ attributes, inner }) => tag('section', [classes('tab'), ...globalsOf(attributes)], `<h3 class="tab-label">${escapeText(attributes.get('label')!)}</h3>${inner}`) },
  meter: {
    children: 'phrasing',
    rules: { value: number, max: positive },
    styles: [toneStyle, meterStyle],
    expand: ({ attributes, inner }) => tag('div', [classes('meter', attributes.get('tone') ?? 'accent', ...common(attributes)), ...globalsOf(attributes)], renderMeter(Number(attributes.get('value')), Number(attributes.get('max') ?? 100), inner)),
  },
  tree: { children: 'text', styles: [treeStyle], expand: ({ attributes, text }) => renderTree(text, globalsOf(attributes)) },
  compare: { children: ['side'], styles: [compareStyle], expand: ({ attributes, inner }) => classed('div', 'compare', attributes, inner) },
  side: {
    children: 'flow',
    within: ['compare'],
    styles: [toneStyle],
    expand: ({ attributes, inner }) => tag('section', [classes('side', attributes.get('tone') ?? 'neutral'), ...globalsOf(attributes)], `<p class="side-label">${escapeText(attributes.get('label')!)}</p>${inner}`),
  },
  toc: { children: [], styles: [tocStyle], expand: ({ attributes, context }) => renderToc(context.headings ?? [], globalsOf(attributes)) },
  details: { children: 'flow' },
  rows: { children: ['details'], expand: ({ attributes, inner }) => classed('div', 'rows', attributes, inner) },
  table: { children: ['caption', 'thead', 'tbody', 'tfoot', 'tr'], expand: ({ attributes, inner }) => `<div class="table">${tag('table', attributes, inner)}</div>` },
  code: {
    ...inline,
    rules: { highlight: lineRangeRule },
    block: {
      children: 'text',
      // lang is also the language tag of the text, so a human language such as en or pt-BR keeps a stored <code> inline.
      when: (name, value) => name === 'lang' ? isCodeLanguage(value) || !languageTag.test(value) : Object.hasOwn(pageComponents.code.attributes, name),
      styles: [(look) => look.code()],
      expand: ({ attributes, text }) => renderCode(
        { code: text, lang: attributes.get('lang'), filename: attributes.get('filename'), lines: attributes.has('lines'), highlight: attributes.get('highlight'), diff: attributes.has('diff') },
        globalsOf(attributes).filter(([name]) => name !== 'lang'),
      ),
    },
  },
  footer: { children: 'flow' },
  columns: { children: 'flow', expand: ({ attributes, inner }) => classed('div', 'columns', attributes, inner) },
  sidebar: { children: 'flow', expand: ({ attributes, inner }) => classed('div', 'sidebar', attributes, inner) },
  grid: { children: 'flow', expand: ({ attributes, inner }) => classed('div', 'grid', attributes, inner) },
  chart: {
    children: ['data', 'series'],
    // A single-series line or donut keeps the shared stylesheet alone, so a stored page serves the same bytes; a bar or stacked chart brings the rule that lets a long label yield, and a <series> brings the series styles itself.
    styles: (attributes) => [...(['bar', 'stacked'].includes(attributes.get('type') ?? '') ? [barStyle] : []), ...(singleSeriesTypes.includes(attributes.get('type') ?? '') ? [] : seriesStyles)],
    check: checkChart,
    expand: ({ attributes, children }) => {
      const points = (items: readonly Child[]) => items.filter(({ name, attributes: data }) => name === 'data' && data.has('value')).map(({ attributes: data, text }) => ({
        label: text.trim(),
        value: Number(data.get('value')),
        ...(data.has('x') ? { x: Number(data.get('x')) } : {}),
      }));
      const series = children.filter(({ name }) => name === 'series');
      return renderChart({
        type: attributes.get('type') as PageChartType,
        label: attributes.get('label')!,
        unit: attributes.get('unit'),
        series: series.length ? series.map((each) => ({ name: each.attributes.get('name')!, data: points(each.children()) })) : [{ data: points(children) }],
      }, globalsOf(attributes));
    },
  },
  series: { children: ['data'], within: ['chart'], styles: seriesStyles, expand: () => '' },
  data: {
    children: 'text',
    within: ['chart', 'series'],
    rules: { value: plainNumber, x: plainNumber },
    expand: () => '',
  },
  svg: {
    phrasing: true,
    children: svgContent,
    rules: {
      viewbox: matches(new RegExp(`^\\s*${decimal}([\\s,]+${decimal}){3}\\s*$`), 'four numbers: x, y, width and height'),
      width: length, height: length, fill: paint, stroke: paint,
      xmlns: oneOf('http://www.w3.org/2000/svg'),
    },
    expand: ({ attributes, inner }) => tag('svg', [...painted(attributes, ['diagram', ...(attributes.has('fill') ? [] : ['fill-fg'])]), ['role', 'img']], inner),
  },
};

function fromContract(name: PageComponentName): PageElement {
  const { rules, block, ...entry } = components[name] as ComponentEntry<PageComponentName> & { rules?: Readonly<Record<string, Rule>> };
  const spec: PageComponent = pageComponents[name];
  const attributes = Object.fromEntries(Object.entries(spec.attributes).map(([attribute, { values }]) => [attribute, values ? oneOf(...values) : rules?.[attribute] ?? any]));
  const required = Object.entries(spec.attributes).filter(([, attribute]) => attribute.required).map(([attribute]) => attribute);
  const admits = { attributes, ...(required.length ? { required } : {}) };
  return block ? { ...entry, block: { ...block, ...admits } } : { ...entry, ...admits };
}

export const vocabulary: Readonly<Record<string, PageElement>> = {
  ...html,
  ...svg,
  ...Object.fromEntries(Object.keys(pageComponents).map((name) => [name, fromContract(name as PageComponentName)])),
};
