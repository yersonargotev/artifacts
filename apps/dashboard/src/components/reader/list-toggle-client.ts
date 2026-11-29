import { bindKeys } from '../shell/keys.ts';
import { listCookie, listToggle, readListState } from './list-toggle.ts';

const reader = document.querySelector<HTMLElement>('[data-reader]');
const button = document.querySelector<HTMLButtonElement>('[data-list-toggle]');
const list = reader?.querySelector<HTMLElement>('.reader-list');
const tip = reader?.querySelector<HTMLElement>('[data-rail-tip]');
if (reader && button && list && tip) {
  const phone = matchMedia('(max-width: 760px)');
  const rail = () => !phone.matches && readListState(reader.dataset.list) === 'rail';
  const unfolded = () => reader.hasAttribute('data-open');
  let opening: ReturnType<typeof setTimeout> | undefined;
  let closing: ReturnType<typeof setTimeout> | undefined;
  const unfold = (open: boolean) => {
    clearTimeout(opening);
    clearTimeout(closing);
    tip.hidden = true;
    reader.toggleAttribute('data-open', open && rail());
  };

  // Switching modes is a layout choice, not a motion, so the transitions that the new state starts end at once.
  const toggle = () => {
    const state = listToggle[readListState(reader.dataset.list)].next;
    const { label } = listToggle[state];
    reader.dataset.list = state;
    unfold(false);
    for (const animation of list.getAnimations({ subtree: true })) animation.finish();
    button.setAttribute('aria-pressed', String(state === 'pinned'));
    button.setAttribute('aria-label', label);
    button.title = `${label} (l)`;
    document.cookie = `${listCookie}=${state}; path=/; max-age=31536000; samesite=lax${location.protocol === 'https:' ? '; secure' : ''}`;
  };

  // A pass of the pointer over the rail on its way elsewhere should not unfold it, and a short slip off the card should not fold it.
  list.addEventListener('pointerenter', () => {
    if (!rail()) return;
    clearTimeout(closing);
    if (!unfolded()) opening = setTimeout(() => unfold(true), 140);
  });
  list.addEventListener('pointerleave', () => {
    clearTimeout(opening);
    tip.hidden = true;
    if (unfolded()) closing = setTimeout(() => unfold(false), 220);
  });
  list.addEventListener('focusin', () => { if (rail() && !unfolded()) unfold(true); });
  list.addEventListener('focusout', (event) => {
    if (!(event.relatedTarget instanceof Node && list.contains(event.relatedTarget))) unfold(false);
  });

  list.addEventListener('pointerover', (event) => {
    const item = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-tip]') : null;
    if (!item || !rail() || unfolded() || event.pointerType === 'touch') return;
    tip.textContent = item.dataset.tip!;
    tip.hidden = false;
    const box = item.getBoundingClientRect();
    tip.style.left = `${list.getBoundingClientRect().left + parseFloat(getComputedStyle(reader).getPropertyValue('--rail')) + 8}px`;
    tip.style.top = `${box.top + box.height / 2 - tip.offsetHeight / 2}px`;
  });
  list.addEventListener('scroll', () => { tip.hidden = true; }, { capture: true });

  const expand = (group: Element | null | undefined) => {
    if (!group?.hasAttribute('data-collapsed')) return;
    group.removeAttribute('data-collapsed');
    group.querySelector('.reader-group-toggle')?.setAttribute('aria-expanded', 'true');
  };
  list.addEventListener('click', (event) => {
    const fold = event.target instanceof Element ? event.target.closest<HTMLButtonElement>('.reader-group-toggle') : null;
    if (!fold || (rail() && !unfolded())) return;
    const collapsed = fold.closest('.reader-group')!.toggleAttribute('data-collapsed');
    fold.setAttribute('aria-expanded', String(!collapsed));
  });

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
  reader.addEventListener('reader:swap', () => {
    sheet(false);
    expand(list.querySelector('[data-reader-item][aria-current]')?.closest('.reader-group'));
  });
  phone.addEventListener('change', () => {
    sheet(false);
    unfold(false);
  });

  button.addEventListener('click', toggle);
  bindKeys({
    l: () => {
      if (!phone.matches) return toggle();
      if (!lista()) return false;
      sheet(!sheetOpen());
    },
    Escape: () => {
      if (sheetOpen()) return sheet(false, true);
      if (!unfolded()) return false;
      unfold(false);
    },
  });

  list.addEventListener('click', (event) => {
    if (!(event.target instanceof Element && event.target.closest('[data-reader-item]'))) return;
    unfold(false);
    sheet(false);
  });
}
