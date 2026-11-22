import type { CompactArtifactRead, HistoryInput, RevisionSummary, SummaryHistoryResult } from '@yargote/artifacts-client';
import type { Page } from './pages.ts';

// One cached read, so offline shows the header and the history seen together. artifact.publication keeps the version that publishing sends back as the expected one.
export type Detail = { artifact: CompactArtifactRead; history: Page<RevisionSummary> };

const historyLimit = 10;

// Pages carry string cursors; the history pages by the sequence of the oldest revision loaded.
export function historyQuery(artifactId: string, cursor?: string): HistoryInput & { response: 'summary' } {
  const query = { artifactId, response: 'summary' as const, limit: historyLimit };
  return cursor === undefined ? query : { ...query, beforeSequence: Number(cursor) };
}

export const historyPage = (result: SummaryHistoryResult): Page<RevisionSummary> => ({
  items: result.items,
  nextCursor: result.nextBeforeSequence === null ? null : String(result.nextBeforeSequence),
});

export function revisionMarks(revisionId: string, artifact: Pick<CompactArtifactRead, 'headRevisionId' | 'publication'>): string[] {
  return [
    ...(artifact.publication?.revisionId === revisionId ? ['Publicada'] : []),
    ...(artifact.headRevisionId === revisionId ? ['Más reciente'] : []),
  ];
}

export const artifactParam = (value: string | string[] | undefined): string => (Array.isArray(value) ? value[0] : value) ?? '';
