import { useMemo, useRef, useState } from 'react';
import { createPageRequests, firstPage, nextPages, type Page, type Pages, type PagesEvent } from './pages.ts';
import { failure } from './screen.ts';
import { endSession } from './session.ts';

// The first page comes from useRead, so it is cached and refreshed there. Pages loaded past it live only here and restart from each new first page.
// Scrolling loads only a page not yet tried, so a failed page waits for retry instead of failing again on every layout change.
export function usePages<T>(first: Page<T> | undefined, fetchPage: (cursor: string) => Promise<Page<T>>): { pages: Pages<T> | undefined; loadMore: () => void; retry: () => void } {
  const [state, setState] = useState<{ source?: Page<T>; pages?: Pages<T> }>({});
  const initial = useMemo(() => first && firstPage(first), [first]);
  const pages = state.source === first && state.pages ? state.pages : initial;
  const latest = useRef({ first, pages, fetchPage });
  Object.assign(latest.current, { first, pages, fetchPage });

  const [requests] = useState(() => createPageRequests<Page<T>, T>({
    shown: () => {
      const { first: source, pages: current } = latest.current;
      return source && current ? { source, pages: current } : undefined;
    },
    load: async (cursor) => {
      try {
        return { kind: 'loaded', cursor, page: await latest.current.fetchPage(cursor) };
      } catch (error) {
        const event = failure(error);
        if (event.kind === 'unauthorized') {
          await endSession(event.notice);
          return undefined;
        }
        return { kind: 'failed', cursor, error: event.error };
      }
    },
    dispatch: (source, event: PagesEvent<T>) => setState((previous) => {
      if (event.kind === 'requested') return { source, pages: nextPages(previous.source === source && previous.pages ? previous.pages : firstPage(source), event) };
      return previous.source === source && previous.pages ? { source, pages: nextPages(previous.pages, event) } : previous;
    }),
  }));
  return { pages, ...requests };
}
