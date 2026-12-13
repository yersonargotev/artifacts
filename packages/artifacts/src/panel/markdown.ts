import { Marked, type Tokens } from 'marked';
import { brokenLinkLabels, type PageLink } from './model.ts';
import { darkRule } from './theme.ts';

const escape = (value: string) => value.replace(/[&<>"']/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]!);
const scheme = /^([a-z][a-z0-9+.-]*):/i;
const titled = (title: string | null | undefined) => title ? ` title="${escape(title)}"` : '';

// Light is the default. Dark applies when the panel sets data-theme="dark", or when no panel theme is set and the viewer's system is dark.
// Dark takes the panel's Grafito tokens. This package ships without the palette, so tests/panel-conventions.test.ts checks the values against it.
const dark = '--fg:#ececef;--bg:#18181b;--muted:#a9a9b3;--line:#2e2e34;--code:#1f1f23;--link:#8ab4f8;--broken:#f28b9b;color-scheme:dark';
const style = [
  ':root{--fg:#1f2328;--bg:#fff;--muted:#59636e;--line:#d1d9e0;--code:#f6f8fa;--link:#0969da;--broken:#cf222e;color-scheme:light;color:var(--fg);background:var(--bg);font:16px/1.6 system-ui,-apple-system,"Segoe UI",sans-serif}',
  darkRule(dark),
  'body{margin:0;padding:24px 20px 40px}main{max-width:72ch;margin:0 auto;overflow-wrap:anywhere}main>:first-child{margin-top:0}',
  'h1,h2,h3,h4,h5,h6{line-height:1.25;margin:1.4em 0 .5em}h1{font-size:2em}h2{font-size:1.5em;border-bottom:1px solid var(--line);padding-bottom:.3em}',
  'a{color:var(--link)}.broken-link{color:var(--broken);text-decoration:underline wavy;text-underline-offset:3px}',
  'code{font:.9em/1.5 ui-monospace,SFMono-Regular,Menlo,monospace;background:var(--code);border-radius:4px;padding:.15em .35em}',
  'pre{background:var(--code);border-radius:8px;padding:12px 16px;overflow:auto}pre code{padding:0;background:none}',
  'blockquote{margin:0;padding:0 1em;color:var(--muted);border-left:4px solid var(--line)}',
  'table{border-collapse:collapse;display:block;max-width:100%;overflow:auto}th,td{border:1px solid var(--line);padding:6px 12px}th{background:var(--code)}',
  'img{max-width:100%}hr{border:0;border-top:1px solid var(--line)}',
].join('');

/** `theme` is the panel's theme. Without it the page follows the viewer's system theme. */
export function markdownDocument(markdown: string, links: readonly PageLink[], theme?: 'dark' | 'light') {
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
  return `<!doctype html><html lang="es"${theme === undefined ? '' : ` data-theme="${theme}"`}><head><meta charset="utf-8"><meta name="referrer" content="no-referrer"><style>${style}</style></head><body><main>${body}</main></body></html>`;
}
