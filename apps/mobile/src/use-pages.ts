import { useCallback, useMemo, useRef, useState } from 'react';
import { firstPage, nextPages, type Page, type Pages, type PagesEvent } from './pages.ts';
import { failure } from './screen.ts';
import { endSession } from './session.ts';

// The first page comes from useRead, so it is cached and refreshed there. Pages loaded past it live only here and restart from each new first page.
// Scrolling loads only a page not yet tried, so a failed page waits for retry instead of failing again on every layout change.
export function usePages<T>(first: Page<T> | undefined, fetchPage: (cursor: string) => Promise<Page<T>>): { pages: Pages<T> | undefined; loadMore: () => void; retry: () => void } {
  const [state, setState] = useState<{ source?: Page<T>; pages?: Pages<T> }>({});
  const initial = useMemo(() => first && firstPage(first), [first]);
  const pages = state.source === first && state.pages ? state.pages : initial;
  const latest = useRef({ first, pages, fetchPage, inFlight: undefined as string | undefined });
  Object.assign(latest.current, { first, pages, fetchPage });

  const request = useCallback((retrying: boolean) => {
    const { first: source, pages: current, fetchPage: fetch, inFlight } = latest.current;
    if (!source || !current || current.tail.kind !== (retrying ? 'failed' : 'more') || inFlight === current.tail.cursor) return;
    const cursor = current.tail.cursor;
    const dispatch = (event: PagesEvent<T>) => setState((previous) => {
      if (event.kind === 'requested') return { source, pages: nextPages(previous.source === source && previous.pages ? previous.pages : firstPage(source), event) };
      return previous.source === source && previous.pages ? { source, pages: nextPages(previous.pages, event) } : previous;
    });
    latest.current.inFlight = cursor;
    dispatch({ kind: 'requested' });
    void fetch(cursor).then((page) => dispatch({ kind: 'loaded', cursor, page }), async (error: unknown) => {
      const event = failure(error);
      if (event.kind === 'unauthorized') return endSession(event.notice);
      dispatch({ kind: 'failed', cursor, error: event.error });
    }).finally(() => { if (latest.current.inFlight === cursor) latest.current.inFlight = undefined; });
  }, []);

  const loadMore = useCallback(() => request(false), [request]);
  const retry = useCallback(() => request(true), [request]);
  return { pages, loadMore, retry };
}
