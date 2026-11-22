import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReadKey } from './cache.ts';
import { failure, next, type ReadEvent, type Screen } from './screen.ts';
import { endSession, lastSeen, remember } from './session.ts';

export type Read<T> = { screen: Screen<T>; refresh: () => Promise<void> };

export function useRead<T>(key: ReadKey, fetcher: () => Promise<T>): Read<T> {
  const id = JSON.stringify(key);
  const [state, setState] = useState<{ id: string; screen: Screen<T> }>({ id, screen: { kind: 'loading' } });
  const latest = useRef({ key, fetcher, call: 0 });
  latest.current.key = key;
  latest.current.fetcher = fetcher;

  const load = useCallback(async (fromCache: boolean) => {
    const call = ++latest.current.call;
    const { key, fetcher } = latest.current;
    const current = () => call === latest.current.call;
    const keep = remember();
    const dispatch = (event: ReadEvent<T>) => {
      if (current()) setState((previous) => ({ id, screen: next(previous.id === id ? previous.screen : { kind: 'loading' }, event) }));
    };
    const cached = fromCache ? await lastSeen.get<T>(key) : undefined;
    dispatch(cached ? { kind: 'started', cached } : { kind: 'started' });
    try {
      const data = await fetcher();
      const fetchedAt = Date.now();
      await keep(key, { data, fetchedAt });
      dispatch({ kind: 'succeeded', data, fetchedAt });
    } catch (error) {
      const event = failure(error);
      if (event.kind === 'unauthorized') await endSession(event.notice);
      dispatch(event);
    }
  }, [id]);

  useEffect(() => { void load(true); }, [load]);
  const refresh = useCallback(() => load(false), [load]);
  return { screen: state.id === id ? state.screen : { kind: 'loading' }, refresh };
}
