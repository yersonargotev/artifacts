import { isDirectedKind } from '@yargote/artifacts-contracts';
import { markdownDocument } from '@artifacts/artifacts/panel/markdown';
import { renderPage } from '@artifacts/artifacts/page';
import type { PreviewSnapshot } from '@artifacts/artifacts/panel/model';
import { frameLinkScript } from './frame-links.ts';
import type { Theme } from './theme.ts';
import { inertPreviewPolicy, markdownPolicy, previewDocument, previewPolicy, supportsInteractiveHtml } from '../../publication/src/document.ts';

export { staticHtmlNotice } from '../../publication/src/document.ts';

/** This browser renders the HTML artifact without its scripts. */
export const rendersStaticHtml = (kind: string, userAgent: string | null) => kind === 'html' && !supportsInteractiveHtml(userAgent);

/** The frame of an interactive HTML or design preview keeps its scripts, so it switches theme in place. The panel reloads any other frame, whose theme the server renders. */
/** How a preview frame follows a theme switch: interactive HTML and design switch in place, and anything else reloads. */
export const frameThemeMode = (kind: string, userAgent: string | null) => (kind === 'html' || kind === 'design') && supportsInteractiveHtml(userAgent) ? 'live' : 'reload';

/** The document the panel frames for HTML, text, and design: the shared preview document in the panel's theme, plus the link script in interactive HTML. */
export const panelPreviewDocument = (artifact: { revision: { snapshot: PreviewSnapshot['revision']['snapshot'] } }, interactive: boolean, theme?: Theme) =>
  previewDocument(artifact, interactive, interactive && artifact.revision.snapshot.content.kind === 'html' ? frameLinkScript : '', theme);

export function previewResponse({ revision: { snapshot }, links }: PreviewSnapshot, userAgent: string | null, theme: Theme) {
  const { kind } = snapshot.content;
  const navigates = isDirectedKind(kind);
  const interactive = !navigates && supportsInteractiveHtml(userAgent);
  const body = kind === 'markdown' ? markdownDocument(snapshot.content, links ?? [], theme) : kind === 'page' ? renderPage(snapshot, { theme }) : panelPreviewDocument({ revision: { snapshot } }, interactive, theme);
  const policy = navigates ? markdownPolicy : interactive ? previewPolicy : inertPreviewPolicy;
  // An empty connection allowlist also blocks the link navigations that rendered Markdown and pages follow. Their sandbox grants no scripts, so nothing else could connect.
  const connections: Record<string, string> = navigates ? {} : { 'connection-allowlist': '()' };
  return new Response(body, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'private, no-store', 'content-security-policy': policy, ...connections, 'x-dns-prefetch-control': 'off', vary: 'User-Agent' } });
}

// The panel shows a preview error inside its iframe, and the panel's default policy forbids framing.
export function framedPreviewError(response: Response) {
  response.headers.set('content-security-policy', inertPreviewPolicy);
  return response;
}
