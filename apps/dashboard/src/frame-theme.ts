import { frameThemeMessage } from '@artifacts/artifacts/panel/theme';
import { isTheme, type Theme } from './theme.ts';

const post = (frame: HTMLIFrameElement, theme: Theme) => frame.contentWindow?.postMessage({ type: frameThemeMessage, theme }, '*');

/** Gives the panel's preview frames the theme the owner just chose. A frame with scripts switches in place, and any other frame reloads, because the server renders its theme from the cookie. */
export function themeFrames(theme: Theme) {
  for (const frame of document.querySelectorAll<HTMLIFrameElement>('iframe[data-frame-theme]')) {
    if (frame.dataset.frameTheme === 'live') post(frame, theme);
    else frame.replaceWith(frame.cloneNode());
  }
}

/** A frame that switches in place and was still loading during a switch was rendered from the old cookie and missed the message, so each one takes the panel's theme again when it loads. */
export function themeFramesOnLoad() {
  document.addEventListener('load', ({ target }) => {
    const theme = document.documentElement.dataset.theme;
    if (target instanceof HTMLIFrameElement && target.dataset.frameTheme === 'live' && isTheme(theme)) post(target, theme);
  }, true);
}
