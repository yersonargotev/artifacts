import { Marked, type Tokens } from 'marked';
import type { Snapshot } from '@yargote/artifacts-contracts';
import { bandRule, defaultDirection, directionStyle, fontFaceRules, pageDesign } from '../page/design.ts';
import { brokenLinkLabels, type PageLink } from './model.ts';

const escape = (value: string) => value.replace(/[&<>"']/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]!);
const scheme = /^([a-z][a-z0-9+.-]*):/i;
const titled = (title: string | null | undefined) => title ? ` title="${escape(title)}"` : '';

const style = [
  ':root{--page-top:24px;color:var(--fg);background:var(--page);font:var(--body-size)/1.6 var(--f-body)}',
  'body{margin:0;padding:var(--page-top) 20px 40px}main{max-width:72ch;margin:0 auto;overflow-wrap:anywhere}main>:first-child{margin-top:0}',
  'h1,h2,h3,h4,h5,h6{font-family:var(--f-display);font-weight:min(700,var(--display-weight));letter-spacing:var(--display-tracking);line-height:1.25;margin:1.4em 0 .5em}h1{font-size:calc(2em*var(--display-scale));font-weight:var(--display-weight)}h2{font-size:calc(1.5em*var(--display-scale));border-bottom:var(--rule);padding-bottom:.3em}',
  'a{color:var(--accent-ink)}.broken-link{color:var(--bad-ink);text-decoration:underline wavy;text-underline-offset:3px}',
  'code{font:.9em/1.5 var(--f-mono);background:color-mix(in srgb,var(--fg) 8%,transparent);border-radius:min(var(--radius),4px);padding:.15em .35em}',
  'pre{background:var(--sunken);border-radius:min(var(--radius),8px);padding:12px 16px;overflow:auto}pre code{padding:0;background:none}',
  'blockquote{margin:0;padding:0 1em;color:var(--muted);border-left:4px solid var(--line)}',
  'table{border-collapse:collapse;display:block;max-width:100%;overflow:auto}th,td{border:1px solid var(--line);padding:6px 12px}th{background:var(--sunken)}',
  'img{max-width:100%;border-radius:var(--radius)}hr{border:0;border-top:var(--rule)}',
].join('');

/** `theme` is the panel's theme. Without it the page follows the viewer's system theme. A Markdown revision written before directions existed takes the default direction. */
export function markdownDocument({ text: markdown, direction = defaultDirection }: Pick<Snapshot['content'], 'text' | 'direction'>, links: readonly PageLink[], theme?: 'dark' | 'light') {
  const byHref = new Map(links.map((link) => [link.href, link]));
  const renderer = new Marked({ gfm: true, async: false, renderer: {
    html: ({ text, block }: Tokens.HTML | Tokens.Tag) => block ? `<p>${escape(text.trimEnd())}</p>\n` : escape(text),
    link(token: Tokens.Link) {
      const body = this.parser.parseInline(token.tokens);
      const { href } = token;
      if (href.startsWith('#')) return `<a href="${escape(href)}"${titled(token.title)}>${body}</a>`;
      const protocol = scheme.exec(href)?.[1]?.toLowerCase();
      if (protocol === 'http' || protocol === 'https') return `<a href="${escape(href)}"${titled(token.title)} target="_blank" rel="noopener noreferrer">${body}</a>`;
      if (protocol === 'mailto') return `<a href="${escape(href)}"${titled(token.title)}>${body}</a>`;
      const link = protocol === undefined ? byHref.get(href) : undefined;
      if (link?.target.state === 'resolved') return `<a href="/artifacts/${escape(encodeURIComponent(link.target.artifactId))}" target="_top"${titled(link.target.title)}>${body}</a>`;
      if (link?.target.state === 'broken') return `<span class="broken-link" title="${escape(brokenLinkLabels[link.target.reason])}">${body}</span>`;
      return body;
    },
    image: ({ href, title, text }: Tokens.Image) => /^data:image\//i.test(href) ? `<img src="${escape(href)}" alt="${escape(text)}"${titled(title)}>` : escape(text),
  } });
  const body = renderer.parse(markdown) as string;
  const look = directionStyle(direction);
  const faces = fontFaceRules(pageDesign.faces.filter(({ family }) => look.families.has(family)));
  const band = direction.ground === 'band' ? bandRule('main>h1:first-child') : '';
  return `<!doctype html><html lang="es"${theme === undefined ? '' : ` data-theme="${theme}"`}><head><meta charset="utf-8"><meta name="referrer" content="no-referrer"><style>\n${faces}\n${look.css}\n${style}${band}\n</style></head><body><main>${body}</main></body></html>`;
}
