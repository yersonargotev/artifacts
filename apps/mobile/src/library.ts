import { projectNameSchema } from '@yargote/artifacts-contracts';

export type PublicationState = 'unpublished' | 'published' | 'pending';

export const publicationLabels: Record<PublicationState, string> = {
  unpublished: 'Sin publicar',
  published: 'Publicado',
  pending: 'Cambios pendientes',
};

export function publicationState(item: { headRevisionId: string; publication: { revisionId: string } | null }): PublicationState {
  if (!item.publication) return 'unpublished';
  return item.publication.revisionId === item.headRevisionId ? 'published' : 'pending';
}

// A deep link can carry any text, so a project name the API would reject shows the whole library instead of an error.
export function projectParam(value: string | string[] | undefined): string | undefined {
  const parsed = projectNameSchema.safeParse(Array.isArray(value) ? value[0] : value);
  return parsed.success ? parsed.data : undefined;
}
