import { isDirectedKind } from '@yargote/artifacts-contracts';
import { markdownPreviewSandbox, pageFrame, supportsInteractiveHtml } from '../../publication/src/document.ts';
import type { ArtifactDetail, ClientRef, ContentKind, RevisionRef, LibraryPage, LibraryQuery, LibrarySort, ScopeRequest, SortDirection } from '@artifacts/artifacts/panel/model';
import { scopeRequestOf } from './urls.ts';

export type NavLocation =
  | { readonly kind: 'artifact'; readonly project: string | null }
  | { readonly kind: 'read'; readonly scope: ScopeRequest }
  | { readonly kind: 'task' };

export const workspaceQuery: LibraryQuery = { scope: { kind: 'all' }, status: 'all', q: '' };

export function scopeOf(location: NavLocation): ScopeRequest {
  if (location.kind === 'read') return location.scope;
  if (location.kind === 'artifact') return location.project === null ? { kind: 'unfiled' } : { kind: 'project', name: location.project };
  return { kind: 'all' };
}

export function searchFor(page: LibraryPage): LibraryQuery {
  return { scope: scopeRequestOf(page.scope), status: page.status, q: page.q, sort: page.sort, direction: page.direction };
}

export function shellQuote(value: string): string {
  return "'" + value.replaceAll("'", "'\\''") + "'";
}

export function createCommand(project: string): string {
  return 'artifacts create --snapshot snapshot.json --project ' + shellQuote(project);
}

export const sortLabels: Readonly<Record<LibrarySort, Readonly<Record<SortDirection, string>>>> = {
  updated: { desc: 'Más recientes primero', asc: 'Más antiguos primero' },
  title: { asc: 'Título A–Z', desc: 'Título Z–A' },
  state: { asc: 'Cambios pendientes primero', desc: 'Publicados primero' },
  revision: { desc: 'Más revisiones primero', asc: 'Menos revisiones primero' },
};

export const clientLabel = (client: ClientRef) => client.name ?? client.clientId;
export const absoluteTime = (at: Date) => `${at.toLocaleString('es', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' })} UTC`;
export const previewSandbox = (kind: ContentKind, userAgent: string | null) => kind === 'page' ? pageFrame(supportsInteractiveHtml(userAgent)).sandbox : isDirectedKind(kind) ? markdownPreviewSandbox : 'allow-scripts';
export const contentLabels = { html: 'HTML', markdown: 'Markdown', text: 'Texto', design: 'Diseño', page: 'Página' } as const;
export const publicationStates = {
  unpublished: { label: 'Sin publicar' },
  published: { label: 'Publicado' },
  pending: { label: 'Cambios pendientes' },
} as const;
export const statusTabs = [
  { value: 'all', label: 'Todos' },
  { value: 'published', label: 'Publicados' },
  { value: 'unpublished', label: 'Sin publicar' },
  { value: 'pending', label: 'Cambios pendientes', short: 'Pendientes' },
] as const;

export function relativeTime(at: Date, now: Date): string {
  const minutes = Math.round((at.getTime() - now.getTime()) / 60_000);
  const formatter = new Intl.RelativeTimeFormat('es', { numeric: 'auto' });
  if (Math.abs(minutes) < 60) return formatter.format(minutes, 'minute');
  if (Math.abs(minutes) < 1_440) return formatter.format(Math.round(minutes / 60), 'hour');
  return formatter.format(Math.round(minutes / 1_440), 'day');
}

export function revisionLabel(ref: RevisionRef, detail: ArtifactDetail): string {
  return `Revisión ${ref.sequence}${ref.revisionId === detail.publication?.revision.revisionId ? ' · publicada' : ''}${ref.revisionId === detail.head.revisionId ? ' · más reciente' : ''}`;
}

export function retainedMarkers(detail: ArtifactDetail) {
  return { 'data-artifact-id': detail.artifactId, 'data-revision-id': detail.selected.revision.id, 'data-revision-sha256': detail.selected.revision.sha256, 'data-publication-version': String(detail.publication?.version ?? 0) };
}
