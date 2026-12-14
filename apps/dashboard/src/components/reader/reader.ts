import { bindKeys, shortcutAllowed } from '../shell/keys.ts';
import { confirmPublish } from '../shell/publish.ts';
import { followFrameLinks } from '../../frame-links.ts';

const reader = document.querySelector<HTMLElement>('[data-reader]');
if (reader?.querySelector('[data-reader-pane]')) {
  const items = [...reader.querySelectorAll<HTMLAnchorElement>('[data-reader-item]')];
  const strip = reader.querySelector<HTMLElement>('[data-reader-strip]');
  const segments = [...strip?.querySelectorAll<HTMLAnchorElement>('a[data-artifact-id]') ?? []];
  /** The selected artifact's title, walk, and actions in the top bar, its dock, and its pane. */
  const part = (name: string) => document.querySelector<HTMLElement>(`[data-reader-part="${name}"]`)!;
  const frame = () => part('pane').querySelector<HTMLIFrameElement>('[data-reader-frame]')!;
  const current = () => items.findIndex((item) => item.hasAttribute('aria-current'));
  const byHref = (href: string) => items.find((item) => item.getAttribute('href') === href);
  const byId = (artifactId: string | null | undefined) => artifactId ? items.find((item) => item.dataset.artifactId === artifactId) : undefined;
  // Pantalla completa shows only where the browser can put the frame in fullscreen.
  if (document.fullscreenEnabled) document.body.dataset.fullscreen = '';
  // The frame takes the focus in fullscreen, so the keyboard works in the document instead of on the hidden page behind it.
  // Leaving returns the focus to the control that opened it, or to the bar's own fullscreen button or title menu when a menu item opened it.
  const fullscreen = () => {
    if (!document.fullscreenEnabled) return false;
    const target = frame();
    const opener = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null;
    void target.requestFullscreen().then(() => {
      target.focus();
      const exit = () => {
        if (document.fullscreenElement) return;
        document.removeEventListener('fullscreenchange', exit);
        const back = [opener, part('actions').querySelector<HTMLElement>('[data-menu-action="fullscreen"]'), part('title').querySelector<HTMLElement>('button')].find((element) => element?.isConnected && element.checkVisibility());
        back?.focus();
      };
      document.addEventListener('fullscreenchange', exit);
    }, () => {});
  };

  // The server renders each row's bar parts and pane into a template, so the page after a client-side move matches the page a link would load.
  const show = (item: HTMLAnchorElement, hash = '') => {
    for (const other of items) other.removeAttribute('aria-current');
    item.setAttribute('aria-current', 'page');
    for (const segment of segments) {
      if (segment.dataset.artifactId === item.dataset.artifactId) segment.setAttribute('aria-current', 'page');
      else segment.removeAttribute('aria-current');
    }
    const template = reader.querySelector<HTMLTemplateElement>(`template[data-reader-template="${CSS.escape(item.dataset.artifactId!)}"]`)!;
    // A step pressed in the top bar or the dock is replaced with it, so its counterpart in the new part takes the focus.
    const pressed = document.activeElement?.closest('[data-reader-step]');
    const stepped = pressed?.getAttribute('data-reader-step');
    const steppedIn = pressed?.closest<HTMLElement>('[data-reader-part]')?.dataset.readerPart;
    for (const source of template.content.children) {
      const next = source.cloneNode(true) as HTMLElement;
      if (next.dataset.readerPart === 'pane') {
        // A new frame loads without adding a history entry, so Back keeps walking the reader URLs instead of the frame.
        next.toggleAttribute('data-reader-swapped', true);
        const swapped = next.querySelector<HTMLIFrameElement>('[data-reader-frame]')!;
        if (hash) swapped.src = `${swapped.getAttribute('src')}${hash}`;
      }
      part(next.dataset.readerPart!).replaceWith(next);
    }
    document.title = `${part('title').querySelector('h1')!.textContent} · Artifacts`;
    if (stepped && steppedIn) part(steppedIn).querySelector<HTMLElement>(`[data-reader-step="${stepped}"]`)?.focus();
    item.scrollIntoView({ block: 'nearest' });
    reader.dispatchEvent(new Event('reader:swap'));
  };

  const select = (item: HTMLAnchorElement, hash = '') => {
    if (item.hasAttribute('aria-current') && !hash) return;
    show(item, hash);
    history.pushState(null, '', item.href);
  };

  /** Follows the bar's Anterior or Siguiente link, in the same document when it names a row of this page. */
  const step = (direction: 1 | -1, focus: boolean) => {
    const href = part('walk').querySelector(`[data-reader-step="${direction}"]`)?.getAttribute('href');
    if (!href) return;
    const item = byHref(href);
    if (!item) return location.assign(href);
    select(item);
    if (focus) item.focus();
  };

  const plainClick = (event: MouseEvent) => event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
  for (const item of items) item.addEventListener('click', (event) => {
    if (!plainClick(event)) return;
    event.preventDefault();
    select(item);
  });

  strip?.addEventListener('click', (event) => {
    const segment = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>('a[data-artifact-id]') : null;
    const item = byId(segment?.dataset.artifactId);
    if (!item || !plainClick(event)) return;
    event.preventDefault();
    select(item);
  });

  // The artifact menu renders its items in a portal, so the listener sits on the document rather than the reader.
  document.addEventListener('click', (event) => {
    if (!(event.target instanceof Element)) return;
    if (event.target.closest('[data-menu-action="fullscreen"]')) {
      fullscreen();
      return;
    }
    const link = event.target.closest<HTMLAnchorElement>('a[data-reader-step][href]');
    const item = link && byHref(link.getAttribute('href')!);
    if (!item || !plainClick(event)) return;
    event.preventDefault();
    select(item);
  });

  document.addEventListener('keydown', (event) => {
    if (!items.length || !shortcutAllowed(event)) return;
    const target = event.target as HTMLElement;
    const inList = items.includes(target as HTMLAnchorElement);
    const key = event.key === 'j' ? 1 : event.key === 'k' ? -1 : 0;
    const arrow = inList && event.key === 'ArrowDown' ? 1 : inList && event.key === 'ArrowUp' ? -1 : 0;
    if (!key && !arrow) return;
    event.preventDefault();
    const index = current();
    // Arrows stay inside the list they move focus through; j and k go where the bar's links go, onto the next or previous page at an edge.
    if (key && index >= 0) return step(key, inList);
    const item = items[index < 0 ? 0 : Math.min(items.length - 1, Math.max(0, index + arrow))]!;
    select(item);
    if (inList) item.focus();
  });

  bindKeys({
    f: fullscreen,
    p: () => confirmPublish(part('actions').querySelector<HTMLTemplateElement>('template[data-publish-confirm]')),
  });

  // A link in the artifact to a page of this list opens it in place and keeps the list's filters; any other panel link loads its page.
  followFrameLinks(() => reader.querySelectorAll<HTMLIFrameElement>('[data-reader-frame]'), (url) => {
    const item = url.pathname === '/' || url.pathname === '/read' ? byId(url.searchParams.get('artifact')) : undefined;
    if (item) select(item, url.hash);
    else location.assign(url.href);
  });

  addEventListener('popstate', () => {
    const params = new URL(location.href).searchParams;
    const artifactId = params.get('artifact');
    const item = artifactId ? byId(artifactId) : params.get('at') === 'last' ? items.at(-1) : items[0];
    // The first entry can name an artifact from another page, which only the server can render.
    if (item) show(item);
    else location.reload();
  });
}
