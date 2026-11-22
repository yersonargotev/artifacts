import { useCallback, useEffect, useRef, useState } from 'react';
import { artifacts } from './api.ts';
import { failure } from './screen.ts';
import { idle, nextSearch, type Search, type SearchEvent } from './search.ts';
import { endSession } from './session.ts';

export const searchLimit = 25;

// Results are not cached: a stale answer to an old query would read as a current one, so offline a search fails instead.
export function useSearch(query: string): { search: Search; retry: () => void } {
  const [search, setSearch] = useState<Search>(idle);
  const latest = useRef(query);
  latest.current = query;

  const run = useCallback((query: string) => {
    const dispatch = (event: SearchEvent) => setSearch((previous) => nextSearch(previous, event));
    dispatch({ kind: 'started', query });
    if (query === '') return;
    void artifacts.search({ query, limit: searchLimit }).then((page) => dispatch({ kind: 'loaded', query, page }), async (error: unknown) => {
      const event = failure(error);
      if (event.kind === 'unauthorized') return endSession(event.notice);
      dispatch({ kind: 'failed', query, error: event.error });
    });
  }, []);

  useEffect(() => run(query), [query, run]);
  const retry = useCallback(() => run(latest.current), [run]);
  return { search, retry };
}
