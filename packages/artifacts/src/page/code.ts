import { createHighlighter } from '@tanstack/highlight/core';
import { apache, cmake, cpp, css, diff, dockerfile, ejs, env, go, html, http, js, json, jsx, markdown, mermaid, nginx, php, plaintext, python, scheme, shell, sql, svelte, toml, ts, tsrx, tsx, vue, yaml } from '@tanstack/highlight/languages';
import { themeTokenClasses } from '@tanstack/highlight/theme';
import { darkRule } from '../panel/theme.ts';
import { escapeText, tag } from './html.ts';
import { composite, fitHex, type PageTheme, type Palette, type paletteTokens } from './palette.ts';
import type { SyntaxColors } from './themes.ts';

export const codeLanguages = [apache, cmake, cpp, css, diff, dockerfile, ejs, env, go, html, http, js, json, jsx, markdown, mermaid, nginx, php, plaintext, python, scheme, shell, sql, svelte, toml, ts, tsrx, tsx, vue, yaml];
const highlighter = createHighlighter({ languages: codeLanguages });
const languageNames = new Set(codeLanguages.flatMap(({ name, aliases = [] }) => [name, ...aliases].map((alias) => alias.toLowerCase())));

/** Whether the highlighter knows a lang by its name or an alias, in any letter case. */
export const isCodeLanguage = (lang: string) => languageNames.has(lang.trim().toLowerCase());

type Role = keyof SyntaxColors;
const roles = themeTokenClasses.filter((role): role is Role => role !== 'token');

/** The palette token each class of code takes in a look without syntax colors of its own. */
const paletteSyntax: Readonly<Record<Role, typeof paletteTokens[number]>> = {
  keyword: 'accent-ink', function: 'accent-ink', command: 'accent-ink', tag: 'accent-ink', heading: 'accent-ink', link: 'accent-ink',
  string: 'ok-ink', 'code-inline': 'ok-ink', inserted: 'ok-ink',
  number: 'warn-ink', literal: 'warn-ink', type: 'warn-ink', attr: 'warn-ink', selector: 'warn-ink', meta: 'warn-ink',
  deleted: 'bad-ink', comment: 'muted', property: 'fg', operator: 'fg', variable: 'fg',
};

// A marked, added or removed line lays the accent, ok or bad color over the block's background, so every color of code must also reach 4.5:1 on those lines.
function codeTokens(colors: Palette, syntax: SyntaxColors | undefined, appearance: PageTheme): string {
  const line = (color: string) => composite(`${color}${appearance === 'light' ? '26' : '33'}`, colors.sunken);
  const marks = { mark: line(colors.accent), ins: line(colors.ok), del: line(colors.bad) };
  const fitted = (value: string) => fitHex(value, [colors.sunken, ...Object.values(marks)], 4.5);
  return [
    `--code-text:${fitted(colors.fg)}`,
    `--code-gutter:${fitted(colors.muted)}`,
    ...Object.entries(marks).map(([name, value]) => `--code-${name}:${value}`),
    ...roles.map((role) => `--syntax-${role}:${fitted(syntax?.[role] ?? colors[paletteSyntax[role]])}`),
  ].join(';');
}

const codeRules = [
  '.code{margin-inline:0;background:var(--sunken);border-radius:min(var(--radius),8px);overflow:hidden}',
  '.code>*+*{margin-top:0}',
  '.code>figcaption{padding:8px 16px;border-bottom:1px solid var(--line);font:500 12px/1.4 var(--f-mono);color:var(--muted);max-width:none}',
  '.code pre{margin:0;padding:12px 0;border-radius:0;background:none;color:var(--code-text);font:13px/1.6 var(--f-mono);font-variant-ligatures:none}',
  '.code code{font:inherit;background:none;padding:0;border-radius:0}',
  '.code .th-line{display:inline-block;min-width:100%;padding:0 16px}',
  '.code .th-line::before{display:inline-block;color:var(--code-gutter);text-align:right;user-select:none;-webkit-user-select:none}',
  '.code .th-code--line-numbers .th-line::before{content:attr(data-line);min-width:3ch;margin-right:16px}',
  '.code.diff .th-line::before{content:" ";min-width:1ch;margin-right:12px}',
  '.code.diff .th-line--inserted::before{content:"+";color:var(--syntax-inserted)}',
  '.code.diff .th-line--deleted::before{content:"−";color:var(--syntax-deleted)}',
  '.code.diff .th-code--line-numbers .th-line::before{content:attr(data-line) "  ";min-width:6ch}',
  '.code.diff .th-code--line-numbers .th-line--inserted::before{content:attr(data-line) " +"}',
  '.code.diff .th-code--line-numbers .th-line--deleted::before{content:attr(data-line) " −"}',
  '.code .th-line--highlighted{background:var(--code-mark);box-shadow:inset 3px 0 var(--accent)}',
  '.code .th-line--inserted{background:var(--code-ins)}',
  '.code .th-line--deleted{background:var(--code-del)}',
  '@media (forced-colors:active){.code .th-line--highlighted{outline:1px solid CanvasText;outline-offset:-1px}}',
  ...roles.map((role) => `.code .th-${role}{color:var(--syntax-${role})}`),
].join('\n');

export const codeStyle = (colors: (appearance: PageTheme) => Palette, syntax?: Record<PageTheme, SyntaxColors>) =>
  `:root{${codeTokens(colors('light'), syntax?.light, 'light')}}\n${darkRule(codeTokens(colors('dark'), syntax?.dark, 'dark'))}\n${codeRules}`;

/** The 1-based inclusive line ranges a value such as 2,4-6 lists, or why one of them fails, worded to follow "Attribute highlight of <code> at LINE:COLUMN". */
export function lineRanges(value: string): [number, number][] | string {
  const ranges: [number, number][] = [];
  for (const part of value.split(',').map((item) => item.trim())) {
    const match = /^(\d{1,6})(?:\s*-\s*(\d{1,6}))?$/.exec(part);
    if (!match) return part ? `holds ${part}, which is not a line number or a range such as 3-5` : 'must list line numbers or ranges such as 3 or 2,4-6';
    const [start, end] = [Number(match[1]), Number(match[2] ?? match[1])];
    if (start < 1) return `holds ${part}, but lines count from 1`;
    if (end < start) return `holds ${part}, which ends before it starts`;
    ranges.push([start, end]);
  }
  return ranges;
}

/** The code a block holds, without the line break after its opening tag or the blank space after its last line. */
export const codeSource = (text: string) => text.replace(/\r\n?/g, '\n').replace(/^\n/, '').trimEnd();

export type CodeBlock = { readonly code: string; readonly lang?: string; readonly filename?: string; readonly lines?: boolean; readonly highlight?: string; readonly diff?: boolean };

/**
 * A code block as plain HTML: the code highlighted in its language, or as escaped plain text for a language it does not know, under its file name.
 * A diff block reads the first character of each line as its marker and drops it from the code.
 */
export function renderCode({ code, lang, filename, lines = false, highlight = '', diff: isDiff = false }: CodeBlock, attributes: Iterable<readonly [string, string]> = []): string {
  let source = codeSource(code);
  const count = source.split('\n').length;
  const classes: string[][] = Array.from({ length: count }, () => []);
  if (isDiff) {
    source = source.split('\n').map((line, index) => {
      const marker = line[0];
      if (marker === '+' || marker === '-') classes[index]!.push(marker === '+' ? 'th-line--inserted' : 'th-line--deleted');
      return marker === '+' || marker === '-' || marker === ' ' ? line.slice(1) : line;
    }).join('\n');
  }
  const ranges = highlight ? lineRanges(highlight) : [];
  // A count of open ranges at each line marks any number of ranges in one pass over the lines.
  const open = Array.from({ length: count + 1 }, () => 0);
  if (typeof ranges !== 'string') for (const [start, end] of ranges) if (start <= count) { open[start - 1]!++; open[Math.min(end, count)]!--; }
  for (let index = 0, depth = 0; index < count; index++) if ((depth += open[index]!) > 0) classes[index]!.push('th-line--highlighted');
  // One decoration over every line makes each line its own element, which CSS numbers and marks; the classes go on afterwards because the highlighter matches every decoration against every line.
  const block = highlighter.highlight(source, { lang, lineNumbers: lines, decorations: [{ lines: [1, count] }] }).html
    .replace(/<span class="th-line" data-line="(\d+)">/g, (line, number: string) => classes[Number(number) - 1]!.length ? `<span class="th-line ${classes[Number(number) - 1]!.join(' ')}" data-line="${number}">` : line);
  return tag('figure', [['class', isDiff ? 'code diff' : 'code'], ...attributes], `${filename ? `<figcaption>${escapeText(filename)}</figcaption>` : ''}${block}`);
}
