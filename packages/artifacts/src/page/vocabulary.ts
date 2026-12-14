import type { Snapshot } from '@yargote/artifacts-contracts';
import { pageComponents, pagePaints, type PageChartType, type PageComponent, type PageComponentName } from '@yargote/artifacts-contracts/page';
import { renderChart } from './chart.ts';
import { codeSource, isCodeLanguage, lineRanges, renderCode } from './code.ts';
import { escapeText, tag } from './html.ts';

export type PageContext = { readonly files: ReadonlyMap<string, Snapshot['files'][number]> };
/** Returns why a value fails, worded to follow "Attribute NAME of <ELEMENT> at LINE:COLUMN", or nothing when it passes. `text` reads the element's text. */
type Rule = (value: string, context: PageContext, text: () => string) => string | undefined;
/** `text` admits text and no element. */
type Content = 'flow' | 'phrasing' | 'text' | readonly string[];
/** A child element with the attributes the vocabulary admits and its text, for a component that draws from its children. */
export type Child = { readonly name: string; readonly attributes: ReadonlyMap<string, string>; readonly text: string };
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
const globalsOf = (attributes: ReadonlyMap<string, string>) => [...attributes].filter(([name]) => Object.hasOwn(globalAttributes, name));
const classed = (name: string, className: string, attributes: ReadonlyMap<string, string>, inner: string) => tag(name, [['class', className], ...globalsOf(attributes)], inner);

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
    // A page frame cannot navigate the panel, so a web link opens a new tab, as in a Markdown page.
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
  panel: { children: 'flow', expand: ({ attributes, inner }) => classed('div', 'panel', attributes, inner) },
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
    children: ['data'],
    expand: ({ attributes, children }) => renderChart({
      type: attributes.get('type') as PageChartType,
      label: attributes.get('label')!,
      unit: attributes.get('unit'),
      data: children.filter(({ name, attributes: data }) => name === 'data' && data.has('value')).map(({ attributes: data, text }) => ({ label: text.trim(), value: Number(data.get('value')) })),
    }, globalsOf(attributes)),
  },
  data: {
    children: 'text',
    within: ['chart'],
    rules: { value: matches(/^-?\d+(\.\d+)?$/, 'a plain number with a dot for decimals and no grouping, such as 120000 or 98.6') },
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
