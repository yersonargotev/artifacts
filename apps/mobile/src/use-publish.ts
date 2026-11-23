import { useRef, useState } from 'react';
import { artifacts } from './api.ts';
import { nextPublish, publishFailure, startPublish, type Publish, type PublishEvent } from './publish.ts';
import { failure } from './screen.ts';
import { endSession } from './session.ts';

export function usePublish(refresh: () => Promise<void>) {
  const [state, setState] = useState<Publish>({ kind: 'idle' });
  // Two taps can land before React re-renders, so the guard reads the state synchronously.
  const current = useRef(state);
  const dispatch = (event: PublishEvent) => {
    current.current = nextPublish(current.current, event);
    setState(current.current);
  };
  const send = async (event: PublishEvent) => {
    const { state: updated, request } = startPublish(current.current, event);
    current.current = updated;
    setState(updated);
    if (!request) return;
    try {
      dispatch({ kind: 'published', publication: await artifacts.publish(request.input) });
      await refresh();
    } catch (error) {
      const outcome = failure(error);
      if (outcome.kind === 'unauthorized') return endSession(outcome.notice);
      dispatch({ kind: 'failed', error: outcome.error });
      if (publishFailure(outcome.error) === 'conflict') await refresh();
    }
  };
  return { state, dispatch, send };
}
