import { followFrameLinks } from '../../frame-links.ts';

const preview = document.querySelector<HTMLElement>('.preview-card');
if (preview?.querySelector('iframe.preview')) {
  // A theme switch can replace the frame, so each use looks it up again.
  const frame = () => preview.querySelector<HTMLIFrameElement>('iframe.preview')!;
  preview.querySelector<HTMLElement>('.preview-controls')!.hidden = false;
  const sizes = preview.querySelectorAll<HTMLButtonElement>('button[data-preview-size]');
  for (const button of sizes) button.addEventListener('click', () => {
    preview.dataset.previewSize = button.dataset.previewSize;
    for (const size of sizes) size.setAttribute('aria-pressed', String(size === button));
  });
  followFrameLinks(() => [frame()], (url) => location.assign(url.href));
  const opener = preview.querySelector<HTMLButtonElement>('[data-preview-fullscreen]')!;
  opener.addEventListener('click', () => {
    const target = frame();
    // The frame takes the focus in fullscreen, and leaving returns it to the button.
    void target.requestFullscreen().then(() => {
      target.focus();
      const exit = () => { if (document.fullscreenElement) return; document.removeEventListener('fullscreenchange', exit); opener.focus(); };
      document.addEventListener('fullscreenchange', exit);
    }, () => { preview.querySelector<HTMLElement>('.preview-feedback')!.textContent = 'No se pudo abrir la pantalla completa.'; });
  });
}
for (const button of document.querySelectorAll<HTMLButtonElement>('[data-copy-id]')) {
  button.hidden = false;
  button.addEventListener('click', async () => {
    const feedback = button.closest('.facts-card')!.querySelector<HTMLElement>('.copy-feedback')!;
    try {
      await navigator.clipboard.writeText(button.dataset.copyId!);
      feedback.textContent = 'Identificador copiado.';
    } catch { feedback.textContent = 'No se pudo copiar el identificador.'; }
  });
}
