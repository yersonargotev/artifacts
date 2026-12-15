// The platform's enhancement of a page, built into ./enhancement.ts by pnpm page:enhancement. It runs only on the Chrome path, after the server drew the page in full, and it only adds behavior to that markup: a page without it reads the same.

import { figures, sortOrder } from './sort.ts';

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
  '.chart-tip{position:absolute;z-index:1;pointer-events:none;transform:translate(-50%,calc(-100% - 12px));padding:6px 8px;font:500 12px/1.35 var(--f-body);width:max-content;max-width:min(320px,80vw);color:var(--page);background:var(--fg);border-radius:min(var(--radius),6px)}',
  '.chart-points{position:absolute;inset:0;pointer-events:none}',
  '.chart-points>.chart-point{position:absolute;margin:0;border-radius:50%}',
  '.chart.bar .chart-point{border-radius:min(var(--radius),4px)}',
  '.chart-point:focus-visible{outline:2px solid var(--accent);outline-offset:2px}',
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

function enhanceTable(table: HTMLTableElement) {
  const head = table.tHead?.rows;
  const body = table.tBodies[0];
  if (!head || head.length !== 1 || table.tBodies.length !== 1 || !body || body.rows.length < 2) return;
  const headers = [...head[0]!.cells];
  const rows = [...body.rows];
  const plain = (cell: HTMLTableCellElement) => cell.colSpan === 1 && cell.rowSpan === 1;
  if (!headers.every((cell) => cell.tagName === 'TH' && plain(cell)) || !rows.every((row) => row.cells.length === headers.length && [...row.cells].every(plain))) return;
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
      const cells = rows.map((row) => row.cells[header.cellIndex]!.textContent!.trim());
      body.append(...sortOrder(cells, direction === 'ascending' ? 1 : -1, document.documentElement.lang).map((index) => rows[index]!));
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
  // A diff block copies the code it results in: its context and added lines, without the removed lines.
  const source = () => block.classList.contains('diff') ? [...code.querySelectorAll('.th-line:not(.th-line--deleted)')].map((line) => line.textContent).join('\n') : code.textContent!;
  let reset: ReturnType<typeof setTimeout> | undefined;
  button.addEventListener('click', () => {
    const copied = copy(source());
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
  // A chart of several series, or a scatter, heads its table's columns, and the tip names each value by its column.
  const head = [...chart.querySelectorAll('table thead tr > *')].map((cell) => cell.textContent!.trim());
  if (!marks || !rows.length) return;
  const tip = document.createElement('div');
  tip.className = 'chart-tip';
  tip.setAttribute('aria-hidden', 'true');
  tip.hidden = true;
  chart.append(tip);
  const values = figures(rows.map((row) => row[1] ?? ''), document.documentElement.lang).map((value) => Math.max(0, value || 0));
  const total = values.reduce((sum, value) => sum + value, 0);
  // A scatter draws each series' points as one path of dots, in the order of the table's rows.
  const view = marks.viewBox.baseVal;
  const dots = chart.classList.contains('scatter')
    ? [...marks.querySelectorAll('path.chart-dots')].flatMap((path) => [...path.getAttribute('d')!.matchAll(/M([-\d.]+) ([-\d.]+)/g)].map(([, x, y]) => [Number(x) / view.width, Number(y) / view.height] as const))
    : undefined;
  const kind = dots ? 'scatter' : chart.classList.contains('bar') ? 'bar' : chart.classList.contains('donut') ? 'donut' : 'line';
  const describe = (row: string[]) => row[0] + ': ' + row.slice(1).map((cell, index) => head[index + 1] ? head[index + 1] + ' ' + cell : cell).join(' · ');
  // The tooltip centers over its point but stays inside the chart, so a point near an edge never widens the page.
  const show = (index: number, x: number, y: number) => {
    tip.textContent = describe(rows[index]!);
    tip.hidden = false;
    const half = tip.offsetWidth / 2;
    tip.style.left = Math.max(half, Math.min(x, chart.clientWidth - half)) + 'px';
    tip.style.top = y + 'px';
  };
  const showPoint = (index: number) => {
    const point = points[index]!;
    show(index, point.offsetLeft + point.offsetWidth / 2, point.offsetTop + point.offsetHeight / 2);
  };

  // A scatter shows the point nearest the pointer, a bar chart stacks its rows from the top, a donut runs clockwise from twelve o'clock, and any other chart spreads its points over equal columns.
  function pointAt(x: number, y: number, box: DOMRect): number | undefined {
    if (dots) {
      let [nearest, distance] = [-1, 24];
      dots.forEach(([px, py], index) => {
        const away = Math.hypot(px * box.width - x, py * box.height - y);
        if (away <= distance) [nearest, distance] = [index, away];
      });
      return nearest === -1 ? undefined : nearest;
    }
    if (kind === 'bar') return Math.floor((y / box.height) * rows.length);
    if (kind === 'line') return Math.floor((x / box.width) * rows.length);
    const [dx, dy] = [x - box.width / 2, y - box.height / 2];
    const distance = Math.hypot(dx, dy) / box.width;
    if (!total || distance < 0.28 || distance > 0.5) return undefined;
    const turn = ((Math.atan2(dx, -dy) / (2 * Math.PI)) + 1) % 1;
    let reached = 0;
    const index = values.findIndex((value) => (reached += value / total) > turn);
    return index === -1 ? values.length - 1 : index;
  }

  /** Where a point sits in the marks, in pixels from their top left corner: a bar's whole row, or a small square around a line point or the middle of a donut slice. */
  function pointBox(index: number, box: DOMRect) {
    if (kind === 'bar') {
      const track = marks!.querySelectorAll('.chart-track')[index]!.getBoundingClientRect();
      return { x: track.left - box.left, y: track.top - box.top, width: track.width, height: track.height };
    }
    let [x, y] = [0, 0];
    const line = marks!.querySelector<SVGPolylineElement>('.chart-line');
    if (dots) {
      [x, y] = [dots[index]![0] * box.width, dots[index]![1] * box.height];
    } else if (kind === 'line' && line) {
      const point = line.points.getItem(index);
      [x, y] = [(point.x / view.width) * box.width, (point.y / view.height) * box.height];
    } else if (kind === 'line') {
      // A chart of several series or an area marks a column by the highest point any series draws in it.
      const column = index * 100 + 50;
      const tops = [...marks!.querySelectorAll('path.chart-trace')].flatMap((path) => [...path.getAttribute('d')!.matchAll(/[ML]([-\d.]+) ([-\d.]+)/g)].filter(([, px]) => Math.abs(Number(px) - column) < 0.01).map(([, , py]) => Number(py)));
      [x, y] = [(column / view.width) * box.width, ((tops.length ? Math.min(...tops) : view.height / 2) / view.height) * box.height];
    } else {
      const turn = 2 * Math.PI * (values.slice(0, index).reduce((sum, value) => sum + value, 0) + values[index]! / 2) / (total || 1);
      const radius = (box.width * 46) / 120;
      [x, y] = [box.width / 2 + radius * Math.sin(turn), box.height / 2 - radius * Math.cos(turn)];
    }
    return { x: x - 8, y: y - 8, width: 16, height: 16 };
  }

  marks.addEventListener('pointermove', (event) => {
    const box = marks.getBoundingClientRect();
    const index = pointAt(event.clientX - box.left, event.clientY - box.top, box);
    if (index === undefined) { tip.hidden = true; return; }
    const frame = chart.getBoundingClientRect();
    show(Math.min(rows.length - 1, Math.max(0, index)), event.clientX - frame.left, event.clientY - frame.top);
  });
  marks.addEventListener('pointerleave', () => { tip.hidden = true; });

  const layer = document.createElement('div');
  layer.className = 'chart-points';
  layer.setAttribute('role', 'group');
  layer.setAttribute('aria-label', marks.getAttribute('aria-label') ?? '');
  const points = rows.map((row, index) => {
    const point = document.createElement('span');
    point.className = 'chart-point';
    point.tabIndex = index ? -1 : 0;
    point.setAttribute('role', 'img');
    point.setAttribute('aria-label', describe(row));
    point.addEventListener('focus', () => {
      for (const other of points) other.tabIndex = other === point ? 0 : -1;
      showPoint(index);
    });
    point.addEventListener('blur', () => { tip.hidden = true; });
    point.addEventListener('keydown', (event) => {
      const last = points.length - 1;
      const target = { ArrowRight: index + 1, ArrowDown: index + 1, ArrowLeft: index - 1, ArrowUp: index - 1, Home: 0, End: last }[event.key];
      if (target === undefined) return;
      event.preventDefault();
      points[Math.min(last, Math.max(0, target))]!.focus();
    });
    return point;
  });
  layer.append(...points);
  chart.append(layer);
  // A point sits on its mark before it is focused, so focus scrolls the page to the mark. After a resize the focused point's tooltip follows it, and a hover tooltip waits for the next pointer move.
  const place = () => {
    const frame = chart.getBoundingClientRect();
    const box = marks.getBoundingClientRect();
    points.forEach((point, index) => {
      const { x, y, width, height } = pointBox(index, box);
      Object.assign(point.style, { left: box.left - frame.left + x + 'px', top: box.top - frame.top + y + 'px', width: width + 'px', height: height + 'px' });
    });
    const focused = points.indexOf(document.activeElement as HTMLSpanElement);
    if (focused === -1) tip.hidden = true;
    else showPoint(focused);
  };
  place();
  const resized = new ResizeObserver(place);
  resized.observe(chart);
  resized.observe(marks);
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

// A table only screen readers read, or a chart's table of values, gets no sort buttons or filter box, which a keyboard would reach unseen.
document.querySelectorAll<HTMLTableElement>('table').forEach((table) => { if (!table.closest('.sr-only, .chart')) enhanceTable(table); });
document.querySelectorAll<HTMLElement>('figure.code').forEach(enhanceCode);
document.querySelectorAll<HTMLElement>('.chart').forEach(enhanceChart);
document.querySelectorAll<HTMLElement>('.tabs').forEach(enhanceTabs);
document.querySelectorAll<HTMLElement>('nav.toc').forEach(enhanceToc);
