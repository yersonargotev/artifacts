/**
 * Puts `frame` in fullscreen with the focus inside it, so the keyboard works in the document instead of on the hidden page behind it.
 * Leaving returns the focus to the first connected, visible element of `back`, but only while the focus is still on the frame or nowhere:
 * the browser reports the exit a frame after it happens, and by then the owner may have focused another control, which keeps the focus.
 */
export async function enterFullscreen(frame: HTMLIFrameElement, back: () => readonly (HTMLElement | null)[]): Promise<void> {
  await frame.requestFullscreen();
  frame.focus();
  const exit = () => {
    if (document.fullscreenElement) return;
    document.removeEventListener('fullscreenchange', exit);
    if (document.activeElement !== frame && document.activeElement !== document.body && document.activeElement !== null) return;
    back().find((element) => element?.isConnected && element.checkVisibility())?.focus();
  };
  document.addEventListener('fullscreenchange', exit);
}
