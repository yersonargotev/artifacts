import { sha256Hex } from '@yargote/artifacts-contracts/serialization';
import { darkRule } from '../panel/theme.ts';
import { fontFaces } from './fonts.ts';

export type PageDesign = { readonly stylesheet: string; readonly faces: readonly { readonly family: string; readonly style: string; readonly weight: string; readonly sha256: string; readonly woff2: string }[] };

// The provisional direction is the house look of the artifacts-design starter: Catppuccin Latte in light and Mocha in dark, with Blue as the accent.
const light = '--page:#eff1f5;--surface:#ffffff;--sunken:#e6e9ef;--line:#ccd0da;--fg:#4c4f69;--muted:#5c5f77;--accent:#1e66f5;--accent-ink:#1957d0;--ok:#40a02b;--warn:#df8e1d;--bad:#d20f39;color-scheme:light';
const dark = '--page:#181825;--surface:#1e1e2e;--sunken:#11111b;--line:#313244;--fg:#cdd6f4;--muted:#a6adc8;--accent:#89b4fa;--accent-ink:#89b4fa;--ok:#a6e3a1;--warn:#f9e2af;--bad:#f38ba8;color-scheme:dark';

const stylesheet = [
  `:root{${light}}`,
  darkRule(dark),
  ':root{--neutral-soft:color-mix(in srgb,var(--fg) 9%,var(--surface));--warn-soft:color-mix(in srgb,var(--warn) 14%,var(--surface));--f-display:"Bricolage Grotesque","Avenir Next",system-ui,sans-serif;--f-body:"Public Sans","Segoe UI",system-ui,sans-serif;--f-mono:"JetBrains Mono",ui-monospace,"SF Mono",Menlo,Consolas,monospace;--radius:10px;--width:1120px;--measure:70ch}',
  '*,*::before,*::after{box-sizing:border-box}',
  'html{background:var(--page)}',
  'body{margin:0;background:var(--page);color:var(--fg);font:15px/1.55 var(--f-body);-webkit-font-smoothing:antialiased;text-size-adjust:100%}',
  '.page{max-width:var(--width);margin:0 auto;padding:32px max(16px,env(safe-area-inset-right,0px)) 64px max(16px,env(safe-area-inset-left,0px));overflow-wrap:break-word}',
  '.page :where(h1,h2,h3,h4,h5,h6,p,ul,ol,dl,dd,pre,blockquote,figure,hr){margin:0}',
  '.page :where(section,article,header,footer,div,li,dd,td,th,blockquote,figure,details,.note)>*+*{margin-top:12px}',
  '.page>*+*{margin-top:20px}',
  '.page :where(*)+:where(h2,section,article){margin-top:36px}',
  '.page :where(*)+:where(h3,h4,h5,h6){margin-top:24px}',
  '.page :where(h1,h2,h3,h4,h5,h6)+*{margin-top:10px}',
  '.page :where(p,ul,ol,dl,blockquote,figcaption,h1,h2,h3,h4,h5,h6){max-width:var(--measure)}',
  'h1,h2,h3,h4,h5,h6{font-family:var(--f-display);text-wrap:balance;letter-spacing:-.01em}',
  'h1{font-size:clamp(28px,4vw,40px);line-height:1.05;font-weight:700}',
  'h2{font-size:clamp(20px,2.4vw,24px);line-height:1.2;font-weight:700}',
  'h3{font-size:17px;line-height:1.3;font-weight:600}',
  'h4,h5,h6{font-size:15px;line-height:1.35;font-weight:600}',
  'h1+p,header>h1~p{color:var(--muted);font-size:16px}',
  'header>p:has(+h1){font:600 12px/1.35 var(--f-body);color:var(--muted)}',
  'header>p:has(+h1)+h1{margin-top:8px}',
  'a{color:var(--accent-ink);text-underline-offset:3px}',
  'strong,b{font-weight:650}',
  'small{font-size:.86em}',
  'mark{background:var(--warn-soft);color:inherit;border-radius:3px;padding:0 .15em}',
  'abbr[title]{text-decoration:underline dotted;text-underline-offset:3px}',
  'code,kbd,pre{font-family:var(--f-mono);font-size:.86em}',
  ':not(pre)>code,kbd{background:var(--neutral-soft);border-radius:5px;padding:.1em .35em}',
  'kbd{border:1px solid var(--line);border-bottom-width:2px}',
  'pre{padding:14px 16px;background:var(--sunken);border-radius:8px;overflow-x:auto;line-height:1.5;white-space:pre}',
  'ul,ol{padding-left:1.4em}',
  'li::marker{color:var(--muted)}',
  'li+li{margin-top:4px}',
  'dt{font:600 12px/1.35 var(--f-body);color:var(--muted)}',
  'dd{margin:2px 0 0}',
  'dd+dt{margin-top:12px}',
  'blockquote{border-left:3px solid var(--line);padding:2px 0 2px 14px;color:var(--muted)}',
  'hr{border:0;border-top:1px solid var(--line)}',
  'img{display:block;max-width:100%;height:auto;border-radius:var(--radius)}',
  'p img,li img,td img,th img{display:inline-block;vertical-align:middle}',
  'figcaption{font-size:13px;color:var(--muted)}',
  'figure>figcaption{margin-top:8px}',
  'header{display:grid}',
  'footer{font-size:12.5px;color:var(--muted);border-top:1px solid var(--line);padding-top:16px}',
  'details{background:var(--surface);border:1px solid var(--line);border-radius:var(--radius);padding:0 16px}',
  'details[open]{padding-bottom:16px}',
  'summary{cursor:pointer;padding:12px 0;font-weight:600;list-style-position:inside}',
  'summary::marker{color:var(--muted)}',
  'details>summary+*{margin-top:0}',
  '.note{border-left:3px solid var(--accent);padding:2px 0 2px 14px;max-width:72ch}',
  '.note>*+*{margin-top:4px}',
  '.note.ok{border-color:var(--ok)}',
  '.note.warn{border-color:var(--warn)}',
  '.note.bad{border-color:var(--bad)}',
  '.table{background:var(--surface);border:1px solid var(--line);border-radius:var(--radius);overflow-x:auto}',
  'table{width:100%;border-collapse:collapse;font-size:14px}',
  'caption{caption-side:top;padding:12px 14px;text-align:left;font:600 14px/1.35 var(--f-display);border-bottom:1px solid var(--line)}',
  'th{font:600 12px/1.35 var(--f-body);color:var(--muted);text-align:left;padding:10px 14px;background:var(--sunken);border-bottom:1px solid var(--line);white-space:nowrap}',
  'td{padding:11px 14px;border-bottom:1px solid var(--line);vertical-align:top;font-variant-numeric:tabular-nums}',
  'tbody th{background:none;color:var(--fg);font-size:14px;font-weight:600;white-space:normal;vertical-align:top;padding:11px 14px}',
  'tr:last-child>td,tr:last-child>th{border-bottom:0}',
  'thead tr:last-child>th{border-bottom:1px solid var(--line)}',
  ':focus-visible{outline:2px solid var(--accent);outline-offset:2px}',
  '@media (max-width:720px){.page{padding-top:24px;padding-bottom:48px}}',
  '@media (hover:hover) and (pointer:fine){tbody tr:hover>td{background:var(--sunken)}summary:hover{color:var(--accent-ink)}}',
].join('\n');

export const pageDesign: PageDesign = { stylesheet, faces: fontFaces };

/** Names the stylesheet and font faces every page renders with, so an export records which design baked it. */
export const designVersion = sha256Hex(JSON.stringify([pageDesign.stylesheet, pageDesign.faces.map(({ family, style, weight, sha256 }) => [family, style, weight, sha256])])).slice(0, 12);
