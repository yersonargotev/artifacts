import { bindKeys } from '../shell/keys.ts';
import { listCookie, listToggle, readListState } from './list-toggle.ts';

const reader = document.querySelector<HTMLElement>('[data-reader]');
const button = document.querySelector<HTMLButtonElement>('[data-list-toggle]');
const edge = reader?.querySelector<HTMLElement>('[data-reader-edge]');
const list = reader?.querySelector<HTMLElement>('.reader-list');
if (reader && button && edge && list) {
  const phone = matchMedia('(max-width: 760px)');
  const peek = (on: boolean) => reader.toggleAttribute('data-peek', on);
  const toggle = () => {
    const state = listToggle[readListState(reader.dataset.list)].next;
    const { label } = listToggle[state];
    reader.dataset.list = state;
    peek(false);
    button.setAttribute('aria-pressed', String(state === 'open'));
    button.setAttribute('aria-label', label);
    button.title = `${label} (l)`;
    document.cookie = `${listCookie}=${state}; path=/; max-age=31536000; samesite=lax${location.protocol === 'https:' ? '; secure' : ''}`;
  };

  // The phone's sheet is never stored, so the server always renders it closed. A swap replaces the dock with one that says so.
  const lista = () => reader.querySelector<HTMLButtonElement>('[data-list-sheet]');
  const sheetOpen = () => reader.hasAttribute('data-sheet');
  const sheet = (open: boolean, focusLista = false) => {
    if (sheetOpen() === open) return;
    const hadFocus = list.contains(document.activeElement);
    reader.toggleAttribute('data-sheet', open);
    lista()?.setAttribute('aria-expanded', String(open));
    if (open) (list.querySelector<HTMLElement>('[data-reader-item][aria-current]') ?? list.querySelector<HTMLElement>('[data-reader-item]'))?.focus();
    else if (focusLista || hadFocus) lista()?.focus();
  };
  document.addEventListener('click', (event) => {
    if (!(event.target instanceof Element)) return;
    if (event.target.closest('[data-list-sheet]')) sheet(!sheetOpen());
    else if (event.target.closest('[data-reader-scrim]')) sheet(false);
  });
  reader.addEventListener('reader:swap', () => sheet(false));
  phone.addEventListener('change', () => sheet(false));

  button.addEventListener('click', toggle);
  bindKeys({
    l: () => {
      if (!phone.matches) return toggle();
      if (!lista()) return false;
      sheet(!sheetOpen());
    },
    Escape: () => {
      if (sheetOpen()) return sheet(false, true);
      if (!reader.hasAttribute('data-peek')) return false;
      peek(false);
    },
  });

  // A pass of the pointer over the edge on its way to the browser chrome should not open the list.
  let timer: ReturnType<typeof setTimeout> | undefined;
  edge.addEventListener('mouseenter', () => { timer = setTimeout(() => peek(true), 120); });
  // The list opens under a resting pointer, so Chrome can still hold the edge as hovered until the pointer leaves it for the document.
  edge.addEventListener('mouseleave', (event) => {
    clearTimeout(timer);
    if (!(event.relatedTarget instanceof Node && list.contains(event.relatedTarget))) peek(false);
  });
  list.addEventListener('mouseleave', () => peek(false));
  list.addEventListener('click', (event) => {
    if (!(event.target instanceof Element && event.target.closest('[data-reader-item]'))) return;
    peek(false);
    sheet(false);
  });
}
