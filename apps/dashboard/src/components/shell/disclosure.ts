// An open disclosure closes on Escape, on a click outside it, or when focus leaves it, and opening one closes the others.
const disclosures = [...document.querySelectorAll<HTMLDetailsElement>('details[data-disclosure]')];
const close = (disclosure: HTMLDetailsElement, focus: boolean) => { disclosure.open = false; if (focus) disclosure.querySelector('summary')?.focus(); };
for (const disclosure of disclosures) {
  disclosure.addEventListener('toggle', () => { if (disclosure.open) for (const other of disclosures) if (other !== disclosure) other.open = false; });
  // Tabbing out of an open panel closes it, so the next control is never hidden under the panel.
  disclosure.addEventListener('focusout', (event) => {
    if (disclosure.open && event.relatedTarget instanceof Node && !disclosure.contains(event.relatedTarget)) disclosure.open = false;
  });
}
document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape' || event.defaultPrevented) return;
  const open = disclosures.find((disclosure) => disclosure.open);
  if (open) close(open, open.contains(document.activeElement));
});
document.addEventListener('click', (event) => {
  for (const disclosure of disclosures) if (disclosure.open && !disclosure.contains(event.target as Node)) close(disclosure, false);
});
export {};
