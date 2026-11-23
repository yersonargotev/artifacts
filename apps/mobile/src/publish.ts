import type { ArtifactHttpClient, CompactArtifactRead, HttpError, PublishInput } from '@yargote/artifacts-client';
import { unreachable } from './screen.ts';

export type Publication = Awaited<ReturnType<ArtifactHttpClient['publish']>>;

// The request ID is fixed when the owner asks to publish, so every retry of that intent replays the same receipt instead of publishing again.
export type PublishIntent = { input: PublishInput; sequence: number };
export type PublishFailure = 'offline' | 'conflict' | 'rejected';

export type Publish =
  | { kind: 'idle' }
  | { kind: 'confirming'; intent: PublishIntent }
  | { kind: 'sending'; intent: PublishIntent }
  | { kind: 'done'; publication: Publication; sequence: number }
  | { kind: 'failed'; reason: PublishFailure; error: HttpError; intent: PublishIntent };

export type PublishEvent =
  | { kind: 'asked'; intent: PublishIntent }
  | { kind: 'cancelled' }
  | { kind: 'confirmed' }
  | { kind: 'retried' }
  | { kind: 'published'; publication: Publication }
  | { kind: 'failed'; error: HttpError };

// An unpublished artifact has publication version 0, which is what the store expects for a first publication.
export function publishIntent(artifact: Pick<CompactArtifactRead, 'artifactId' | 'headRevisionId'> & { publication: { revisionId: string; version: number } | null; revision: { sequence: number } }, requestId: string): PublishIntent | undefined {
  if (artifact.publication?.revisionId === artifact.headRevisionId) return undefined;
  return {
    input: { requestId, artifactId: artifact.artifactId, revisionId: artifact.headRevisionId, expectedPublicationVersion: artifact.publication?.version ?? 0 },
    sequence: artifact.revision.sequence,
  };
}

export function publishFailure(error: HttpError): PublishFailure {
  if (unreachable(error)) return 'offline';
  return error.status === 409 && error.code === 'conflict' ? 'conflict' : 'rejected';
}

// A request starts only on the step into Sending, so a second tap that lands before React re-renders sends nothing.
export function startPublish(state: Publish, event: PublishEvent): { state: Publish; request?: PublishIntent } {
  const updated = nextPublish(state, event);
  return updated.kind === 'sending' && state.kind !== 'sending' ? { state: updated, request: updated.intent } : { state: updated };
}

// A conflict means the intent was built from a publication that no longer exists, so it cannot be retried; the owner asks again once the reader has read the artifact again.
export function nextPublish(state: Publish, event: PublishEvent): Publish {
  switch (event.kind) {
    case 'asked': return state.kind === 'idle' || state.kind === 'done' || (state.kind === 'failed' && state.reason === 'conflict') ? { kind: 'confirming', intent: event.intent } : state;
    case 'cancelled': return state.kind === 'confirming' || (state.kind === 'failed' && state.reason !== 'conflict') ? { kind: 'idle' } : state;
    case 'confirmed': return state.kind === 'confirming' ? { kind: 'sending', intent: state.intent } : state;
    case 'retried': return state.kind === 'failed' && state.reason !== 'conflict' ? { kind: 'sending', intent: state.intent } : state;
    case 'published': return state.kind === 'sending' ? { kind: 'done', publication: event.publication, sequence: state.intent.sequence } : state;
    case 'failed': return state.kind === 'sending' ? { kind: 'failed', reason: publishFailure(event.error), error: event.error, intent: state.intent } : state;
  }
}
