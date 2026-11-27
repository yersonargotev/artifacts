const strip = document.querySelector<HTMLElement>('[data-reader-strip]');
const tip = strip?.querySelector<HTMLElement>('[data-strip-tip]');
if (strip && tip) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const show = (segment: HTMLAnchorElement) => {
    tip.textContent = segment.getAttribute('aria-label');
    tip.hidden = false;
    const box = segment.getBoundingClientRect();
    const left = Math.min(Math.max(8, box.left + box.width / 2 - tip.offsetWidth / 2), innerWidth - tip.offsetWidth - 8);
    tip.style.left = `${left - strip.getBoundingClientRect().left}px`;
  };
  const hide = () => {
    clearTimeout(timer);
    tip.hidden = true;
  };
  // A pointer crossing the strip on its way to the bar shows nothing; once the title shows, it follows the pointer at once.
  strip.addEventListener('pointerover', (event) => {
    const segment = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>('a[data-artifact-id]') : null;
    if (!segment || event.pointerType === 'touch') return;
    clearTimeout(timer);
    if (tip.hidden) timer = setTimeout(() => show(segment), 250);
    else show(segment);
  });
  strip.addEventListener('pointerleave', hide);
  strip.addEventListener('click', hide);
}
