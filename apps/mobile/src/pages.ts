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

type Shown<S, T> = { source: S; pages: Pages<T> };

/**
 * Runs at most one page request at a time for a list whose first page (its source) can be replaced while a request runs.
 * A scroll or retry that lands while a request for an older first page is in flight waits for it, then runs against the list on screen,
 * so a scroll is never dropped and the old answer, which belongs to a list no longer shown, changes nothing.
 * `load` settles with the event for its cursor, or nothing when the caller handled the failure itself.
 */
export function createPageRequests<S, T>({ shown, load, dispatch }: {
  shown: () => Shown<S, T> | undefined;
  load: (cursor: string) => Promise<PagesEvent<T> | undefined>;
  dispatch: (source: S, event: PagesEvent<T>) => void;
}) {
  type Wanted = 'more' | 'failed';
  let inFlight: { source: S } | undefined;
  let waiting: Wanted | undefined;
  const request = (wanted: Wanted) => {
    const current = shown();
    if (!current || current.pages.tail.kind !== wanted) return;
    if (inFlight) {
      if (inFlight.source !== current.source) waiting = wanted;
      return;
    }
    const { source } = current;
    const { cursor } = current.pages.tail;
    inFlight = { source };
    dispatch(source, { kind: 'requested' });
    void load(cursor).then((event) => { if (event) dispatch(source, event); }).finally(() => {
      inFlight = undefined;
      const next = waiting;
      waiting = undefined;
      if (next) request(next);
    });
  };
  return { loadMore: () => request('more'), retry: () => request('failed') };
}

export function nextPages<T>(pages: Pages<T>, event: PagesEvent<T>): Pages<T> {
  const { tail } = pages;
  switch (event.kind) {
    case 'requested': return tail.kind === 'more' || tail.kind === 'failed' ? { ...pages, tail: { kind: 'loading', cursor: tail.cursor } } : pages;
    case 'loaded': return tail.kind === 'loading' && tail.cursor === event.cursor ? { items: [...pages.items, ...event.page.items], tail: tailOf(event.page.nextCursor) } : pages;
    case 'failed': return tail.kind === 'loading' && tail.cursor === event.cursor ? { ...pages, tail: { kind: 'failed', cursor: event.cursor, error: event.error } } : pages;
  }
}
