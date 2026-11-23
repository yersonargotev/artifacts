import type { CompactArtifactRead, SharedWithMeResult } from '@yargote/artifacts-client';
import type { Page, Tail } from './pages.ts';
import type { LibraryItem, Section } from './reading-list.ts';
import { failure } from './screen.ts';

export type SharedItem = SharedWithMeResult['items'][number];

/** The owner reads a library row and may act on it. A shared user reads what the owner published and may only read it. */
export type ReaderRow = { access: 'owner'; item: LibraryItem } | { access: 'shared'; item: SharedItem };

/** A read after a publish attempt replaces the facts a library row carries. */
export type Publishable = Pick<CompactArtifactRead, 'artifactId' | 'headRevisionId' | 'publication'> & { revision: { sequence: number; createdAt: string } };

export function publishableOf(item: LibraryItem): Publishable {
  const { artifactId, head, publication } = item;
  return {
    artifactId,
    headRevisionId: head.revisionId,
    revision: { sequence: head.sequence, createdAt: head.createdAt },
    publication: publication.state === 'unpublished' ? null : { revisionId: publication.revision.revisionId, version: publication.version, url: publication.url },
  };
}

/** The document, the header and Publicar name this one revision: the row's head, until a read after a publish attempt replaces it. The server's head may be newer. */
export const previewOf = ({ artifactId, headRevisionId }: Publishable) => ({ artifactId, revisionId: headRevisionId });

/** The store grants a shared user only the published revision, so the request names none and the store picks it. */
export const sharedPreviewOf = ({ artifactId }: SharedItem) => ({ artifactId });

export const readingOrder = (sections: readonly Section[]): LibraryItem[] => sections.flatMap((section) => section.data);

/** The reader opens on a copy of the loaded rows and loads the next pages itself, so a list load that lands while it is open cannot move the artifact on screen. */
const owned = (items: readonly LibraryItem[]) => items.map((item): ReaderRow => ({ access: 'owner', item }));

export const readerRows = (items: readonly LibraryItem[], tail: Tail): Page<ReaderRow> => ({ items: owned(items), nextCursor: tail.kind === 'end' ? null : tail.cursor });

export const readingPage = (page: Page<Section>): Page<ReaderRow> => ({ items: owned(readingOrder(page.items)), nextCursor: page.nextCursor });

/** The shared-with-me list arrives whole, so the reader never asks for another page. */
export const sharedRows = (items: readonly SharedItem[]): Page<ReaderRow> => ({ items: items.map((item): ReaderRow => ({ access: 'shared', item })), nextCursor: null });

export type ReaderPage = { kind: 'artifact'; row: ReaderRow } | { kind: 'tail'; tail: Exclude<Tail, { kind: 'end' }> };

/** While more rows may follow, the pager ends with a page that loads them, so a swipe crosses page boundaries. */
export function readerPages(rows: readonly ReaderRow[], tail: Tail): ReaderPage[] {
  const pages = rows.map((row): ReaderPage => ({ kind: 'artifact', row }));
  return tail.kind === 'end' ? pages : [...pages, { kind: 'tail', tail }];
}

export const positionText = (index: number, total: number, loaded: number) => `${index + 1} de ${Math.max(total, loaded)}`;

export const wantsMore = (index: number, loaded: number, tail: Tail) => tail.kind === 'more' && index >= loaded - 2;

export type Navigation = 'load' | 'browser' | 'refuse';

const blankFrames = new Set(['about:blank', 'about:srcdoc']);

// React Native's URL parses with regular expressions, so the origin is compared as text: only the origin followed by a path, query or fragment matches.
const onOrigin = (url: string, origin: string) => url === origin || ['/', '?', '#'].some((next) => url.startsWith(origin + next));

export const webUrl = (url: string) => /^https?:\/\//i.test(url);

// Another scheme would hand untrusted content a way to launch other apps. Android's event carries neither the frame nor the navigation type, so it refuses every off-origin move.
export function navigationOf(request: { url: string; isTopFrame?: boolean; navigationType?: string }, origin: string): Navigation {
  if (onOrigin(request.url, origin) || blankFrames.has(request.url)) return 'load';
  return webUrl(request.url) && (request.isTopFrame || request.navigationType === 'click') ? 'browser' : 'refuse';
}

export type DocumentFailure = 'offline' | 'rejected';
type Failed = { kind: 'failed'; reason: DocumentFailure; message: string };

/** Each attempt asks for a new grant, because a grant redeems once. */
export type DocumentLoad =
  | { kind: 'granting'; attempt: number }
  | { kind: 'loading'; attempt: number; url: string }
  | { kind: 'shown'; attempt: number; url: string }
  | (Failed & { attempt: number });

export type DocumentEvent =
  | { kind: 'retried' }
  | { kind: 'granted'; attempt: number; url: string }
  | { kind: 'loaded'; attempt: number }
  | (Failed & { attempt: number });

export const opening: DocumentLoad = { kind: 'granting', attempt: 1 };

export function nextDocument(state: DocumentLoad, event: DocumentEvent): DocumentLoad {
  if (event.kind === 'retried') return { kind: 'granting', attempt: state.attempt + 1 };
  if (event.attempt !== state.attempt) return state;
  switch (event.kind) {
    case 'granted': return state.kind === 'granting' ? { kind: 'loading', attempt: event.attempt, url: event.url } : state;
    case 'loaded': return state.kind === 'loading' ? { kind: 'shown', attempt: event.attempt, url: state.url } : state;
    case 'failed': return state.kind === 'failed' ? state : event;
  }
}

export function grantEvent(attempt: number, url: string, origin: string): DocumentEvent {
  return onOrigin(url, origin) ? { kind: 'granted', attempt, url } : { kind: 'failed', attempt, reason: 'rejected', message: 'la vista previa no viene del sitio de publicaciones.' };
}

export function grantFailure(error: unknown): Failed | { kind: 'unauthorized'; notice?: string } {
  const read = failure(error);
  if (read.kind === 'unauthorized') return read;
  return { kind: 'failed', reason: read.kind === 'unreachable' ? 'offline' : 'rejected', message: read.error.message };
}

const nsUrlError = { notConnectedToInternet: -1009, cannotConnectToHost: -1004, timedOut: -1001, networkConnectionLost: -1005, dataNotAllowed: -1020 };
const androidWebViewError = { hostLookup: -2, connect: -6, timeout: -8 };
const offlineCodes = { ios: new Set(Object.values(nsUrlError)), android: new Set(Object.values(androidWebViewError)) };

/** Android reports no error domain. */
export function webViewFailure(error: { domain?: string | undefined; code: number; description: string }): Failed {
  const offline = error.domain === undefined ? offlineCodes.android.has(error.code) : error.domain === 'NSURLErrorDomain' && offlineCodes.ios.has(error.code);
  return { kind: 'failed', reason: offline ? 'offline' : 'rejected', message: error.description };
}

export const httpFailure = (statusCode: number): Failed => ({ kind: 'failed', reason: 'rejected', message: `HTTP ${statusCode}` });

export const documentNotice = ({ reason, message }: { reason: DocumentFailure; message: string }) => (reason === 'offline' ? 'Sin conexión. Conéctate para leer este artefacto.' : `No se pudo abrir este artefacto: ${message}`);

const chromeThreshold = 24;

export type Chrome = { shown: boolean; anchor: number };

/** Travel up hides the chrome and travel down shows it. The anchor follows travel that agrees with the chrome, so a reversal flips it from wherever the finger turned. */
export function nextChrome(chrome: Chrome, position: number): Chrome {
  const moved = position - chrome.anchor;
  if (chrome.shown ? moved <= -chromeThreshold : moved >= chromeThreshold) return { shown: !chrome.shown, anchor: position };
  return (chrome.shown ? moved > 0 : moved < 0) ? { shown: chrome.shown, anchor: position } : chrome;
}
