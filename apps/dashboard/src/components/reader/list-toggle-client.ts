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
  button.addEventListener('click', toggle);
  bindKeys({
    l: () => { if (phone.matches) return false; toggle(); },
    Escape: () => { if (!reader.hasAttribute('data-peek')) return false; peek(false); },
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
  list.addEventListener('click', (event) => { if (event.target instanceof Element && event.target.closest('[data-reader-item]')) peek(false); });
}
