import { accents, grounds, pageThemes, shapes, type Direction, type Snapshot, type Theme } from '@yargote/artifacts-contracts';
import { pageCalloutTones, pagePaints } from '@yargote/artifacts-contracts/page';
import { sha256Hex } from '@yargote/artifacts-contracts/serialization';
import { typeScale } from '@artifacts/palette';
import { darkRule } from '../panel/theme.ts';
import { barStyle, chartStyle } from './chart.ts';
import { codeStyle, renderCode } from './code.ts';
import * as components from './components.ts';
import { enhancementScript } from './enhancement.ts';
import { fontFaces } from './fonts.ts';
import { directionSeries, palette, paletteTokens, solidTokens, themePalette, themeSeries, type PageTheme, type Palette } from './palette.ts';
import { directionShapes, pairings, themeGround, themeLooks } from './themes.ts';

export type FontFace = { readonly family: string; readonly style: string; readonly weight: string; readonly sha256: string; readonly woff2: string };
export type PageDesign = { readonly stylesheet: string; readonly faces: readonly FontFace[] };

/** The look of a page or Markdown that stores neither a theme nor a direction, and of every new one that names no theme. */
export const defaultTheme: Theme = { name: 'catppuccin' };

/** A handful of directions that together show the range, for the specimen page. */
export const specimenDirections: readonly Direction[] = [
  { ground: 'cool', accent: 'blue', type: 'grotesque', shape: 'bordered' },
  { ground: 'warm', accent: 'copper', type: 'literary', shape: 'soft' },
  { ground: 'white', accent: 'ink', type: 'technical', shape: 'hairline' },
  { ground: 'tinted', accent: 'teal', type: 'modern', shape: 'filled' },
  { ground: 'band', accent: 'indigo', type: 'editorial', shape: 'bordered' },
  { ground: 'white', accent: 'magenta', type: 'elegant', shape: 'block' },
  { ground: 'warm', accent: 'olive', type: 'book', shape: 'hairline' },
  { ground: 'tinted', accent: 'violet', type: 'plain', shape: 'soft' },
];

const families = {
  'Bricolage Grotesque': '"Bricolage Grotesque","Avenir Next",system-ui,sans-serif',
  'Public Sans': '"Public Sans","Segoe UI",system-ui,sans-serif',
  Newsreader: 'Newsreader,Charter,Georgia,serif',
  'JetBrains Mono': '"JetBrains Mono",ui-monospace,"SF Mono",Menlo,Consolas,monospace',
  Inter: 'Inter,"Segoe UI",system-ui,sans-serif',
  'Space Grotesk': '"Space Grotesk","Avenir Next",system-ui,sans-serif',
  Fraunces: 'Fraunces,"Iowan Old Style",Georgia,serif',
  Literata: 'Literata,Charter,Georgia,serif',
  'Instrument Serif': '"Instrument Serif","Iowan Old Style",Georgia,serif',
  Geist: 'Geist,"Segoe UI",system-ui,sans-serif',
  'Geist Mono': '"Geist Mono",ui-monospace,"SF Mono",Menlo,Consolas,monospace',
} as const satisfies Record<typeof fontFaces[number]['family'], string>;
type Shape = typeof shapes[number];
type ShapeSize = { radius: number; pad: number };

// A box is a surface that sets content apart, such as a table or an expandable row. A rule separates sections.
const shapeTokens: Record<Shape, (size: ShapeSize) => string> = {
  hairline: ({ radius, pad }) => `--radius:${radius}px;--box-bg:transparent;--box-solid:var(--page);--box-border:1px solid var(--line);--box-shadow:none;--box-pad:${pad}px;--rule:1px solid var(--line)`,
  bordered: ({ radius, pad }) => `--radius:${radius}px;--box-bg:var(--surface);--box-solid:var(--surface);--box-border:1px solid var(--line);--box-shadow:none;--box-pad:${pad}px;--rule:1px solid var(--line)`,
  filled: ({ radius, pad }) => `--radius:${radius}px;--box-bg:var(--sunken);--box-solid:var(--sunken);--box-border:1px solid transparent;--box-shadow:none;--box-pad:${pad}px;--rule:1px solid var(--line)`,
  soft: ({ radius, pad }) => `--radius:${radius}px;--box-bg:var(--surface);--box-solid:var(--surface);--box-border:1px solid transparent;--box-shadow:0 1px 2px #0000000d,0 10px 28px #00000014;--box-pad:${pad}px;--rule:1px solid var(--line)`,
  block: ({ radius, pad }) => `--radius:${radius}px;--box-bg:var(--surface);--box-solid:var(--surface);--box-border:2px solid var(--fg);--box-shadow:none;--box-pad:${pad}px;--rule:2px solid var(--fg)`,
};

const declarations = (values: Palette, theme: PageTheme) => `${paletteTokens.map((token) => `--${token}:${values[token]}`).join(';')};color-scheme:${theme}`;
const colors = (direction: Direction, theme: PageTheme) => declarations(palette(direction, theme), theme);

/** The CSS custom properties a direction sets, in light by default and in dark under the dark rule, and the font families it uses. */
export function directionStyle(direction: Direction): { css: string; families: ReadonlySet<string> } {
  const { display, body, mono, weight, tracking, scale, size } = pairings[direction.type];
  const type = `--f-display:${families[display]};--f-body:${families[body]};--f-mono:${families[mono]};--display-weight:${weight};--display-tracking:${tracking};--display-scale:${scale};--body-size:${size}px`;
  return { css: `:root{${colors(direction, 'light')};${type};${shapeTokens[direction.shape](directionShapes[direction.shape])}}\n${darkRule(colors(direction, 'dark'))}`, families: new Set([display, body, mono]) };
}

const textSizes = Object.entries(typeScale).map(([step, size]) => `--text-${step}:${size}px`).join(';');

/**
 * The type of a theme on the panel's scale, following the shared stylesheet. That stylesheet already sets labels, captions and table text at sizes on the scale, so these rules move only what it sets elsewhere.
 */
export const themeRules = [
  'h1{font-size:var(--text-2xl);line-height:1.2}',
  'h2{font-size:var(--text-xl);line-height:1.3}',
  'h3{font-size:var(--text-lg);line-height:1.4}',
  'h4,h5,h6{font-size:var(--text-md)}',
  '.stat>dd{font-size:var(--text-2xl)}',
  'footer{font-size:var(--text-xs)}',
  '.pill{font-size:var(--text-2xs)}',
].join('\n');

/** The headings of a theme whose type pairing scales them, on the panel's type scale. */
export const scaledHeadingRules = 'h1{font-size:calc(var(--text-2xl)*var(--display-scale))}\nh2{font-size:calc(var(--text-xl)*var(--display-scale))}\nh3{font-size:calc(var(--text-lg)*var(--display-scale))}';

const accentOf = (theme: Theme) => theme.accent ?? pageThemes.find(({ name }) => name === theme.name)!.accent;
const colorsOf = (theme: Theme) => (appearance: PageTheme) => themePalette(theme.name, accentOf(theme), appearance);

/** The chart series colors as --s1 to --s6, in light by default and in dark under the dark rule. */
const seriesStyle = (colors: (appearance: PageTheme) => readonly string[]) => {
  const declare = (appearance: PageTheme) => colors(appearance).map((value, index) => `--s${index + 1}:${value}`).join(';');
  return `:root{${declare('light')}}\n${darkRule(declare('dark'))}`;
};

/** The CSS custom properties a theme sets, in light by default and in dark under the dark rule, with the panel's type scale, and the font families it uses. */
export function themeStyle(theme: Theme): { css: string; families: ReadonlySet<string> } {
  const shape = theme.shape ?? pageThemes.find(({ name }) => name === theme.name)!.shape;
  const look = themeLooks[theme.name];
  const { display, body, mono, weight, tracking, scale } = look.type;
  const type = `--f-display:${families[display]};--f-body:${families[body]};--f-mono:${families[mono]};--display-weight:${weight};--display-tracking:${tracking};--display-scale:${scale};${textSizes};--body-size:var(--text-md)`;
  const themeColors = (appearance: PageTheme) => declarations(colorsOf(theme)(appearance), appearance);
  return { css: `:root{${themeColors('light')};${type};${shapeTokens[shape](look.shapes[shape])}}\n${darkRule(themeColors('dark'))}`, families: new Set([display, body, mono]) };
}
// Only dark sets the solid fills, and only a page with a variant carries them, so every other page serves as before.
const solidStyle = (dark: Palette) => darkRule(solidTokens.map((token) => `--${token}:${dark[token]}`).join(';'));

/**
 * The look of a page or Markdown: a stored direction renders exactly as it did before themes, with the band rule at `bandSelector` for the band ground, and anything else renders its theme, or the default theme, with the theme's type rules.
 * `rules` follows the renderer's stylesheet, `code` builds the stylesheet of code blocks, which a document carries only when it holds one, `solid` sets the dark solid fills, which a page carries only when a component takes a variant, and `series` the colors of chart series, which it carries only when it holds a chart that needs them.
 */
export function contentLook({ theme, direction }: Pick<Snapshot['content'], 'theme' | 'direction'>, bandSelector: string): { css: string; families: ReadonlySet<string>; rules: string; code: () => string; solid: () => string; series: () => string } {
  if (direction) {
    return {
      ...directionStyle(direction),
      rules: direction.ground === 'band' ? bandRule(bandSelector) : '',
      code: () => codeStyle((appearance) => palette(direction, appearance)),
      solid: () => solidStyle(palette(direction, 'dark')),
      series: () => seriesStyle((appearance) => directionSeries(direction, appearance)),
    };
  }
  const look = theme ?? defaultTheme;
  const rules = [themeRules, ...(themeLooks[look.name].type.scale === 1 ? [] : [scaledHeadingRules]), ...(themeGround(look.name) === 'band' ? [bandRule(bandSelector)] : [])].join('\n');
  return {
    ...themeStyle(look),
    rules,
    code: () => codeStyle(colorsOf(look), themeLooks[look.name].syntax),
    solid: () => solidStyle(colorsOf(look)('dark')),
    series: () => seriesStyle((appearance) => themeSeries(look.name, accentOf(look), appearance)),
  };
}

export const fontFaceRules = (faces: readonly FontFace[]) => faces.map(({ family, style, weight, woff2 }) => `@font-face{font-family:"${family}";font-style:${style};font-weight:${weight};font-display:swap;src:url(data:font/woff2;base64,${woff2}) format("woff2")}`).join('\n');

/** A full-width band behind the element that opens a page, in a deep shade of the accent, for the band ground. */
export const bandRule = (selector: string) => `${selector}{--fg:var(--on-band);--muted:var(--on-band-muted);--accent-ink:var(--on-band);color:var(--fg);background:var(--band);border-image:conic-gradient(var(--band) 0 0) fill 0//0 100vmax;margin-top:calc(0px - var(--page-top));padding-top:calc(var(--page-top) + 12px);padding-bottom:28px}`;

const stylesheet = [
  ':root{--width:1120px;--measure:70ch;--page-top:32px}',
  '*,*::before,*::after{box-sizing:border-box}',
  'html{background:var(--page)}',
  'body{margin:0;background:var(--page);color:var(--fg);font:var(--body-size)/1.55 var(--f-body);-webkit-font-smoothing:antialiased;text-size-adjust:100%}',
  '.page{max-width:var(--width);margin:0 auto;padding:var(--page-top) max(16px,env(safe-area-inset-right,0px)) 64px max(16px,env(safe-area-inset-left,0px));overflow-wrap:break-word}',
  '.page :where(h1,h2,h3,h4,h5,h6,p,ul,ol,dl,dd,pre,blockquote,figure,hr){margin:0}',
  '.page :where(section,article,header,footer,div,li,dd,td,th,blockquote,figure,details,.note)>*+*{margin-top:12px}',
  '.page>*+*{margin-top:20px}',
  '.page :where(*)+:where(h2,section,article){margin-top:36px}',
  '.page :where(*)+:where(h3,h4,h5,h6){margin-top:24px}',
  '.page :where(h1,h2,h3,h4,h5,h6)+*{margin-top:10px}',
  '.page :where(p,ul,ol,dl,blockquote,figcaption,h1,h2,h3,h4,h5,h6){max-width:var(--measure)}',
  'h1,h2,h3,h4,h5,h6{font-family:var(--f-display);text-wrap:balance;letter-spacing:var(--display-tracking)}',
  'h1{font-size:calc(clamp(28px,4vw,40px)*var(--display-scale));line-height:1.05;font-weight:var(--display-weight)}',
  'h2{font-size:calc(clamp(20px,2.4vw,24px)*var(--display-scale));line-height:1.2;font-weight:var(--display-weight)}',
  'h3{font-size:calc(17px*var(--display-scale));line-height:1.3;font-weight:min(600,var(--display-weight))}',
  'h4,h5,h6{font-size:15px;line-height:1.35;font-weight:min(600,var(--display-weight))}',
  'h1+p,header>h1~p{color:var(--muted);font-size:16px}',
  'header>p:has(+h1){font:600 12px/1.35 var(--f-body);color:var(--muted)}',
  'header>p:has(+h1)+h1{margin-top:8px}',
  'a{color:var(--accent-ink);text-underline-offset:3px}',
  'strong,b{font-weight:650}',
  'small{font-size:.86em}',
  'mark{background:var(--warn-soft);color:inherit;border-radius:3px;padding:0 .15em}',
  'abbr[title]{text-decoration:underline dotted;text-underline-offset:3px}',
  'code,kbd,pre{font-family:var(--f-mono);font-size:.86em}',
  ':not(pre)>code,kbd{background:var(--neutral-soft);border-radius:min(var(--radius),5px);padding:.1em .35em}',
  'kbd{border:1px solid var(--line);border-bottom-width:2px}',
  'pre{padding:14px 16px;background:var(--sunken);border-radius:min(var(--radius),8px);overflow-x:auto;line-height:1.5;white-space:pre}',
  'ul,ol{padding-left:1.4em}',
  'li::marker{color:var(--muted)}',
  'li+li{margin-top:4px}',
  'dt{font:600 12px/1.35 var(--f-body);color:var(--muted)}',
  'dd{margin:2px 0 0}',
  'dd+dt{margin-top:12px}',
  'blockquote{border-left:3px solid var(--line);padding:2px 0 2px 14px;color:var(--muted)}',
  'hr{border:0;border-top:var(--rule)}',
  'img{display:block;max-width:100%;height:auto;border-radius:var(--radius)}',
  'p img,li img,td img,th img{display:inline-block;vertical-align:middle}',
  'figcaption{font-size:13px;color:var(--muted)}',
  'figure>figcaption{margin-top:8px}',
  'header{display:grid}',
  'footer{font-size:12.5px;color:var(--muted);border-top:var(--rule);padding-top:16px}',
  'details{background:var(--box-bg);border:var(--box-border);border-radius:var(--radius);box-shadow:var(--box-shadow);padding:0 var(--box-pad)}',
  'details[open]{padding-bottom:var(--box-pad)}',
  'summary{cursor:pointer;padding:12px 0;font-weight:600;list-style-position:inside}',
  'summary::marker{color:var(--muted)}',
  'details>summary+*{margin-top:0}',
  '.note{border-left:3px solid var(--accent);padding:2px 0 2px 14px;max-width:72ch}',
  '.note>*+*{margin-top:4px}',
  '.note.ok{border-color:var(--ok)}',
  '.note.warn{border-color:var(--warn)}',
  '.note.bad{border-color:var(--bad)}',
  `.table{background:${components.scrollCue('var(--box-solid)', 'var(--box-bg)')};border:var(--box-border);border-radius:var(--radius);box-shadow:var(--box-shadow);overflow-x:auto;scrollbar-width:thin;scrollbar-color:var(--line-strong) transparent}`,
  'table{width:100%;border-collapse:collapse;font-size:14px;overflow-wrap:normal}',
  'caption{caption-side:top;padding:12px 14px;text-align:left;font:min(600,var(--display-weight)) 14px/1.35 var(--f-display);border-bottom:1px solid var(--line)}',
  'th{font:600 12px/1.35 var(--f-body);color:var(--muted);text-align:left;padding:10px 14px;background:var(--neutral-soft);border-bottom:1px solid var(--line);white-space:nowrap}',
  'td{padding:11px 14px;border-bottom:1px solid var(--line);vertical-align:top;font-variant-numeric:tabular-nums}',
  'td.num{white-space:nowrap}',
  'td:not(.num),tbody th{min-width:7em}',
  'tbody th{background:none;color:var(--fg);font-size:14px;font-weight:600;white-space:normal;vertical-align:top;padding:11px 14px}',
  'tr:last-child>td,tr:last-child>th{border-bottom:0}',
  'thead tr:last-child>th{border-bottom:1px solid var(--line)}',
  '.stats{display:flex;flex-wrap:wrap;max-width:none;background:var(--box-bg);border:var(--box-border);border-radius:var(--radius);box-shadow:var(--box-shadow);overflow:hidden}',
  '.stat{flex:1 1 150px;display:flex;flex-direction:column-reverse;justify-content:flex-end;gap:2px;margin:-1px 0 0 -1px;padding:14px var(--box-pad);border-left:1px solid var(--line);border-top:1px solid var(--line)}',
  '.stat>dd{margin:0;font:700 26px/1.1 var(--f-display);font-variant-numeric:tabular-nums;color:var(--fg)}',
  '.stat>dt{font:400 13px/1.35 var(--f-body);color:var(--muted)}',
  '.pill{display:inline-flex;align-items:center;font:600 11.5px/1.25 var(--f-body);padding:3px 8px;border-radius:min(var(--radius),5px);background:var(--neutral-soft);color:var(--muted);white-space:nowrap;vertical-align:1px}',
  '.pill.accent{background:var(--accent-soft);color:var(--accent-ink)}',
  '.pill.ok{background:var(--ok-soft);color:var(--ok-ink)}',
  '.pill.warn{background:var(--warn-soft);color:var(--warn-ink)}',
  '.pill.bad{background:var(--bad-soft);color:var(--bad-ink)}',
  '.panel{background:var(--box-bg);border:var(--box-border);border-radius:var(--radius);box-shadow:var(--box-shadow);padding:var(--box-pad)}',
  '.rows{background:var(--box-bg);border:var(--box-border);border-radius:var(--radius);box-shadow:var(--box-shadow);overflow:hidden}',
  '.rows>details{background:none;border:0;border-radius:0;box-shadow:none;padding:0;margin:0}',
  '.rows>details+details{border-top:1px solid var(--line)}',
  '.rows>details>summary{padding:12px var(--box-pad)}',
  '.rows>details>:not(summary){margin-inline:var(--box-pad)}',
  '.rows>details[open]{padding-bottom:var(--box-pad)}',
  '.columns,.sidebar,.grid{display:grid;gap:24px;align-items:start}',
  '.columns{grid-auto-flow:column;grid-auto-columns:minmax(0,1fr)}',
  '.sidebar{grid-template-columns:minmax(0,1fr) minmax(0,18rem)}',
  '.sidebar:has(>aside:first-child){grid-template-columns:minmax(0,18rem) minmax(0,1fr)}',
  '.grid{grid-template-columns:repeat(auto-fit,minmax(min(240px,100%),1fr));gap:16px;align-items:stretch}',
  '.columns>*,.sidebar>*,.grid>*{margin:0;min-width:0}',
  '.chart{position:relative;margin:0;font-size:13px;color:var(--muted);font-variant-numeric:tabular-nums}',
  '.chart>*+*{margin-top:0}',
  '.chart ol,.chart ul{list-style:none;margin:0;padding:0;max-width:none}',
  '.chart li+li,.chart li>*{margin-top:0}',
  '.chart-marks{display:block;overflow:visible}',
  '.chart.bar{display:grid;grid-template-columns:fit-content(40%) minmax(0,1fr) auto;column-gap:12px}',
  '.chart.bar li{height:32px;line-height:32px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
  '.chart.bar .chart-values{color:var(--fg);text-align:right}',
  '.chart-track{fill:var(--neutral-soft)}',
  '.chart-bar{fill:var(--accent)}',
  '.chart-axis,.chart-grid{fill:none;stroke:var(--line);stroke-width:1}',
  '.chart.line{display:grid;grid-template-columns:auto minmax(0,1fr);column-gap:10px}',
  '.chart.line .chart-scale{display:flex;flex-direction:column;justify-content:space-between;height:160px;padding:5px 0;line-height:16px;text-align:right}',
  '.chart.line .chart-labels{grid-column:2;display:grid;grid-auto-flow:column;grid-auto-columns:minmax(0,1fr);margin-top:6px}',
  '.chart.line .chart-labels li{display:flex;justify-content:center;white-space:nowrap}',
  '.chart-area{fill:color-mix(in srgb,var(--accent) 14%,transparent)}',
  '.chart-line{fill:none;stroke:var(--accent);stroke-width:2;stroke-linejoin:round}',
  '.chart-dot{fill:none;stroke:var(--accent);stroke-width:7;stroke-linecap:round}',
  '.chart.donut{display:flex;flex-wrap:wrap;align-items:center;gap:16px 28px}',
  '.chart-ring{fill:none;stroke:var(--neutral-soft);stroke-width:18}',
  '.chart-slice{fill:none;stroke:var(--series);stroke-width:18}',
  '.chart-total{fill:var(--fg);font-family:var(--f-display);font-weight:700}',
  '.chart-legend{display:grid;gap:6px;flex:1 1 220px}',
  '.chart-legend li{display:grid;grid-template-columns:.7em minmax(0,1fr) auto auto;align-items:baseline;gap:8px}',
  '.chart-legend li>:nth-child(2){white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
  '.chart-legend b{color:var(--fg);font-weight:600;text-align:right}',
  '.chart-legend li>:last-child{min-width:3.6em;text-align:right}',
  '.chart-swatch{width:.7em;height:.7em;border-radius:min(var(--radius),3px);background:var(--series)}',
  '.c1{--series:var(--accent)}',
  '.c2{--series:color-mix(in oklab,var(--accent) 68%,var(--surface))}',
  '.c3{--series:color-mix(in oklab,var(--accent) 40%,var(--surface))}',
  '.c4{--series:var(--muted)}',
  '.c5{--series:color-mix(in oklab,var(--muted) 60%,var(--surface))}',
  '.c6{--series:color-mix(in oklab,var(--muted) 30%,var(--surface))}',
  '.sr-only{position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip-path:inset(50%);white-space:nowrap;border:0}',
  'svg.diagram{max-width:100%;height:auto;overflow:visible}',
  ...pagePaints.map((paint) => `.fill-${paint}{fill:var(--${paint})}.stroke-${paint}{stroke:var(--${paint})}`),
  ':focus-visible{outline:2px solid var(--accent);outline-offset:2px}',
  '@media (max-width:720px){:root{--page-top:24px}.page{padding-bottom:48px}th,td,tbody th{padding-inline:10px}.columns{grid-auto-flow:row}.sidebar,.sidebar:has(>aside:first-child){grid-template-columns:minmax(0,1fr)}}',
  '@media (hover:hover) and (pointer:fine){tbody tr:hover>td{background:var(--neutral-soft)}summary:hover{color:var(--accent-ink)}.rows>details>summary:hover{background:var(--neutral-soft)}}',
].join('\n');

export const pageDesign: PageDesign = { stylesheet, faces: fontFaces };

const everyDirectionStyle = grounds.flatMap((ground) => accents.map((accent) => directionStyle({ ground, accent, type: 'grotesque', shape: 'bordered' }).css));
const everyThemeStyle = pageThemes.flatMap(({ name, accents: themeAccents, shapes: themeShapes }) => [
  ...themeAccents.map((accent) => themeStyle({ name, accent }).css),
  ...themeShapes.map((shape) => themeStyle({ name, shape }).css),
]);
const everyDirectionShape = shapes.map((shape) => shapeTokens[shape](directionShapes[shape]));
const everyCodeStyle = [
  ...grounds.flatMap((ground) => accents.map((accent) => contentLook({ direction: { ground, accent, type: 'grotesque', shape: 'bordered' } }, '').code())),
  ...pageThemes.flatMap(({ name, accents: themeAccents }) => themeAccents.map((accent) => contentLook({ theme: { name, accent } }, '').code())),
];
const everySolidStyle = [
  ...grounds.flatMap((ground) => accents.map((accent) => contentLook({ direction: { ground, accent, type: 'grotesque', shape: 'bordered' } }, '').solid())),
  ...pageThemes.flatMap(({ name, accents: themeAccents }) => themeAccents.map((accent) => contentLook({ theme: { name, accent } }, '').solid())),
];
const everySeriesStyle = [
  ...grounds.flatMap((ground) => accents.map((accent) => contentLook({ direction: { ground, accent, type: 'grotesque', shape: 'bordered' } }, '').series())),
  ...pageThemes.flatMap(({ name, accents: themeAccents }) => themeAccents.map((accent) => contentLook({ theme: { name, accent } }, '').series())),
];
const highlighted = renderCode({ code: 'const a = 1;', lang: 'ts', lines: true });

const componentStyles = [...Object.values(components).filter((value) => typeof value === 'string'), ...pageCalloutTones.map(components.calloutIcon), components.renderMeter(1, 3, 'a'), components.renderTree('a/\n  b  # c', []), components.renderToc([{ id: 'a', text: 'A' }], [])];

/** Names the stylesheet, the palettes, type pairings, themes, shapes, code styles, solid fills, chart series colors and styles, the highlighter's markup, the component styles and markup, and the font faces every page renders with, so an export records which design baked it. */
export const designVersion = sha256Hex(JSON.stringify([pageDesign.stylesheet, everyCodeStyle, everySolidStyle, everySeriesStyle, chartStyle, barStyle, highlighted, componentStyles, everyDirectionStyle, everyThemeStyle, themeRules, scaledHeadingRules, bandRule('.band'), pairings, everyDirectionShape, themeLooks, enhancementScript, pageDesign.faces.map(({ family, style, weight, sha256 }) => [family, style, weight, sha256])])).slice(0, 12);
