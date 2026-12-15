import { Parser } from 'htmlparser2';
import type { Snapshot } from '@yargote/artifacts-contracts';
import { dataUris } from '@yargote/artifacts-contracts/lean';
import { contentLook, fontFaceRules, pageDesign, type PageDesign } from './design.ts';
import { escapeText, tag } from './html.ts';
import type { PageTheme } from './palette.ts';
import { globalAttributes, vocabulary, type Child, type PageContext, type PageElement } from './vocabulary.ts';

export { defaultTheme, designVersion, directionStyle, pageDesign, specimenDirections, themeStyle, type PageDesign } from './design.ts';
export { contrast, palette, paletteTokens, themePalette, type Palette, type PageTheme } from './palette.ts';

type Attribute = { name: string; value: string; at: number };
type Node =
  | { kind: 'element'; name: string; attributes: Attribute[]; children: Node[]; at: number }
  | { kind: 'text'; text: string; at: number }
  | { kind: 'declaration'; name: string; at: number };
type Content = NonNullable<PageElement['children']>;
export type PageIssue = { line: number; column: number; message: string };

function parse(text: string): Node[] {
  const root: Node[] = [];
  const open: Extract<Node, { kind: 'element' }>[] = [];
  let attributes: Attribute[] = [];
  const siblings = () => open.at(-1)?.children ?? root;
  const parser: Parser = new Parser({
    onattribute(name, value) { attributes.push({ name, value, at: parser.startIndex }); },
    onopentag(name) {
      const element = { kind: 'element' as const, name, attributes, children: [], at: parser.startIndex };
      attributes = [];
      siblings().push(element);
      open.push(element);
    },
    onclosetag() { open.pop(); },
    ontext(data) {
      const last = siblings().at(-1);
      if (last?.kind === 'text') last.text += data;
      else siblings().push({ kind: 'text', text: data, at: parser.startIndex });
    },
    onprocessinginstruction(name) { siblings().push({ kind: 'declaration', name, at: parser.startIndex }); },
  }, { recognizeSelfClosing: true });
  parser.end(text);
  return root;
}

type Element = Extract<Node, { kind: 'element' }>;

const lookup = (name: string) => Object.hasOwn(vocabulary, name) ? vocabulary[name] : undefined;
const carriesBlock = (node: Node) => node.kind === 'element' && node.attributes.some(({ name, value }) => lookup(node.name)?.block?.when(name, value));
const inlineContent = (node: Node) => node.kind === 'text' ? /\S/.test(node.text) : node.kind === 'element' && !carriesBlock(node) && lookup(node.name)?.phrasing === true;

/**
 * An element with a block form takes it when it carries an attribute that asks for that form, holds only text, and stands among blocks: its parent holds blocks, and no text or inline element stands beside it except another element that carries such an attribute.
 * Anywhere else it keeps its inline form, so it never breaks a sentence. A page saved before the block form existed still validates and renders as it did, except a <code> among blocks whose lang names a code language, such as ts or sh, which draws a code block.
 */
function entryOf(node: Element, siblings: readonly Node[], content: Content): PageElement | undefined {
  const entry = lookup(node.name);
  const block = content === 'flow' && carriesBlock(node) && node.children.every((child) => child.kind === 'text') && !siblings.some(inlineContent);
  return block ? entry?.block : entry;
}
const contextOf = (files: Snapshot['files']): PageContext => ({ files: new Map(files.map((file) => [file.path, file])) });
const named = (names: readonly string[], conjunction: 'and' | 'or') => names.length === 1 ? names[0]! : `${names.slice(0, -1).join(', ')} ${conjunction} ${names.at(-1)}`;
const elements = (names: readonly string[], conjunction: 'and' | 'or') => named(names.map((name) => `<${name}>`), conjunction);
const embedded = 'a page embeds no bytes, so attach them as a file and name its path';
const elementHints: Record<string, string> = {
  style: 'a page takes its look from the platform',
  script: 'a page runs no scripts',
  html: 'a page is body content, without <html>, <head> or <body>',
  head: 'a page is body content, without <html>, <head> or <body>',
  body: 'a page is body content, without <html>, <head> or <body>',
};

/** Returns why the attribute fails, as a message that takes the position, or nothing when the element admits it. */
function attributeProblem(element: string, entry: PageElement, { name, value }: Attribute, context: PageContext, text: () => string): ((where: string) => string) | undefined {
  const subject = (where: string) => `Attribute ${name} of <${element}> at ${where}`;
  if (dataUris(value).length) return (where) => `${subject(where)} holds a data: URI, but ${embedded}`;
  if (name === 'style') return (where) => `${subject(where)} is not allowed: a page takes its look from the platform`;
  if (name.startsWith('on')) return (where) => `${subject(where)} is not allowed: a page runs no scripts`;
  const rules = { ...globalAttributes, ...entry.attributes };
  const known = Object.hasOwn(rules, name);
  const reason = known ? rules[name]!(value, context, text) : 'is not allowed';
  if (reason === undefined) return undefined;
  const why = Object.hasOwn(entry.block?.attributes ?? {}, name)
    ? `, because this <${element}> is inline: a <${element}> is a block only when it holds only text and stands among blocks, outside <p> and <pre> and with no text or inline element beside it`
    : known ? '' : `; <${element}> takes ${named(Object.keys(rules), 'and')}`;
  return (where) => `${subject(where)} ${reason}${why}`;
}

function placement(name: string, entry: PageElement, parent: string, content: Content): string | undefined {
  if (entry.within && !entry.within.includes(parent)) return `belongs inside ${elements(entry.within, 'or')}`;
  if (Array.isArray(content) && !content.includes(name)) return `cannot be inside <${parent}>, which holds only ${elements(content, 'and')}`;
  if (content === 'phrasing' && !entry.phrasing) return `cannot be inside <${parent}>, which holds only text and inline elements`;
  if (content === 'text') return `cannot be inside <${parent}>, which holds only text`;
}

const issueLimit = 20;

/** Checks a page's source against the vocabulary. Each issue names the element or attribute and its line and column. */
export function validatePage(text: string, files: Snapshot['files']): PageIssue[] {
  const context = contextOf(files);
  const lineStarts = [0, ...[...text.matchAll(/\n/g)].map(({ index }) => index + 1)];
  const issues: PageIssue[] = [];
  const report = (at: number, message: (where: string) => string) => {
    const line = lineStarts.findLastIndex((start) => start <= at) + 1;
    const column = at - lineStarts[line - 1]! + 1;
    issues.push({ line, column, message: message(`${line}:${column}`) });
  };
  const visit = (nodes: Node[], parent: string, content: Content) => {
    for (const node of nodes) {
      if (node.kind === 'declaration') {
        report(node.at, (where) => `<${node.name}> at ${where} is not allowed: a page is body content only`);
      } else if (node.kind === 'text') {
        const start = node.text.search(/\S/);
        if (start >= 0 && Array.isArray(content)) report(node.at + start, (where) => `Text at ${where} cannot be inside <${parent}>, which holds only ${elements(content, 'and')}`);
        let from = 0;
        for (const uri of dataUris(node.text)) {
          const index = node.text.indexOf(uri, from);
          from = index + uri.length;
          report(node.at + index, (where) => `data: URI at ${where} is not allowed: ${embedded}`);
        }
      } else {
        const entry = entryOf(node, nodes, content);
        if (!entry) {
          const hint = elementHints[node.name];
          report(node.at, (where) => `<${node.name}> at ${where} is not allowed${hint ? `: ${hint}` : ' in a page'}`);
          if (node.name !== 'script' && node.name !== 'style') visit(node.children, node.name, 'flow');
          continue;
        }
        const misplaced = placement(node.name, entry, parent, content);
        if (misplaced) report(node.at, (where) => `<${node.name}> at ${where} ${misplaced}`);
        for (const attribute of node.attributes) {
          const problem = attributeProblem(node.name, entry, attribute, context, () => textOf(node.children));
          if (problem) report(attribute.at, problem);
        }
        for (const name of entry.required ?? []) if (!node.attributes.some((attribute) => attribute.name === name)) report(node.at, (where) => `<${node.name}> at ${where} is missing its ${name} attribute`);
        visit(node.children, node.name, entry.children ?? []);
      }
    }
  };
  visit(parse(text), 'page', 'flow');
  if (issues.length <= issueLimit) return issues;
  const next = issues[issueLimit]!;
  return [...issues.slice(0, issueLimit), { ...next, message: `${issues.length - issueLimit} more issues from ${next.line}:${next.column}` }];
}

const textOf = (nodes: Node[]): string => nodes.map((node) => node.kind === 'text' ? node.text : node.kind === 'element' ? textOf(node.children) : '').join('');

// A stored page passed validation when it was written, but the vocabulary can change later, so rendering drops whatever the current one does not admit.
function admitted(node: Element, entry: PageElement, context: PageContext): Map<string, string> | undefined {
  const attributes = new Map<string, string>();
  for (const attribute of node.attributes) if (!attributes.has(attribute.name) && !attributeProblem(node.name, entry, attribute, context, () => textOf(node.children))) attributes.set(attribute.name, attribute.value);
  return entry.required?.some((name) => !attributes.has(name)) ? undefined : attributes;
}

function childrenOf(node: Element, context: PageContext, content: Content): Child[] {
  return node.children.flatMap((child) => {
    if (child.kind !== 'element') return [];
    const entry = entryOf(child, node.children, content);
    const attributes = entry && admitted(child, entry, context);
    return attributes ? [{ name: child.name, attributes, text: textOf(child.children) }] : [];
  });
}

function render(nodes: Node[], context: PageContext, content: Content = 'flow'): string {
  return nodes.map((node) => {
    if (node.kind === 'text') return escapeText(node.text);
    if (node.kind === 'declaration') return '';
    const entry = entryOf(node, nodes, content);
    if (!entry) return node.name === 'script' || node.name === 'style' ? '' : render(node.children, context, content);
    const attributes = admitted(node, entry, context);
    if (!attributes) return '';
    const inner = entry.void ? undefined : render(node.children, context, entry.children ?? []);
    if (!entry.expand) return tag(node.name, attributes, inner);
    return entry.expand({ attributes, inner: inner ?? '', text: textOf(node.children), children: childrenOf(node, context, entry.children ?? []), context });
  }).join('');
}

const holdsCodeBlock = (nodes: Node[], content: Content = 'flow'): boolean => nodes.some((node) => {
  if (node.kind !== 'element') return false;
  const entry = entryOf(node, nodes, content);
  return entry === vocabulary.code!.block || holdsCodeBlock(node.children, entry ? entry.children ?? [] : content);
});

/** A page's body expanded into plain HTML, without the design's stylesheet or fonts. */
export const expandPage = (snapshot: Pick<Snapshot, 'content' | 'files'>) => render(parse(snapshot.content.text), contextOf(snapshot.files));

/**
 * The whole document of a page: its source expanded into plain HTML with the design's stylesheet, its theme's colors, fonts and type, the code stylesheet when it holds a code block, and the images it names inlined, and no script.
 * A page that stored a direction renders with it as before themes existed; one with neither a theme nor a direction takes the default theme.
 * `theme` is the panel's theme and becomes `data-theme` on the root; without it the page follows the viewer's system appearance.
 */
export function renderPage(snapshot: Pick<Snapshot, 'metadata' | 'content' | 'files'>, { theme, design = pageDesign }: { theme?: PageTheme; design?: PageDesign } = {}) {
  const look = contentLook(snapshot.content, '.page>header:first-child');
  const faces = fontFaceRules(design.faces.filter(({ family }) => look.families.has(family)));
  const nodes = parse(snapshot.content.text);
  const rules = `${look.rules && `\n${look.rules}`}${holdsCodeBlock(nodes) ? `\n${look.code()}` : ''}`;
  return `<!doctype html><html lang="es"${theme === undefined ? '' : ` data-theme="${theme}"`}><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer"><title>${escapeText(snapshot.metadata.title)}</title><style>\n${faces}\n${look.css}\n${design.stylesheet}${rules}\n</style></head><body><main class="page">${render(nodes, contextOf(snapshot.files))}</main></body></html>`;
}
