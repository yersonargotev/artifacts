import type { ArtifactHttpClient, CompactArtifactRead, HttpError, PublishInput } from '@yargote/artifacts-client';
import { unreachable } from './screen.ts';

export type Publication = Awaited<ReturnType<ArtifactHttpClient['publish']>>;

// The request ID is fixed when the owner asks to publish, so every retry of that intent replays the same receipt instead of publishing again.
export type PublishIntent = { input: PublishInput; sequence: number };
export type PublishFailure = 'offline' | 'conflict' | 'rejected';

// A cancelled failure keeps its intent as `unsettled`: the server may have published it, so asking again for the same revision and version replays its receipt instead of conflicting with it.
export type Publish =
  | { kind: 'idle'; unsettled?: PublishIntent }
  | { kind: 'confirming'; intent: PublishIntent; unsettled?: PublishIntent }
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

/** The reader's facts with the publication this reader just made, until a read brings a newer one, so the header and Publicar do not offer the revision it just published. */
export function afterPublish<T extends { artifactId: string; publication: { revisionId: string; version: number; url: string } | null }>(publishable: T, state: Publish): T {
  if (state.kind !== 'done' || state.publication.artifactId !== publishable.artifactId || state.publication.version <= (publishable.publication?.version ?? 0)) return publishable;
  const { revisionId, version, url } = state.publication;
  return { ...publishable, publication: { revisionId, version, url } };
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

const sameIntent = (a: PublishIntent, b: PublishIntent) => a.input.artifactId === b.input.artifactId && a.input.revisionId === b.input.revisionId && a.input.expectedPublicationVersion === b.input.expectedPublicationVersion;

// A conflict means the intent was built from a publication that no longer exists, so it cannot be retried; the owner asks again once the reader has read the artifact again.
export function nextPublish(state: Publish, event: PublishEvent): Publish {
  switch (event.kind) {
    case 'asked': {
      if (state.kind === 'idle' && state.unsettled) return { kind: 'confirming', intent: sameIntent(state.unsettled, event.intent) ? state.unsettled : event.intent, unsettled: state.unsettled };
      return state.kind === 'idle' || state.kind === 'done' || (state.kind === 'failed' && state.reason === 'conflict') ? { kind: 'confirming', intent: event.intent } : state;
    }
    case 'cancelled':
      if (state.kind === 'confirming') return state.unsettled ? { kind: 'idle', unsettled: state.unsettled } : { kind: 'idle' };
      return state.kind === 'failed' && state.reason !== 'conflict' ? { kind: 'idle', unsettled: state.intent } : state;
    case 'confirmed': return state.kind === 'confirming' ? { kind: 'sending', intent: state.intent } : state;
    case 'retried': return state.kind === 'failed' && state.reason !== 'conflict' ? { kind: 'sending', intent: state.intent } : state;
    case 'published': return state.kind === 'sending' ? { kind: 'done', publication: event.publication, sequence: state.intent.sequence } : state;
    case 'failed': return state.kind === 'sending' ? { kind: 'failed', reason: publishFailure(event.error), error: event.error, intent: state.intent } : state;
  }
}
