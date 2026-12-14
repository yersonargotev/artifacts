// The platform's enhancement of a page, built into ./enhancement.ts by pnpm page:enhancement. It runs only on the Chrome path, after the server drew the page in full, and it only adds behavior to that markup: a page without it reads the same.

const css = [
  '.table-filter{display:block;width:min(100%,320px);box-sizing:border-box;margin-bottom:8px;padding:8px 12px;font:14px/1.4 var(--f-body);color:var(--fg);background:var(--page);border:1px solid var(--line-strong);border-radius:min(var(--radius),8px)}',
  '.table-filter::placeholder{color:var(--muted);opacity:1}',
  '.table-filter+.table{margin-top:0}',
  'th[data-sortable]{padding:0}',
  '.sort{all:unset;box-sizing:border-box;display:flex;align-items:center;gap:6px;width:100%;padding:10px 14px;cursor:pointer}',
  '.sort:focus-visible{outline:2px solid var(--accent);outline-offset:-2px}',
  '.sort-mark{flex:none;width:8px;height:12px;background:currentColor;opacity:.4;clip-path:polygon(50% 0,100% 40%,0 40%,0 60%,100% 60%,50% 100%)}',
  '[aria-sort=ascending] .sort-mark{opacity:1;clip-path:polygon(50% 0,100% 50%,0 50%)}',
  '[aria-sort=descending] .sort-mark{opacity:1;clip-path:polygon(0 50%,100% 50%,50% 100%)}',
  '[aria-sort] .sort{color:var(--fg)}',
  '.code{position:relative}',
  '.code-copy{position:absolute;top:5px;right:6px;padding:4px 8px;font:500 12px/1.3 var(--f-body);color:var(--muted);background:var(--page);border:1px solid var(--line);border-radius:min(var(--radius),6px);cursor:pointer}',
  '.code-copy:hover{color:var(--fg)}',
  '@media (hover:hover) and (pointer:fine){.code:not(:hover,:focus-within) .code-copy{opacity:0}}',
  '.chart-tip{position:absolute;z-index:1;pointer-events:none;transform:translate(-50%,calc(-100% - 12px));padding:6px 8px;font:500 12px/1.35 var(--f-body);white-space:nowrap;color:var(--page);background:var(--fg);border-radius:min(var(--radius),6px)}',
  '.tabs[data-enhanced]>.tab{border-top:0}',
  '.tabs[data-enhanced]>.tab[hidden],.tabs[data-enhanced] .tab-label{display:none}',
  '.tab-list{display:flex;gap:4px;overflow-x:auto;padding:0 calc(var(--box-pad) - 12px);border-bottom:1px solid var(--line);scrollbar-width:none}',
  '.tab-list>button{all:unset;flex:none;padding:12px 12px 10px;font:600 13px/1.35 var(--f-body);color:var(--muted);border-bottom:2px solid transparent;cursor:pointer}',
  '.tab-list>button:hover{color:var(--fg)}',
  '.tab-list>button[aria-selected=true]{color:var(--accent-ink);border-bottom-color:var(--accent)}',
  '.tab-list>button:focus-visible{outline:2px solid var(--accent);outline-offset:-2px}',
  '.toc li{position:relative}',
  '.toc a[aria-current]{color:var(--fg);font-weight:600}',
  '.toc a[aria-current]::before{content:"";position:absolute;top:0;bottom:0;left:-16px;border-left:2px solid var(--accent)}',
  '@media print{.tabs[data-enhanced]>.tab[hidden],.tabs[data-enhanced] .tab-label{display:block}.tab-list,.code-copy,.table-filter{display:none}}',
].join('');

const style = document.createElement('style');
style.textContent = css;
document.head.append(style);

const status = document.createElement('p');
status.className = 'sr-only';
status.setAttribute('role', 'status');
document.body.append(status);
const announce = (message: string) => { status.textContent = message; };

// A filter only helps a table too long to read at a glance.
const filterRows = 6;
// An author id such as addEventListener shadows that method on window, so listeners attach through EventTarget itself.
const listen = (type: string, listener: () => void, options?: AddEventListenerOptions) => EventTarget.prototype.addEventListener.call(window, type, listener, options);

let counter = 0;
function freshId(prefix: string) {
  let id: string;
  do id = prefix + '-' + ++counter; while (document.getElementById(id));
  return id;
}

const folded = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const collator = new Intl.Collator('es', { numeric: true, sensitivity: 'base' });

/**
 * The first figure in a cell, in Spanish (1.234,5) or English (1,234.5) notation. A lone mark before exactly three digits groups them, as in 120.000, and a space groups only three digits.
 * A run that is not a figure, such as the version 1.2.10, reads as no number, so the cell sorts as text.
 */
function figure(text: string): number {
  const match = /[-−]?\d+(?:[.,]\d+|\s\d{3}(?!\d))*/.exec(text);
  if (!match) return Number.NaN;
  const token = match[0].replace(/\s/g, '').replace('−', '-');
  const marks = new Set(token.match(/[.,]/g));
  const last = token.search(/[.,]\d*$/);
  const single = token.indexOf(token[last]!) === last;
  const decimal = last !== -1 && (marks.size === 2 || (single && token.length - last - 1 !== 3)) ? last : -1;
  const groups = (decimal === -1 ? token : token.slice(0, decimal)).split(/[.,]/);
  if (groups.slice(1).some((group) => group.length !== 3)) return Number.NaN;
  return Number(groups.join('') + (decimal === -1 ? '' : '.' + token.slice(decimal + 1)));
}

function compareCells(left: string, right: string) {
  const [a, b] = [figure(left), figure(right)];
  return (Number.isFinite(a) && Number.isFinite(b) ? a - b : 0) || collator.compare(left, right);
}

function enhanceTable(table: HTMLTableElement) {
  const head = table.tHead?.rows;
  const body = table.tBodies[0];
  if (!head || head.length !== 1 || table.tBodies.length !== 1 || !body || body.rows.length < 2) return;
  const headers = [...head[0]!.cells];
  const rows = [...body.rows];
  const plain = (cell: HTMLTableCellElement) => cell.colSpan === 1 && cell.rowSpan === 1;
  if (!headers.every((cell) => cell.tagName === 'TH' && plain(cell)) || !rows.every((row) => row.cells.length === headers.length && [...row.cells].every(plain))) return;
  const original = new Map(rows.map((row, index) => [row, index]));

  for (const header of headers) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'sort';
    button.append(...header.childNodes);
    const mark = document.createElement('span');
    mark.className = 'sort-mark';
    mark.setAttribute('aria-hidden', 'true');
    button.append(mark);
    header.append(button);
    header.dataset.sortable = '';
    button.addEventListener('click', () => {
      const direction = header.getAttribute('aria-sort') === 'ascending' ? 'descending' : 'ascending';
      for (const other of headers) other.removeAttribute('aria-sort');
      header.setAttribute('aria-sort', direction);
      const column = header.cellIndex;
      const sign = direction === 'ascending' ? 1 : -1;
      const text = (row: HTMLTableRowElement) => row.cells[column]!.textContent!.trim();
      body.append(...[...body.rows].sort((a, b) => sign * compareCells(text(a), text(b)) || original.get(a)! - original.get(b)!));
      announce('Ordenada por ' + button.textContent!.trim() + ', ' + (direction === 'ascending' ? 'ascendente' : 'descendente'));
    });
  }

  if (rows.length < filterRows) return;
  const wrapper = table.closest('.table') ?? table;
  table.id ||= freshId('tabla');
  const caption = table.caption?.textContent?.trim();
  const filter = document.createElement('input');
  filter.type = 'search';
  filter.className = 'table-filter';
  filter.placeholder = 'Filtrar filas';
  filter.setAttribute('aria-label', caption ? 'Filtrar ' + caption : 'Filtrar filas');
  filter.setAttribute('aria-controls', table.id);
  wrapper.before(filter);
  filter.addEventListener('input', () => {
    const query = folded(filter.value.trim());
    let shown = 0;
    for (const row of rows) {
      row.hidden = !folded(row.textContent!).includes(query);
      if (!row.hidden) shown++;
    }
    announce(shown + ' de ' + rows.length + ' filas');
  });
}

// A sandboxed frame without the clipboard-write permission still copies through a copy event that a click starts.
function copy(text: string) {
  let copied = false;
  const write = (event: ClipboardEvent) => {
    event.clipboardData?.setData('text/plain', text);
    event.preventDefault();
    copied = true;
  };
  document.addEventListener('copy', write);
  try { document.execCommand('copy'); } finally { document.removeEventListener('copy', write); }
  return copied;
}

function enhanceCode(block: HTMLElement) {
  const code = block.querySelector('pre');
  if (!code) return;
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'code-copy';
  button.textContent = 'Copiar';
  let reset: ReturnType<typeof setTimeout> | undefined;
  button.addEventListener('click', () => {
    const copied = copy(code.textContent!);
    button.textContent = copied ? 'Copiado' : 'No se pudo copiar';
    announce(copied ? 'Código copiado' : 'No se pudo copiar el código');
    clearTimeout(reset);
    reset = setTimeout(() => { button.textContent = 'Copiar'; }, 2000);
  });
  block.append(button);
}

function enhanceChart(chart: HTMLElement) {
  const marks = chart.querySelector<SVGSVGElement>('svg.chart-marks');
  const rows = [...chart.querySelectorAll('table tbody tr')].map((row) => [...row.children].map((cell) => cell.textContent!.trim()));
  if (!marks || !rows.length) return;
  const tip = document.createElement('div');
  tip.className = 'chart-tip';
  tip.setAttribute('aria-hidden', 'true');
  tip.hidden = true;
  chart.append(tip);
  const values = rows.map((row) => Math.max(0, figure(row[1] ?? '') || 0));
  const total = values.reduce((sum, value) => sum + value, 0);

  // A bar chart stacks its rows from the top, a donut runs clockwise from twelve o'clock, and any other chart spreads its points over equal columns.
  function pointAt(x: number, y: number, box: DOMRect): number | undefined {
    if (chart.classList.contains('bar')) return Math.floor((y / box.height) * rows.length);
    if (!chart.classList.contains('donut')) return Math.floor((x / box.width) * rows.length);
    const [dx, dy] = [x - box.width / 2, y - box.height / 2];
    const distance = Math.hypot(dx, dy) / box.width;
    if (!total || distance < 0.28 || distance > 0.5) return undefined;
    const turn = ((Math.atan2(dx, -dy) / (2 * Math.PI)) + 1) % 1;
    let reached = 0;
    const index = values.findIndex((value) => (reached += value / total) > turn);
    return index === -1 ? values.length - 1 : index;
  }

  marks.addEventListener('pointermove', (event) => {
    const box = marks.getBoundingClientRect();
    const index = pointAt(event.clientX - box.left, event.clientY - box.top, box);
    const row = index === undefined ? undefined : rows[Math.min(rows.length - 1, Math.max(0, index))];
    if (!row) { tip.hidden = true; return; }
    tip.textContent = row[0] + ': ' + row.slice(1).join(' · ');
    const frame = chart.getBoundingClientRect();
    tip.style.left = event.clientX - frame.left + 'px';
    tip.style.top = event.clientY - frame.top + 'px';
    tip.hidden = false;
  });
  marks.addEventListener('pointerleave', () => { tip.hidden = true; });
}

function enhanceTabs(tabs: HTMLElement) {
  const panels = [...tabs.children].filter((child): child is HTMLElement => child.classList.contains('tab'));
  if (panels.length < 2) return;
  const list = document.createElement('div');
  list.className = 'tab-list';
  list.setAttribute('role', 'tablist');
  const buttons = panels.map((panel) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.id = freshId('pestana');
    button.setAttribute('role', 'tab');
    button.textContent = panel.querySelector(':scope > .tab-label')?.textContent ?? '';
    panel.id ||= freshId('panel');
    panel.setAttribute('role', 'tabpanel');
    panel.setAttribute('aria-labelledby', button.id);
    panel.tabIndex = 0;
    button.setAttribute('aria-controls', panel.id);
    list.append(button);
    return button;
  });
  const select = (chosen: number, focus: boolean) => buttons.forEach((button, index) => {
    const selected = index === chosen;
    button.setAttribute('aria-selected', String(selected));
    button.tabIndex = selected ? 0 : -1;
    panels[index]!.hidden = !selected;
    if (selected && focus) button.focus();
  });
  buttons.forEach((button, index) => {
    button.addEventListener('click', () => select(index, false));
    button.addEventListener('keydown', (event) => {
      const last = buttons.length - 1;
      const target = { ArrowRight: index === last ? 0 : index + 1, ArrowLeft: index === 0 ? last : index - 1, Home: 0, End: last }[event.key];
      if (target === undefined) return;
      event.preventDefault();
      select(target, true);
    });
  });
  tabs.prepend(list);
  tabs.dataset.enhanced = '';
  select(0, false);
}

function enhanceToc(toc: HTMLElement) {
  const entries = [...toc.querySelectorAll<HTMLAnchorElement>('a[href^="#"]')].flatMap((link) => {
    const heading = document.getElementById(decodeURIComponent(link.hash.slice(1)));
    return heading ? [{ link, heading }] : [];
  });
  if (!entries.length) return;
  let pending = false;
  // A short last section never reaches the top third of the view, so the end of the page makes it current.
  const update = () => {
    pending = false;
    const atEnd = innerHeight + scrollY >= document.documentElement.scrollHeight - 2;
    const passed = entries.filter(({ heading }) => heading.getBoundingClientRect().top <= innerHeight / 3);
    const current = atEnd ? entries.at(-1) : passed.at(-1);
    for (const entry of entries) {
      if (entry === current) entry.link.setAttribute('aria-current', 'location');
      else entry.link.removeAttribute('aria-current');
    }
  };
  const schedule = () => {
    if (pending) return;
    pending = true;
    requestAnimationFrame(update);
  };
  listen('scroll', schedule, { passive: true });
  listen('resize', schedule);
  update();
}

document.querySelectorAll<HTMLTableElement>('table:not(.sr-only)').forEach(enhanceTable);
document.querySelectorAll<HTMLElement>('figure.code').forEach(enhanceCode);
document.querySelectorAll<HTMLElement>('.chart').forEach(enhanceChart);
document.querySelectorAll<HTMLElement>('.tabs').forEach(enhanceTabs);
document.querySelectorAll<HTMLElement>('nav.toc').forEach(enhanceToc);
