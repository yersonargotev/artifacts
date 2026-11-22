import type { ClientError } from './screen.ts';

export type Page<T> = { items: readonly T[]; nextCursor: string | null };

// What lies past the loaded items: another page to request, a request in flight, a failed request to retry, or nothing.
export type Tail =
  | { kind: 'more'; cursor: string }
  | { kind: 'loading'; cursor: string }
  | { kind: 'failed'; cursor: string; error: ClientError }
  | { kind: 'end' };

export type Pages<T> = { items: readonly T[]; tail: Tail };

export type PagesEvent<T> =
  | { kind: 'requested' }
  | { kind: 'loaded'; cursor: string; page: Page<T> }
  | { kind: 'failed'; cursor: string; error: ClientError };

const tailOf = (nextCursor: string | null): Tail => nextCursor === null ? { kind: 'end' } : { kind: 'more', cursor: nextCursor };

export const firstPage = <T>(page: Page<T>): Pages<T> => ({ items: page.items, tail: tailOf(page.nextCursor) });

export function nextPages<T>(pages: Pages<T>, event: PagesEvent<T>): Pages<T> {
  const { tail } = pages;
  switch (event.kind) {
    case 'requested': return tail.kind === 'more' || tail.kind === 'failed' ? { ...pages, tail: { kind: 'loading', cursor: tail.cursor } } : pages;
    case 'loaded': return tail.kind === 'loading' && tail.cursor === event.cursor ? { items: [...pages.items, ...event.page.items], tail: tailOf(event.page.nextCursor) } : pages;
    case 'failed': return tail.kind === 'loading' && tail.cursor === event.cursor ? { ...pages, tail: { kind: 'failed', cursor: event.cursor, error: event.error } } : pages;
  }
}
