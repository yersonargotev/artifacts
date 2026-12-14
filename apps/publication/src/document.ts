import { isDirectedKind, type ArtifactRead, type SharedRead, type Snapshot } from '@yargote/artifacts-contracts';
import { canvasDocument } from './canvas.ts';
import { markdownDocument } from '@artifacts/artifacts/panel/markdown';
import { enhancementSource, renderPage } from '@artifacts/artifacts/page';
import { frameThemeListener } from '@artifacts/artifacts/panel/theme';
import { colors, type Colors, type Theme } from '@artifacts/palette';
import { escapeHtml, sourceBlock } from './markup.ts';

export type PublicationUrls = Readonly<{ library: string; project: (name: string) => string; content: string; attachment: (path: string) => string; view: (view: ContentView) => string }>;

export const documentPolicy = "default-src 'none'; script-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; media-src data:; connect-src 'none'; frame-src 'self'; worker-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
const framePolicy = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:; media-src data:; connect-src 'none'; frame-src 'none'; worker-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'";
export const previewPolicy = `${framePolicy}; frame-ancestors 'self'; sandbox allow-scripts`;
export const inertPreviewPolicy = `${framePolicy.replace("script-src 'unsafe-inline'", "script-src 'none'")}; frame-ancestors 'self'; sandbox`;

// Rendered Markdown stays script-free; these tokens only let a reader's click follow a link out of the frame.
export const markdownPreviewSandbox = 'allow-top-navigation-by-user-activation allow-popups allow-popups-to-escape-sandbox';
export const markdownPolicy = `${inertPreviewPolicy} ${markdownPreviewSandbox}`;

// On the Chrome path a page also runs the platform's enhancement script, and everywhere else it is static. The enhanced policy admits that script by hash, so author content, which saving already keeps free of scripts and event handlers, could not run one even if it held one.
export const enhancedPageSandbox = `allow-scripts ${markdownPreviewSandbox}`;
export const enhancedPagePolicy = `${framePolicy.replace("script-src 'unsafe-inline'", `script-src ${enhancementSource}`)}; frame-ancestors 'self'; sandbox ${enhancedPageSandbox}`;
export const pageFrame = (enhanced: boolean) => enhanced ? { sandbox: enhancedPageSandbox, policy: enhancedPagePolicy } : { sandbox: markdownPreviewSandbox, policy: markdownPolicy };

/** A Markdown publication opens rendered; `source` shows the stored text. Other kinds have only `render`. */
export const contentViews = ['render', 'source'] as const;
export type ContentView = typeof contentViews[number];
const viewLabels: Record<ContentView, string> = { render: 'Vista', source: 'Código' };

/** Only desktop and Android Chrome are known to enforce the connection allowlist; an Android WebView (`; wv)`) reports Chrome's version without that proof. The same test decides where a page gets its enhancement. */
export function supportsInteractiveHtml(userAgent: string | null) {
  if (!userAgent || /Edg|OPR|SamsungBrowser|CriOS|FxiOS|; wv\)/.test(userAgent)) return false;
  const version = /(?:Headless)?Chrome\/(\d+)\./.exec(userAgent);
  return version !== null && Number(version[1]) >= 152;
}

/** Shown outside the frame of an HTML artifact that this browser renders without its scripts. */
export const staticHtmlNotice = 'Vista sin interactividad. Ábrelo en Chrome 152 o posterior para usar su versión interactiva.';

// WebKit opens the connection a <link rel=preconnect> asks for despite the policy. An inert document loads no external stylesheet anyway, so no <link> keeps its meaning.
const inertHtml = (text: string) => text.replace(/<link(?=[\s/>])/gi, '<link-inert');

type RenderedSnapshot = Pick<Snapshot, 'content' | 'files'>;
const renderers: Record<Snapshot['content']['kind'], (snapshot: RenderedSnapshot, interactive: boolean, theme?: Theme) => string> = {
  html: ({ content }, interactive) => interactive ? content.text : inertHtml(content.text),
  markdown: ({ content }) => sourceBlock(content.text),
  text: ({ content }) => sourceBlock(content.text),
  design: canvasDocument,
  page: ({ content }) => sourceBlock(content.text),
};

/**
 * `head` adds markup the panel's preview runs before the content, after the policy.
 * `theme` is the panel's theme. It becomes `data-theme` on the root, which a document with both themes follows, and interactive HTML or a design canvas also takes the theme the panel posts later. A source listing has no colors of its own, so it paints the system colors of the theme, or of the viewer's system without one, over the frame's white background.
 */
export function previewDocument(artifact: { revision: { snapshot: RenderedSnapshot } }, interactive = false, head = '', theme?: Theme) {
  const { snapshot } = artifact.revision;
  const body = renderers[snapshot.content.kind](snapshot, interactive, theme);
  const policy = interactive ? framePolicy : framePolicy.replace("script-src 'unsafe-inline'", "script-src 'none'");
  const sourceListing = snapshot.content.kind !== 'html' && (snapshot.content.kind !== 'design' || !interactive);
  const themeHead = `${sourceListing ? `<style>:root{color-scheme:${theme ?? 'light dark'};background:Canvas;color:CanvasText}</style>` : ''}${interactive && !sourceListing && theme !== undefined ? `<script>${frameThemeListener}</script>` : ''}`;
  return `<!doctype html><html lang="es"${theme === undefined ? '' : ` data-theme="${theme}"`}><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${escapeHtml(policy)}"><meta name="referrer" content="no-referrer">${head}${themeHead}</head><body>${body}</body></html>`;
}

const rendersMarkdown = (snapshot: RenderedSnapshot, view: ContentView) => snapshot.content.kind === 'markdown' && view === 'render';

export const frameSandbox = (snapshot: RenderedSnapshot, interactive: boolean, view: ContentView) =>
  snapshot.content.kind === 'page' ? pageFrame(interactive).sandbox : isDirectedKind(snapshot.content.kind) && view === 'render' ? markdownPreviewSandbox : interactive ? 'allow-scripts' : '';

/** The framed content of a publication and the policy that serves it. `navigates` content follows its links, so it must not get an empty connection allowlist. */
export function publicationContent(snapshot: Pick<Snapshot, 'metadata' | 'content' | 'files'>, interactive: boolean, view: ContentView) {
  // A viewer may not be able to open a relative link's target, so the rendered page shows those links as text.
  if (rendersMarkdown(snapshot, view)) return { document: markdownDocument(snapshot.content, []), policy: markdownPolicy, navigates: true };
  // The server draws a page in full, so it reads and follows its links as rendered Markdown does.
  if (snapshot.content.kind === 'page') return { document: renderPage(snapshot, { enhanced: interactive }), policy: pageFrame(interactive).policy, navigates: true };
  return { document: previewDocument({ revision: { snapshot } }, interactive), policy: interactive ? previewPolicy : inertPreviewPolicy, navigates: false };
}

const viewIcons: Record<ContentView, string> = {
  render: '<path d="M10 12a2 2 0 1 0 4 0a2 2 0 0 0 -4 0"/><path d="M21 12c-2.4 4 -5.4 6 -9 6c-3.6 0 -6.6 -2 -9 -6c2.4 -4 5.4 -6 9 -6c3.6 0 6.6 2 9 6"/>',
  source: '<path d="M7 8l-4 4l4 4"/><path d="M17 8l4 4l-4 4"/><path d="M14 4l-4 16"/>',
};

function viewSwitch(current: ContentView, url: PublicationUrls['view']) {
  const links = contentViews.map((view) => `<a href="${escapeHtml(url(view))}"${view === current ? ' aria-current="page"' : ''} title="${viewLabels[view]}"><svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">${viewIcons[view]}</svg><span>${viewLabels[view]}</span></a>`).join('');
  return `<nav class="view-switch" aria-label="Modo de lectura">${links}</nav>`;
}

// The header takes the panel's colors, light by default and Grafito when the viewer's system is dark.
const headerTokens = ({ bg, bgRaised, bgSunken, border, text, text2, accent }: Colors) => `--bg:${bg};--raised:${bgRaised};--sunken:${bgSunken};--line:${border};--text:${text};--muted:${text2};--accent:${accent}`;
const headerColors = `:root{${headerTokens(colors.light)};color-scheme:light}\n@media(prefers-color-scheme:dark){:root{${headerTokens(colors.dark)};color-scheme:dark}}`;

export function publicationDocument(artifact: ArtifactRead | SharedRead, urls: PublicationUrls, interactive = false, view: ContentView = 'render') {
  const { snapshot } = artifact.revision;
  const owner = 'ownerId' in artifact ? artifact : null;
  const guest = 'ownerName' in artifact ? artifact : null;
  const library = guest ? new URL('#shared-with-me', urls.library).href : urls.library;
  const attribution = guest ? `<p class="shared-owner">Compartido por ${escapeHtml(guest.ownerName)}</p>` : '';
  const markdown = snapshot.content.kind === 'markdown';
  const switchStyle = markdown ? '.view-switch{flex:none;flex-wrap:nowrap;gap:0;padding:0;border:1px solid var(--line);border-radius:8px;overflow:hidden}.view-switch>a{gap:6px;min-height:42px;padding:0 12px;color:var(--muted);text-decoration:none}.view-switch>a:hover{color:var(--text)}.view-switch>a[aria-current=page]{background:var(--line);color:var(--text)}.view-switch>a:focus-visible{outline-offset:-2px}.view-switch svg{flex:none}@media(max-width:620px){.view-switch>a{padding:0 11px}.view-switch span{position:absolute;width:1px;height:1px;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap}}' : '';
  const notice = snapshot.content.kind === 'html' && !interactive ? `<p class="static-notice">${staticHtmlNotice}</p>` : '';
  const guestStyle = guest ? '.shared-owner{margin:0 10px 6px 64px;color:var(--muted);overflow-wrap:anywhere}@media(max-width:620px){.shared-owner{margin-left:58px}}' : '';
  const files = snapshot.files.map((file) => `<a href="${escapeHtml(urls.attachment(file.path))}" download>${escapeHtml(file.path)}</a>`).join('');
  const projectName = owner?.project ?? null;
  const project = projectName === null ? '' : `<nav class="project-navigation" aria-label="Proyecto"><span class="route-separator" aria-hidden="true">/</span><a href="${escapeHtml(urls.project(projectName))}" rel="noreferrer" aria-label="Volver al proyecto ${escapeHtml(projectName)}" title="Volver al proyecto ${escapeHtml(projectName)}"><svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7a2 2 0 0 1 2 -2h4l2 2h8a2 2 0 0 1 2 2v10a2 2 0 0 1 -2 2H5a2 2 0 0 1 -2 -2z"/></svg><span>${escapeHtml(projectName)}</span></a><span class="route-separator" aria-hidden="true">/</span></nav>`;
  const metadata = `<dl><dt>Título</dt><dd>${escapeHtml(snapshot.metadata.title)}</dd><dt>Descripción</dt><dd>${escapeHtml(snapshot.metadata.description)}</dd>${snapshot.metadata.custom !== undefined ? `<dt>Metadatos personalizados</dt><dd><pre>${escapeHtml(JSON.stringify(snapshot.metadata.custom, null, 2))}</pre></dd>` : ''}<dt>Artefacto</dt><dd>${escapeHtml(artifact.artifactId)}</dd><dt>Revisión</dt><dd>${escapeHtml(artifact.revision.id)}</dd>${owner ? `<dt>Cliente autor</dt><dd>${escapeHtml(owner.revision.authorClientId)}</dd>` : ''}<dt>Creada</dt><dd>${escapeHtml(artifact.revision.createdAt)}</dd><dt>SHA-256</dt><dd>${escapeHtml(artifact.revision.sha256)}</dd><dt>Versión publicada</dt><dd>${artifact.publication?.version ?? 0}</dd></dl>`;
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(snapshot.metadata.title)} · Artifacts</title><style>
${headerColors}
*{box-sizing:border-box}body{margin:0;height:100vh;height:100dvh;display:grid;grid-template-rows:auto minmax(0,1fr);background:var(--raised);color:var(--text);font:14px/1.5 -apple-system,BlinkMacSystemFont,'Avenir Next',Avenir,'Segoe UI','Helvetica Neue',Cantarell,Ubuntu,Roboto,Noto,Helvetica,Arial,sans-serif}
header{min-width:0;position:relative;z-index:1;padding:6px 12px;border-bottom:1px solid var(--line);background:var(--bg)}
.title-row{display:flex;align-items:center;gap:8px;height:44px;min-width:0}.revision{flex:none;padding:0 4px 0 12px;color:var(--muted);font-size:12px;white-space:nowrap}.revision-short{display:none}
.home{flex:none;justify-content:center;width:44px;height:44px;border-radius:7px;color:var(--muted);text-decoration:none}.home:hover{background:var(--line);color:var(--text)}.home>svg{flex:none;width:19px;height:19px}
.title-menu{flex:1 1 0;min-width:0}.title-menu>summary{display:flex;align-items:center;gap:8px;width:fit-content;max-width:100%;min-height:44px;padding:0 7px;border-radius:7px;list-style:none}.title-menu>summary::-webkit-details-marker{display:none}.title-menu>summary:hover,.title-menu[open]>summary{background:var(--raised)}.title-menu>summary>svg{flex:none;width:13px;height:13px;color:var(--muted)}h1{min-width:0;font-size:14px;font-weight:500;line-height:1.4;margin:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.disclosures{position:absolute;top:calc(100% + 6px);left:60px;display:grid;grid-template-columns:minmax(0,1fr);width:340px;max-width:calc(100% - 76px);max-height:45vh;max-height:min(45dvh,calc(100dvh - 80px));overflow:auto;padding:12px;border:1px solid var(--line);border-radius:10px;background:var(--bg);box-shadow:0 10px 35px #0003}.menu-title{margin:2px 4px 12px;font-weight:500;overflow-wrap:anywhere}.disclosures>details{border-top:1px solid var(--line);min-width:0}summary{cursor:pointer;min-height:44px;padding:12px 0;font-weight:500}
dl{display:grid;grid-template-columns:auto minmax(0,1fr);gap:8px 16px;margin:8px 0 16px;line-height:1.5}dt{color:var(--muted)}dd{margin:0;overflow-wrap:anywhere}pre{white-space:pre-wrap;overflow-wrap:anywhere;font:13px/1.5 ui-monospace,SFMono-Regular,monospace;margin:0;padding:10px;border-radius:8px;background:var(--sunken)}
main{min-height:0;min-width:0;display:grid}main>iframe{display:block;width:100%;height:100%;min-height:0;border:0;background:white}
nav{display:flex;gap:8px 20px;flex-wrap:wrap;padding:8px 0 16px}a{display:inline-flex;align-items:center;min-height:44px;color:var(--accent);overflow-wrap:anywhere;max-width:100%;text-underline-offset:3px}a:focus-visible,summary:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.project-navigation{flex:0 1 auto;align-items:center;flex-wrap:nowrap;gap:4px;max-width:28%;min-width:0;padding:0}.project-navigation>a{flex:1 1 auto;gap:7px;min-width:44px;padding:0 6px;border-radius:7px;color:var(--muted);text-decoration:none}.project-navigation>a:hover{background:var(--line);color:var(--text)}.project-navigation svg{flex:none;width:16px;height:16px}.project-navigation>a>span{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.route-separator{flex:none;color:var(--line);font-size:17px;user-select:none}
@media(max-width:620px){header{padding:6px}.title-row{gap:3px}.title-menu>summary{gap:4px;padding:0 4px}h1{font-size:13px}.revision{padding:0 4px 0 5px;font-size:11px}.revision-full{position:absolute;width:1px;height:1px;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap}.revision-short{display:inline}.project-navigation{gap:3px}.project-navigation>a{padding:0 5px}.project-navigation svg{display:none}.route-separator{font-size:15px}.disclosures{left:12px;max-width:calc(100% - 24px)}dl{grid-template-columns:minmax(0,1fr);gap:4px}dd+dt{margin-top:8px}}
${switchStyle}${guestStyle}${notice ? '.static-notice{margin:0 10px 6px 64px;color:var(--muted);font-size:12px}@media(max-width:620px){.static-notice{margin-left:58px}}' : ''}</style></head><body><header><div class="title-row"><a class="home" href="${escapeHtml(library)}" rel="noreferrer" aria-label="Volver al panel" title="Volver al panel"><svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12l-2 0l9 -9l9 9l-2 0"/><path d="M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2 -2v-7"/><path d="M9 21v-6a2 2 0 0 1 2 -2h2a2 2 0 0 1 2 2v6"/></svg></a>${project}<details class="title-menu"><summary aria-label="Menú de ${escapeHtml(snapshot.metadata.title)}" title="${escapeHtml(snapshot.metadata.title)}"><h1>${escapeHtml(snapshot.metadata.title)}</h1><svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="m6 9 6 6 6-6" /></svg></summary><div class="disclosures"><p class="menu-title">${escapeHtml(snapshot.metadata.title)}</p><details class="information"><summary>Información</summary>${metadata}</details><details class="files"><summary>Archivos (${snapshot.files.length})</summary>${files ? `<nav aria-label="Archivos adjuntos">${files}</nav>` : '<p>Esta revisión no tiene archivos adjuntos.</p>'}</details></div></details>${markdown ? viewSwitch(view, urls.view) : ''}${owner ? `<span class="revision" aria-label="Revisión ${owner.revision.sequence}"><span class="revision-full">Revisión ${owner.revision.sequence}</span><span class="revision-short" aria-hidden="true">R${owner.revision.sequence}</span></span>` : ''}</div>${attribution}${notice}</header><main data-artifact-id="${escapeHtml(artifact.artifactId)}" data-revision-id="${escapeHtml(artifact.revision.id)}" data-revision-sha256="${escapeHtml(artifact.revision.sha256)}" data-publication-version="${escapeHtml(String(artifact.publication?.version ?? 0))}"><iframe title="Contenido del artefacto" sandbox="${frameSandbox(snapshot, interactive, view)}" referrerpolicy="no-referrer" src="${escapeHtml(urls.content)}"></iframe></main></body></html>`;
}

/** The app's reader draws its own header, so a preview page holds only the framed content, sandboxed as in a publication, and the notice when its HTML runs without scripts. */
export function previewPage(snapshot: Pick<Snapshot, 'metadata' | 'content' | 'files'>, content: string, interactive: boolean, view: ContentView) {
  const notice = snapshot.content.kind === 'html' && !interactive ? `<p class="static-notice">${staticHtmlNotice}</p>` : '';
  // The notice takes the colors of the app's reader, which sits right above it.
  const noticeStyle = notice ? `.static-notice{margin:0;padding:6px 16px;border-bottom:1px solid ${colors.light.border};background:${colors.light.bg};color:${colors.light.text2};font:12px/1.4 system-ui,sans-serif}@media(prefers-color-scheme:dark){.static-notice{border-color:${colors.dark.border};background:${colors.dark.bg};color:${colors.dark.text2}}}` : '';
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(snapshot.metadata.title)} · Artifacts</title><style>html,body{height:100%;margin:0}body{display:grid;grid-template-rows:auto minmax(0,1fr)}iframe{display:block;grid-row:2;width:100%;height:100%;border:0;background:white}${noticeStyle}</style></head><body>${notice}<iframe title="Contenido del artefacto" sandbox="${frameSandbox(snapshot, interactive, view)}" referrerpolicy="no-referrer" src="${escapeHtml(content)}"></iframe></body></html>`;
}

export function attachmentResponse(file: { path: string; mediaType: string; encoding: 'utf8' | 'base64'; data: string }) {
  const bytes = file.encoding === 'utf8' ? new TextEncoder().encode(file.data) : Uint8Array.from(atob(file.data), (character) => character.charCodeAt(0));
  const name = file.path.split('/').at(-1)!;
  return new Response(bytes, { headers: { 'content-type': file.mediaType, 'content-disposition': `attachment; filename="download"; filename*=UTF-8''${encodeURIComponent(name)}`, 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'; sandbox" } });
}
