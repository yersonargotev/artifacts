import type { pageCalloutTones } from '@yargote/artifacts-contracts/page';
import { percent } from './chart.ts';
import { escapeText, tag } from './html.ts';

// A callout's info and tip borrow the accent and ok colors.
export const toneStyle = [
  '.neutral{--tone:var(--line-strong);--tone-ink:var(--fg);--tone-soft:var(--neutral-soft)}',
  '.accent,.callout.info{--tone:var(--accent);--tone-ink:var(--accent-ink);--tone-soft:var(--accent-soft)}',
  '.ok,.callout.tip{--tone:var(--ok);--tone-ink:var(--ok-ink);--tone-soft:var(--ok-soft)}',
  '.warn{--tone:var(--warn);--tone-ink:var(--warn-ink);--tone-soft:var(--warn-soft)}',
  '.bad{--tone:var(--bad);--tone-ink:var(--bad-ink);--tone-soft:var(--bad-soft)}',
].join('\n');

// A pill on a subtle surface would share or darken that surface's tint, so it takes the page color, on which its text reaches 4.5:1, and a ring in its text color, which reaches 3:1 against every subtle surface.
// A solid surface in light is the tone's ink, which reaches 4.5:1 against the page color, so its text takes the page color. Dark sets the tone's solid fill and the text on it, so a solid surface stays a dark fill there.
// A box inside it keeps its own surface, so it takes back the colors from outside.
// Only a page with a variant reads a tone's solid fill, so the variant style sets it and a page that only takes a tone serves as before.
export const variantStyle = [
  '.neutral{--tone-solid:var(--neutral-solid)}',
  '.accent,.callout.info{--tone-solid:var(--accent-solid)}',
  '.ok,.callout.tip{--tone-solid:var(--ok-solid)}',
  '.warn{--tone-solid:var(--warn-solid)}',
  '.bad{--tone-solid:var(--bad-solid)}',
  ':is(.panel,.card,.callout).subtle{background:var(--tone-soft);border:1px solid transparent;box-shadow:none}',
  ':is(.panel,.card,.callout).subtle .pill{background:var(--page);box-shadow:inset 0 0 0 1px currentColor}',
  ':is(.panel,.card,.callout).outline{background:transparent;border:1px solid var(--tone);box-shadow:none}',
  ':is(.panel,.card,.callout).solid{background:var(--tone-solid,var(--tone-ink));border:1px solid transparent;box-shadow:none;color:var(--on-solid,var(--page));--outer-fg:var(--fg);--outer-muted:var(--muted);--outer-line:var(--line)}',
  ':is(.panel,.card,.callout).solid>*{--fg:var(--on-solid,var(--page));--muted:var(--on-solid,var(--page));--line:var(--on-solid,var(--page))}',
  '.solid :is(details,.table,.stats,.rows,.panel,.card,.callout,.tabs,.compare,.tree,.code,mark){--fg:var(--outer-fg);--muted:var(--outer-muted);--line:var(--outer-line)}',
  '.solid :is(details,.table,.stats,.rows,.panel,.card,.callout,.tabs,.compare,.tree,mark):not(.solid){color:var(--fg)}',
  '.solid :is(details,.table,.stats,.rows,.panel,.card,.tabs,.compare):not(.solid,.subtle,.outline,.rows>details){background-color:var(--box-solid)}',
  '.solid :is(.subtle,.callout:not(.outline,.solid)){background:linear-gradient(var(--tone-soft) 0 0) var(--page)}',
  '.solid .outline{background:var(--page)}',
  '.solid mark{background:linear-gradient(var(--warn-soft) 0 0) var(--page)}',
  ':is(.panel,.card,.callout).solid a{color:inherit}',
  '.callout.solid :is(.callout-icon,.callout-title){color:inherit}',
].join('\n');

// A cell spans only where its container holds that many columns of at least 240 px, so a span never adds a column a narrow screen lacks.
export const spanStyle = [
  '.grid{container-type:inline-size}',
  '@container (min-width:496px){.grid>:is(.span-2,.span-3){grid-column:span 2}}',
  '@container (min-width:752px){.grid>.span-3{grid-column:span 3}}',
  '.columns>.span-2{grid-column:span 2}',
  '.columns>.span-3{grid-column:span 3}',
  '@media (max-width:720px){.columns>:is(.span-2,.span-3){grid-column:auto}}',
].join('\n');

export const cardStyle = [
  '.card{position:relative;background:var(--box-bg);border:var(--box-border);border-radius:var(--radius);box-shadow:var(--box-shadow);padding:var(--box-pad);overflow:hidden}',
  '.card-image{width:calc(100% + 2 * var(--box-pad));max-width:none;margin:calc(0px - var(--box-pad)) calc(0px - var(--box-pad)) 0;aspect-ratio:16/9;object-fit:cover;border-radius:0}',
  '.card-head{display:flex;align-items:flex-start;justify-content:space-between;gap:12px}',
  '.card-head>*{margin:0;min-width:0}',
  '.card-head>div>*+*{margin-top:4px}',
  '.card-head>.pill{flex:none;margin-top:2px}',
  '.card-eyebrow{font:600 12px/1.35 var(--f-body);color:var(--muted)}',
  '.card-meta{font-size:13px;color:var(--muted)}',
  '.card h3 a{color:inherit;text-decoration:none}',
  '.card h3 a::after{content:"";position:absolute;inset:0}',
  '.card h3 a:focus-visible{outline:0}',
  '.card-body :is(a,summary){position:relative}',
  '.card:has(h3 a:focus-visible){outline:2px solid var(--accent);outline-offset:2px}',
  '.card.sm{--box-pad:12px}',
  '.card.sm h3{font-size:15px}',
  '.card.lg{--box-pad:28px}',
  '.card.lg h3{font-size:20px}',
  '@media (hover:hover) and (pointer:fine){.card h3 a:hover{text-decoration:underline}}',
].join('\n');

// The number's disc follows the shape's radius, so a square shape draws square numbers.
export const stepsStyle = [
  '.steps{list-style:none;padding:0;counter-reset:step}',
  '.step{position:relative;counter-increment:step;padding-left:44px;min-height:28px}',
  '.step+.step{margin-top:20px}',
  '.step::before{content:counter(step);position:absolute;left:0;top:0;display:grid;place-items:center;width:28px;height:28px;border-radius:min(calc(var(--radius) * 4),50%);background:var(--tone-ink);color:var(--page);font:600 13px/1 var(--f-body);font-variant-numeric:tabular-nums}',
  '.step:not(:last-child)::after{content:"";position:absolute;left:13.5px;top:34px;bottom:-14px;border-left:1px solid var(--line)}',
  '.step-title{font-weight:600;padding-top:3px}',
  '.step>*+*{margin-top:4px}',
].join('\n');

export const timelineStyle = [
  '.timeline{list-style:none;padding:0}',
  '.event{position:relative;padding-left:28px}',
  '.event+.event{margin-top:20px}',
  '.event::before{content:"";position:absolute;left:0;top:4px;width:12px;height:12px;border-radius:min(calc(var(--radius) * 2),50%);background:var(--tone)}',
  '.event:not(:last-child)::after{content:"";position:absolute;left:5.5px;top:22px;bottom:-16px;border-left:1px solid var(--line)}',
  '.event-date{font:600 12px/1.6 var(--f-body);color:var(--muted);font-variant-numeric:tabular-nums}',
  '.event-title{font-weight:600}',
  '.event>*+*{margin-top:4px}',
].join('\n');

export const calloutStyle = [
  '.callout{display:flex;align-items:flex-start;gap:12px;background:var(--tone-soft);border:1px solid transparent;border-radius:var(--radius);padding:calc(var(--box-pad) - 4px) var(--box-pad)}',
  '.callout>*{margin:0}',
  '.callout>div{flex:1;min-width:0}',
  '.callout-icon{flex:none;width:20px;height:20px;margin-top:1px;color:var(--tone-ink)}',
  '.callout-title{font-weight:600;color:var(--tone-ink)}',
  '.callout-title+*{margin-top:4px}',
  '.callout:not(.outline,.solid) .pill{background:var(--page);box-shadow:inset 0 0 0 1px currentColor}',
].join('\n');

export const tabsStyle = [
  '.tabs{background:var(--box-bg);border:var(--box-border);border-radius:var(--radius);box-shadow:var(--box-shadow);overflow:hidden}',
  '.tabs>.tab{margin:0;padding:var(--box-pad)}',
  '.tabs>.tab+.tab{border-top:1px solid var(--line)}',
  '.tab>.tab-label{width:fit-content;margin-bottom:12px;font:600 13px/1.35 var(--f-body);letter-spacing:0;color:var(--accent-ink);padding-bottom:4px;border-bottom:2px solid var(--accent)}',
  '.tab>.tab-label+*{margin-top:0}',
].join('\n');

export const meterStyle = [
  '.meter>*+*{margin-top:6px}',
  '.meter-label{display:flex;justify-content:space-between;align-items:baseline;gap:12px;max-width:none}',
  '.meter-label>b{font-weight:600;font-variant-numeric:tabular-nums;white-space:nowrap}',
  '.meter-bar{display:block;width:100%;height:8px;border-radius:min(var(--radius),4px);overflow:hidden}',
  '.meter.sm .meter-bar{height:4px;border-radius:min(var(--radius),2px)}',
  '.meter.lg .meter-bar{height:12px;border-radius:min(var(--radius),6px)}',
  '.meter-track{fill:var(--neutral-soft)}',
  '.meter-fill{fill:var(--tone)}',
].join('\n');

// The covers, in the box's opaque color, scroll with the content and the shadows stay at the edges, so a shadow shows only on a side where content is hidden.
export const scrollCue = (cover: string, ground: string) => `linear-gradient(to right,${cover} 30%,transparent) left/40px 100% no-repeat local,linear-gradient(to left,${cover} 30%,transparent) right/40px 100% no-repeat local,radial-gradient(farthest-side at 0 50%,color-mix(in srgb,var(--fg) 32%,transparent),transparent) left/14px 100% no-repeat scroll,radial-gradient(farthest-side at 100% 50%,color-mix(in srgb,var(--fg) 32%,transparent),transparent) right/14px 100% no-repeat scroll,${ground}`;

export const treeStyle = [
  `.tree{font:13px/1.65 var(--f-mono);background:${scrollCue('var(--sunken)', 'var(--sunken)')};border-radius:min(var(--radius),8px);padding:12px 16px;overflow-x:auto;scrollbar-width:thin;scrollbar-color:var(--line-strong) transparent}`,
  '.tree ul{list-style:none;margin:0;padding:0;max-width:none}',
  '.tree ul ul{margin-left:.5ch;padding-left:2ch;border-left:1px solid var(--line)}',
  '.tree li,.tree li>*{margin-top:0;white-space:nowrap}',
  '.tree-folder{font-weight:600}',
  '.tree-note{color:var(--muted);margin-left:2ch;font-family:var(--f-body)}',
].join('\n');

export const compareStyle = [
  '.compare{display:grid;grid-auto-flow:column;grid-auto-columns:minmax(0,1fr);background:var(--box-bg);border:var(--box-border);border-radius:var(--radius);box-shadow:var(--box-shadow);overflow:hidden}',
  '.compare>.side{margin:0;padding:var(--box-pad);border-top:3px solid var(--tone)}',
  '.compare>.side+.side{border-left:1px solid var(--line)}',
  '.side-label{font:600 12px/1.35 var(--f-body);color:var(--tone-ink)}',
  '.side-label+*{margin-top:8px}',
  '@media (max-width:720px){.compare{grid-auto-flow:row}.compare>.side+.side{border-left:0}}',
].join('\n');

export const tocStyle = [
  '.toc{border-left:2px solid var(--line);padding:2px 0 2px 14px}',
  '.toc-title{font:600 12px/1.35 var(--f-body);color:var(--muted)}',
  '.toc ol{list-style:none;padding:0;margin-top:6px}',
  '.toc li+li{margin-top:2px}',
  '.toc a{text-decoration:none}',
  '@media (hover:hover) and (pointer:fine){.toc a:hover{text-decoration:underline}}',
  '@media (min-width:721px){.sidebar>aside:has(.toc){align-self:stretch}.sidebar>aside .toc{position:sticky;top:24px;max-height:calc(100vh - 48px);overflow-y:auto;border-left:0;padding-left:16px;box-shadow:inset 2px 0 var(--line)}}',
  'h2[id]{scroll-margin-top:16px}',
].join('\n');

type CalloutTone = (typeof pageCalloutTones)[number];

const iconPaths: Readonly<Record<CalloutTone, string>> = {
  info: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 11v5M12 8h.01',
  ok: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM8.5 12.5l2.5 2.5 5-5',
  warn: 'M12 3.5 2.5 20h19zM12 10v4M12 17h.01',
  bad: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM9 9l6 6M15 9l-6 6',
  tip: 'M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z',
};

export const calloutIcon = (tone: CalloutTone) => `<svg class="callout-icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="${iconPaths[tone]}"></path></svg>`;

// The bar is aria-hidden because the text already says the share.
export function renderMeter(value: number, max: number, label: string): string {
  const share = Math.min(1, Math.max(0, value / max));
  const width = String(Math.round(share * 10000) / 100);
  return `<p class="meter-label"><span>${label}</span><b>${escapeText(percent.format(share))}</b></p><svg class="meter-bar" viewBox="0 0 100 1" preserveAspectRatio="none" aria-hidden="true"><rect class="meter-track" width="100" height="1"></rect><rect class="meter-fill" width="${width}" height="1"></rect></svg>`;
}

type Branch = { readonly line: string; readonly children: Branch[] };

/** A tree written as indented lines, one entry per line, as nested lists: each line hangs from the closest line above it with less indentation. */
export function renderTree(text: string, attributes: Iterable<readonly [string, string]>): string {
  const root: Branch = { line: '', children: [] };
  const open: { indent: number; branch: Branch }[] = [{ indent: -1, branch: root }];
  for (const raw of text.replace(/\r\n?/g, '\n').replace(/\t/g, '  ').split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    const indent = raw.length - raw.trimStart().length;
    while (open.at(-1)!.indent >= indent) open.pop();
    const branch: Branch = { line, children: [] };
    open.at(-1)!.branch.children.push(branch);
    open.push({ indent, branch });
  }
  const entry = ({ line, children }: Branch): string => {
    const [name, ...note] = line.split(/\s+#\s*/);
    const label = name!.endsWith('/') || children.length ? `<span class="tree-folder">${escapeText(name!)}</span>` : escapeText(name!);
    const remark = note.join(' # ') ? `<span class="tree-note">${escapeText(note.join(' # '))}</span>` : '';
    return `<li>${label}${remark}${children.length ? list(children) : ''}</li>`;
  };
  const list = (branches: Branch[]) => `<ul>${branches.map(entry).join('')}</ul>`;
  return tag('div', [['class', 'tree'], ...attributes], root.children.length ? list(root.children) : '');
}

// An id must start with a letter and hold at most 64 characters, so the slug leaves room for the prefix and a counter that keeps it unique.
export function slug(text: string): string {
  const base = text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48).replace(/-+$/, '');
  return /^[a-z]/.test(base) ? base : `seccion${base ? `-${base}` : ''}`;
}

export type Heading = { readonly id: string; readonly text: string };

export const renderToc = (headings: readonly Heading[], attributes: Iterable<readonly [string, string]>) => headings.length
  ? tag('nav', [['class', 'toc'], ['aria-label', 'Contenido'], ...attributes], `<p class="toc-title" aria-hidden="true">Contenido</p><ol>${headings.map(({ id, text }) => `<li><a href="#${id}">${escapeText(text)}</a></li>`).join('')}</ol>`)
  : '';
