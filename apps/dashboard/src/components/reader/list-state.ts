import type { LibraryPage, Workspace } from '@artifacts/artifacts/panel/model';

/** Why the reading list has no rows. The first case that holds wins, in the order listed. */
export type EmptyList =
  | { readonly kind: 'continued' }
  | { readonly kind: 'filtered' }
  | { readonly kind: 'noArtifacts' }
  | { readonly kind: 'emptyProject'; readonly project: string }
  | { readonly kind: 'empty' };

export function emptyList(page: LibraryPage, workspace: Workspace): EmptyList | undefined {
  if (page.cards.length) return undefined;
  if (page.continued) return { kind: 'continued' };
  if (page.q || page.status !== 'all') return { kind: 'filtered' };
  if (workspace.total.count === 0) return { kind: 'noArtifacts' };
  if (page.scope.kind === 'project') return { kind: 'emptyProject', project: page.scope.project.name };
  if (page.scope.kind === 'vanishedProject') return { kind: 'emptyProject', project: page.scope.name };
  return { kind: 'empty' };
}
