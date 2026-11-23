import { HttpError } from '@yargote/artifacts-client';
import { notices, SessionEnded } from './session-state.ts';

export type ClientError = HttpError;
export type Cached<T> = { data: T; fetchedAt: number };

export type Screen<T> =
  | { kind: 'loading'; cached?: Cached<T> }
  | { kind: 'ready'; data: T; fetchedAt: number }
  | { kind: 'offline'; cached: Cached<T> }
  | { kind: 'failed'; error: ClientError; cached?: Cached<T> }
  | { kind: 'signed-out' };

export type ReadEvent<T> =
  | { kind: 'started'; cached?: Cached<T> }
  | { kind: 'succeeded'; data: T; fetchedAt: number }
  | { kind: 'unreachable'; error: ClientError }
  | { kind: 'unauthorized'; notice?: string }
  | { kind: 'rejected'; error: ClientError };

export function cachedOf<T>(screen: Screen<T>): Cached<T> | undefined {
  if (screen.kind === 'ready') return { data: screen.data, fetchedAt: screen.fetchedAt };
  if (screen.kind === 'signed-out') return undefined;
  return screen.cached;
}

export function next<T>(previous: Screen<T>, event: ReadEvent<T>): Screen<T> {
  const cached = (event.kind === 'started' ? event.cached : undefined) ?? cachedOf(previous);
  switch (event.kind) {
    case 'started': return cached ? { kind: 'loading', cached } : { kind: 'loading' };
    case 'succeeded': return { kind: 'ready', data: event.data, fetchedAt: event.fetchedAt };
    case 'unreachable': return cached ? { kind: 'offline', cached } : { kind: 'failed', error: event.error };
    case 'unauthorized': return { kind: 'signed-out' };
    case 'rejected': return cached ? { kind: 'failed', error: event.error, cached } : { kind: 'failed', error: event.error };
  }
}

const seenAt = (fetchedAt: number) => new Date(fetchedAt).toLocaleString('es');

/** What a screen showing its last data says about that data, or nothing when the data is current. */
export function staleNotice<T>(screen: Screen<T>): string | undefined {
  if ((screen.kind !== 'offline' && screen.kind !== 'failed') || !screen.cached) return undefined;
  const stale = `Muestra lo que viste el ${seenAt(screen.cached.fetchedAt)}; puede estar desactualizado.`;
  return screen.kind === 'offline' ? `Sin conexión. ${stale}` : `No se pudo actualizar (${screen.error.message}). ${stale}`;
}

export const unreachable = (error: ClientError) => error.code === 'network_error' || error.code === 'timeout';

export function failure(error: unknown): Exclude<ReadEvent<never>, { kind: 'started' | 'succeeded' }> {
  if (error instanceof SessionEnded) return error.notice === undefined ? { kind: 'unauthorized' } : { kind: 'unauthorized', notice: error.notice };
  if (!(error instanceof HttpError)) return { kind: 'rejected', error: new HttpError(0, 'unexpected_error', error instanceof Error ? error.message : String(error), {}, { cause: error }) };
  if (unreachable(error)) return { kind: 'unreachable', error };
  if (error.status === 401) return { kind: 'unauthorized', notice: notices.expired };
  return { kind: 'rejected', error };
}
