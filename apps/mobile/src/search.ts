import type { SearchHit } from '@yargote/artifacts-contracts';
import type { Page } from './pages.ts';
import { unreachable, type ClientError } from './screen.ts';

// Results past the first page belong to usePages, so this state holds only the query and its first page.
export type Search =
  | { kind: 'idle' }
  | { kind: 'searching'; query: string }
  | { kind: 'results'; query: string; page: Page<SearchHit> }
  | { kind: 'failed'; query: string; error: ClientError };

export type SearchEvent =
  | { kind: 'started'; query: string }
  | { kind: 'loaded'; query: string; page: Page<SearchHit> }
  | { kind: 'failed'; query: string; error: ClientError };

export const idle: Search = { kind: 'idle' };

export const debounceMs = 300;

const maxQuery = 256;

// A deep link can carry any text, so the query is trimmed and cut to what the API accepts instead of failing.
export function queryParam(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] ?? '' : value ?? '').trim().slice(0, maxQuery).trim();
}

export function nextSearch(previous: Search, event: SearchEvent): Search {
  if (event.kind === 'started') return event.query === '' ? idle : { kind: 'searching', query: event.query };
  if (previous.kind !== 'searching' || previous.query !== event.query) return previous;
  return event.kind === 'loaded' ? { kind: 'results', query: event.query, page: event.page } : { kind: 'failed', query: event.query, error: event.error };
}

export type SnippetPart = { text: string; match: boolean };

// The store marks each match with ** on both sides (SQLite FTS5 snippet()), so the parts alternate between context and match.
export function snippetParts(snippet: string): SnippetPart[] {
  return snippet.replace(/\s+/g, ' ').split('**').map((text, index) => ({ text, match: index % 2 === 1 })).filter((part) => part.text !== '');
}

export function searchFailure(error: ClientError): string {
  return unreachable(error) ? 'Sin conexión. Conéctate para buscar en tus artefactos.' : `No se pudo buscar: ${error.message}`;
}

export function moreFailure(error: ClientError): string {
  return unreachable(error) ? 'Sin conexión. No se pudieron cargar más resultados.' : `No se pudieron cargar más resultados: ${error.message}`;
}
