import type { Snapshot } from '@yargote/artifacts-contracts';

export type PageContext = { readonly files: ReadonlyMap<string, Snapshot['files'][number]> };
/** Returns why a value fails, worded to follow "Attribute NAME of <ELEMENT> at LINE:COLUMN", or nothing when it passes. */
type Rule = (value: string, context: PageContext) => string | undefined;
type Content = 'flow' | 'phrasing' | readonly string[];
export type Expansion = { readonly attributes: ReadonlyMap<string, string>; readonly inner: string; readonly context: PageContext };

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
};

const any: Rule = () => undefined;
const integer = (min: number, max: number): Rule => (value) => /^-?\d{1,7}$/.test(value) && Number(value) >= min && Number(value) <= max ? undefined : `must be a whole number from ${min} to ${max}`;
const oneOf = (...values: string[]): Rule => (value) => values.includes(value) ? undefined : `must be ${values.slice(0, -1).join(', ')} or ${values.at(-1)}`;
const href: Rule = (value) => /^#\S+$/.test(value) || (/^(https?:\/\/|mailto:)/i.test(value) && URL.canParse(value)) ? undefined : 'must be an http, https or mailto URL, or a #fragment';
const attachment: Rule = (value, { files }) => {
  const file = files.get(value);
  if (!file) return `names ${value}, which is not an attached file`;
  return file.mediaType.startsWith('image/') ? undefined : `names ${value}, which is ${file.mediaType}, not an image`;
};

export const globalAttributes: Readonly<Record<string, Rule>> = {
  id: (value) => /^[A-Za-z][\w-]{0,63}$/.test(value) ? undefined : 'must start with a letter and hold at most 64 letters, digits, hyphens and underscores',
  title: any,
  lang: (value) => /^[A-Za-z]{2,3}(-[A-Za-z0-9]{1,8})*$/.test(value) ? undefined : 'must be a language tag such as es or en-US',
};

const escape = (value: string) => value.replace(/[&<>"]/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[character]!);
export const escapeText = (value: string) => value.replace(/[&<>]/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[character]!);
export const tag = (name: string, attributes: Iterable<readonly [string, string]>, inner?: string) => `<${name}${[...attributes].map(([key, value]) => ` ${key}="${escape(value)}"`).join('')}>${inner === undefined ? '' : `${inner}</${name}>`}`;

function dataUri(file: Snapshot['files'][number]) {
  const base64 = file.encoding === 'base64' ? file.data : btoa(Array.from(new TextEncoder().encode(file.data), (byte) => String.fromCharCode(byte)).join(''));
  return `data:${file.mediaType};base64,${base64}`;
}

const inline: PageElement = { phrasing: true, children: 'phrasing' };
const heading: PageElement = { children: 'phrasing' };
const block: PageElement = { children: 'flow' };
const rows: PageElement = { children: ['tr'], within: ['table'] };
const span = integer(1, 1000);

export const vocabulary: Readonly<Record<string, PageElement>> = {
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
  section: block, article: block, header: block, footer: block, div: block,
  details: { children: 'flow', attributes: { open: any } },
  summary: { children: 'phrasing', within: ['details'] },
  table: { children: ['caption', 'thead', 'tbody', 'tfoot', 'tr'], expand: ({ attributes, inner }) => `<div class="table">${tag('table', attributes, inner)}</div>` },
  caption: { children: 'phrasing', within: ['table'] },
  thead: rows, tbody: rows, tfoot: rows,
  tr: { children: ['th', 'td'], within: ['table', 'thead', 'tbody', 'tfoot'] },
  th: { children: 'flow', within: ['tr'], attributes: { colspan: span, rowspan: span, scope: oneOf('row', 'col', 'rowgroup', 'colgroup') } },
  td: { children: 'flow', within: ['tr'], attributes: { colspan: span, rowspan: span } },
  note: {
    children: 'flow',
    attributes: { tone: oneOf('accent', 'ok', 'warn', 'bad') },
    expand: ({ attributes, inner }) => {
      const { tone, ...rest } = Object.fromEntries(attributes);
      return tag('div', [['class', tone && tone !== 'accent' ? `note ${tone}` : 'note'], ['role', 'note'], ...Object.entries(rest)], inner);
    },
  },
  a: {
    ...inline,
    attributes: { href },
    // A page frame cannot navigate the panel, so a web link opens a new tab, as in a Markdown page.
    expand: ({ attributes, inner }) => tag('a', /^https?:/i.test(attributes.get('href') ?? '') ? [...attributes, ['target', '_blank'], ['rel', 'noopener noreferrer']] : attributes, inner),
  },
  abbr: inline, b: inline, cite: inline, code: inline, del: inline, em: inline, i: inline, ins: inline, kbd: inline,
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
