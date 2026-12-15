import { EncryptJWT, jwtDecrypt } from 'jose';
import { publicationConfig } from '@artifacts/config';
import { reportError } from '@artifacts/monitoring';
import { z } from 'zod';
import { artifactReadSchema, consumeGrantSchema, consumePreviewSchema, previewViewerSchema, readByIdSchema, sharedReadSchema, viewerSchema } from '@yargote/artifacts-contracts';
import type { PreviewViewer, Viewer } from '@yargote/artifacts-contracts';
import { attachmentResponse, documentPolicy, previewPage, publicationContent, publicationDocument, supportsInteractiveHtml, type ContentView } from './document.ts';

export type PublicationEnvironment = { DASHBOARD_URL: string; PUBLISH_URL: string; PUBLICATION_SERVICE_SECRET: string; PUBLICATION_COOKIE_SECRET: string };
const transactionSchema = z.strictObject({ purpose: z.literal('transaction'), artifactId: z.string().min(1).max(128), state: z.string().min(32).max(128), expiresAt: z.number().int().positive() });
const viewerCookieSchema = z.strictObject({ purpose: z.literal('viewer'), viewer: viewerSchema });
const previewCookieSchema = z.strictObject({ purpose: z.literal('preview'), issuedAt: z.number().int().positive(), viewer: previewViewerSchema });
const publishedReadSchema = z.union([artifactReadSchema, sharedReadSchema]);
/** One cookie per transaction keeps concurrent tabs apart; a state prefix keeps its name short. */
const transactionCookie = (state: string | null) => state && /^[\w-]{16,}$/.test(state) ? `__Host-artifacts-transaction-${state.slice(0, 16)}` : undefined;
const cookieName = (artifactId: string) => `__Host-artifacts-viewer-${base64url(new TextEncoder().encode(artifactId))}`;
const previewPrefix = '__Host-artifacts-preview-';
const previewCookie = (artifactId: string) => `${previewPrefix}${base64url(new TextEncoder().encode(artifactId))}`;
/** A reader steps through many artifacts within a cookie's lifetime, so a redeem keeps only the newest previews, by issue time because expiries cap at the session's end, to bound the Cookie header. */
const previewLimit = 8;
const publicationRoute = /^\/a\/([^/]+)(?:\/r\/([^/]+)\/(content|files\/(.+)))?$/;
const previewRoute = /^\/p\/([^/]+)\/r\/([^/]+)(?:\/(content|files\/(.+)))?$/;
const base64url = (value: Uint8Array) => btoa(String.fromCharCode(...value)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const random = () => base64url(crypto.getRandomValues(new Uint8Array(32)));
// A preview opens only in the app's WebView, which has no opener to isolate. WebKit gives each COOP response a new web content process, which cost about 2 s per open on an iOS simulator.
const previewHeaders = { 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer' };
const privateHeaders = { ...previewHeaders, 'cross-origin-opener-policy': 'same-origin' };

function cookies(request: Request) {
  return (request.headers.get('cookie') ?? '').split(';').map((item) => item.trim()).filter((item) => item.includes('=')).map((item) => [item.slice(0, item.indexOf('=')), item.slice(item.indexOf('=') + 1)] as const);
}

function cookie(request: Request, name: string) {
  return cookies(request).find(([candidate]) => candidate === name)?.[1];
}

/** A page or its content takes no query except `view=source`; files take none. */
function parseView(search: string, route: RegExpExecArray | null): ContentView | null {
  if (search === '') return 'render';
  return search === '?view=source' && !route?.[4] ? 'source' : null;
}

function setCookie(name: string, value: string, expiresAt: number) {
  return `${name}=${value}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${Math.max(0, Math.floor((expiresAt - Date.now()) / 1000))}`;
}

export function createPublicationApp(environment: PublicationEnvironment, fetchBackend: typeof fetch = fetch) {
  const config = publicationConfig(environment);
  const dashboardOrigin = config.dashboard;
  const libraryUrl = new URL('/', dashboardOrigin).href;
  const publishOrigin = config.origin;
  const key = crypto.subtle.digest('SHA-256', new TextEncoder().encode(config.cookieSecret)).then((digest) => new Uint8Array(digest));
  async function encrypt(payload: object, expiresAt: number) {
    return new EncryptJWT({ data: payload }).setProtectedHeader({ alg: 'dir', enc: 'A256GCM' }).setIssuedAt().setExpirationTime(Math.floor(expiresAt / 1000)).setIssuer(publishOrigin).setAudience(publishOrigin).encrypt(await key);
  }
  async function decrypt(value: string | undefined) {
    if (!value || value.length > 4096) throw new Error('Invalid publication cookie');
    return (await jwtDecrypt(value, await key, { issuer: publishOrigin, audience: publishOrigin, keyManagementAlgorithms: ['dir'], contentEncryptionAlgorithms: ['A256GCM'] })).payload.data;
  }
  async function backend(path: string, body: object) {
    try {
      const response = await fetchBackend(`${dashboardOrigin}/internal/publication/${path}`, { method: 'POST', redirect: 'manual', headers: { authorization: `Bearer ${config.serviceSecret}`, 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(5000) });
      if (response.status !== 200) {
        if ([401, 403, 404, 409].includes(response.status)) return { denied: true as const };
        throw new Error('Publication backend unavailable');
      }
      return { value: await response.json() as unknown };
    } catch (error) { throw new Error('Publication backend unavailable', { cause: error }); }
  }
  async function admit(request: Request, artifactId: string): Promise<Viewer | undefined> {
    try {
      const credential = viewerCookieSchema.parse(await decrypt(cookie(request, cookieName(artifactId))));
      if (credential.viewer.artifactId !== artifactId || credential.viewer.expiresAt <= Date.now()) return;
      return credential.viewer;
    } catch { return; }
  }
  async function admitPreview(request: Request, artifactId: string, revisionId: string): Promise<PreviewViewer | undefined> {
    try {
      const { viewer } = previewCookieSchema.parse(await decrypt(cookie(request, previewCookie(artifactId))));
      if (viewer.artifactId !== artifactId || viewer.revisionId !== revisionId || viewer.expiresAt <= Date.now()) return;
      return viewer;
    } catch { return; }
  }
  async function stalePreviews(request: Request, kept: string) {
    const held = await Promise.all(cookies(request).filter(([name]) => name.startsWith(previewPrefix) && name !== kept).map(async ([name, value]) => {
      try { return { name, issuedAt: previewCookieSchema.parse(await decrypt(value)).issuedAt }; } catch { return { name, issuedAt: 0 }; }
    }));
    return held.sort((left, right) => right.issuedAt - left.issuedAt).slice(previewLimit - 1).map(({ name }) => name);
  }
  async function redeemPreview(request: Request, url: URL) {
    try {
      // Unlike /callback, a redeem has no transaction cookie, so a link from another site could plant another account's preview. Fetch Metadata is required: an engine without it cannot tell a cross-site link apart, and every reader WebView sends it (iOS 16.4 and later, Android System WebView).
      if (!['none', 'same-origin'].includes(request.headers.get('sec-fetch-site') ?? '')) throw new Error('Cross-site preview');
      const parameters = consumePreviewSchema.parse(Object.fromEntries(url.searchParams));
      if (url.searchParams.size !== 3) throw new Error('Invalid preview');
      const result = await backend('preview/consume', parameters);
      if ('denied' in result) throw new Error('Invalid preview grant');
      const viewer = previewViewerSchema.parse(result.value);
      if (viewer.artifactId !== parameters.artifactId || viewer.revisionId !== parameters.revisionId || viewer.expiresAt <= Date.now()) throw new Error('Invalid preview viewer');
      const name = previewCookie(viewer.artifactId);
      const headers = new Headers({ ...previewHeaders, location: `${publishOrigin}/p/${encodeURIComponent(viewer.artifactId)}/r/${encodeURIComponent(viewer.revisionId)}` });
      for (const stale of await stalePreviews(request, name)) headers.append('set-cookie', setCookie(stale, '', 0));
      headers.append('set-cookie', setCookie(name, await encrypt({ purpose: 'preview', issuedAt: Date.now(), viewer }, viewer.expiresAt), viewer.expiresAt));
      return new Response(null, { status: 303, headers });
    } catch (error) {
      if (error instanceof Error && error.message === 'Publication backend unavailable') throw error;
      return new Response('El enlace de lectura ha vencido. Ábrelo de nuevo desde la app.', { status: 403, headers: previewHeaders });
    }
  }
  async function begin(artifactId: string) {
    const transaction = transactionSchema.parse({ purpose: 'transaction', artifactId, state: random(), expiresAt: Date.now() + 600_000 });
    const target = new URL('/publication/open', dashboardOrigin);
    target.search = new URLSearchParams({ artifactId, state: transaction.state }).toString();
    return new Response(null, { status: 303, headers: { ...privateHeaders, location: target.href, 'set-cookie': setCookie(transactionCookie(transaction.state)!, await encrypt(transaction, transaction.expiresAt), transaction.expiresAt) } });
  }
  const unavailable = () => new Response('El servicio no está disponible. Inténtalo de nuevo.', { status: 503, headers: privateHeaders });
  return async function handle(request: Request): Promise<Response> {
    try {
      const url = new URL(request.url);
      if (url.origin !== publishOrigin) return new Response('Invalid host', { status: 400, headers: privateHeaders });
      if (request.method !== 'GET') return new Response('Method not allowed', { status: 405, headers: { ...privateHeaders, allow: 'GET' } });
      if (url.pathname === '/preview') return await redeemPreview(request, url);
      if (url.pathname === '/callback') {
        const transactionName = transactionCookie(url.searchParams.get('state'));
        try {
          const parameters = consumeGrantSchema.parse(Object.fromEntries(url.searchParams));
          if (url.searchParams.size !== 3) throw new Error('Invalid callback');
          if (!transactionName) throw new Error('Invalid callback');
          const transaction = transactionSchema.parse(await decrypt(cookie(request, transactionName)));
          if (transaction.expiresAt <= Date.now() || parameters.artifactId !== transaction.artifactId || parameters.state !== transaction.state) throw new Error('Invalid callback transaction');
          const result = await backend('consume', parameters);
          if ('denied' in result) throw new Error('Invalid publication grant');
          const viewer = viewerSchema.parse(result.value);
          if (viewer.artifactId !== transaction.artifactId || viewer.expiresAt <= Date.now()) throw new Error('Invalid publication viewer');
          const headers = new Headers({ ...privateHeaders, location: `${publishOrigin}/a/${encodeURIComponent(viewer.artifactId)}` });
          headers.append('set-cookie', setCookie(transactionName, '', 0));
          headers.append('set-cookie', setCookie(cookieName(viewer.artifactId), await encrypt({ purpose: 'viewer', viewer }, viewer.expiresAt), viewer.expiresAt));
          return new Response(null, { status: 303, headers });
        } catch (error) {
          if (error instanceof Error && error.message === 'Publication backend unavailable') throw error;
          return new Response('El enlace de acceso ha vencido. Abre de nuevo la publicación.', { status: 403, headers: { ...privateHeaders, ...(transactionName ? { 'set-cookie': setCookie(transactionName, '', 0) } : {}) } });
        }
      }
      const preview = url.pathname.startsWith('/p/');
      const routeHeaders = preview ? previewHeaders : privateHeaders;
      const route = (preview ? previewRoute : publicationRoute).exec(url.pathname);
      const view = parseView(url.search, route);
      if (!route || !view) return new Response('No encontrado', { status: 404, headers: routeHeaders });
      let artifactId: string, revisionId: string | undefined, path: string | undefined;
      try {
        ({ artifactId, revisionId } = readByIdSchema.parse({ artifactId: decodeURIComponent(route[1]!), ...(route[2] ? { revisionId: decodeURIComponent(route[2]) } : {}) }));
        path = route[4] ? decodeURIComponent(route[4]) : undefined;
      } catch { return unavailable(); }
      const contentRequest = route[3] === 'content';
      const viewer = preview ? await admitPreview(request, artifactId, revisionId!) : await admit(request, artifactId);
      if (!viewer) return preview || path || contentRequest ? new Response('Acceso denegado', { status: 401, headers: routeHeaders }) : await begin(artifactId);
      // A publication read always targets the current publication, so its denial means lost access, never a republished revision. A preview denial can also mean that a shared user's revision is no longer published.
      const result = await backend(preview ? 'preview/read' : 'read', preview ? { viewer } : { viewer, artifactId });
      if ('denied' in result) return new Response(preview ? 'Tu sesión o esta revisión ya no están disponibles.' : 'Tu sesión o esta publicación ya no están disponibles.', { status: 403, headers: { ...routeHeaders, 'set-cookie': setCookie((preview ? previewCookie : cookieName)(artifactId), '', 0) } });
      const artifact = publishedReadSchema.parse(result.value);
      const served = preview ? artifact.revision.id === revisionId : !!artifact.publication && artifact.revision.id === artifact.publication.revisionId;
      if (artifact.artifactId !== artifactId || ('ownerId' in artifact && artifact.ownerId !== viewer.userId) || !served) throw new Error('Invalid published artifact');
      if (revisionId && artifact.revision.id !== revisionId) return new Response('Esta versión ya no está publicada. Abre de nuevo la publicación.', { status: 404, headers: routeHeaders });
      if (path) {
        const file = artifact.revision.snapshot.files.find((candidate) => candidate.path === path);
        return file ? attachmentResponse(file) : new Response('Archivo no encontrado', { status: 404, headers: routeHeaders });
      }
      if (view === 'source' && artifact.revision.snapshot.content.kind !== 'markdown') return new Response('No encontrado', { status: 404, headers: routeHeaders });
      const interactive = supportsInteractiveHtml(request.headers.get('user-agent'));
      const headers = { ...routeHeaders, 'content-type': 'text/html; charset=utf-8', 'x-dns-prefetch-control': 'off', vary: 'User-Agent' };
      const viewQuery = (target: ContentView) => target === 'source' ? '?view=source' : '';
      if (contentRequest) {
        if (request.headers.get('sec-fetch-dest') !== 'iframe') return new Response('El contenido solo está disponible dentro de su publicación.', { status: 403, headers: routeHeaders });
        const content = publicationContent(artifact.revision.snapshot, interactive, view);
        // An empty connection allowlist also blocks link navigations, so content that follows its links omits it. That content runs no script but a page's enhancement, whose policy keeps connect-src 'none'.
        const connections: Record<string, string> = content.navigates ? {} : { 'connection-allowlist': '()' };
        return new Response(content.document, { headers: { ...headers, 'content-security-policy': content.policy, ...connections } });
      }
      const revisionPath = `/${preview ? 'p' : 'a'}/${encodeURIComponent(artifactId)}/r/${encodeURIComponent(artifact.revision.id)}`;
      if (preview) return new Response(previewPage(artifact.revision.snapshot, `${revisionPath}/content${viewQuery(view)}`, interactive, view), { headers: { ...headers, 'content-security-policy': documentPolicy } });
      return new Response(publicationDocument(artifact, {
        library: libraryUrl,
        project: (name) => {
          const target = new URL(libraryUrl);
          target.searchParams.set('project', name);
          return target.href;
        },
        content: `${revisionPath}/content${viewQuery(view)}`,
        attachment: (file) => `${revisionPath}/files/${file.split('/').map(encodeURIComponent).join('/')}`,
        view: (target) => `/a/${encodeURIComponent(artifactId)}${viewQuery(target)}`,
      }, interactive, view), { headers: { ...headers, 'content-security-policy': documentPolicy } });
    } catch (error) {
      reportError(error);
      return unavailable();
    }
  };
}
