import { z } from 'zod';
import type { artifactRevision } from '@artifacts/db/schema';
import { applyEdits, ArtifactError, leanSnapshotSchema, snapshotBytes, snapshotSchema, type EditChange, type LeanSnapshot, type Revision, type Snapshot } from '@yargote/artifacts-contracts';
import { elideDataUris } from '@yargote/artifacts-contracts/lean';

export function revision(row: typeof artifactRevision.$inferSelect): Revision {
  return { id: row.id, parentRevisionId: row.parentRevisionId, sequence: row.sequence, authorUserId: row.authorUserId, authorClientId: row.authorClientId, createdAt: row.createdAt.toISOString(), sha256: row.sha256, snapshot: snapshotSchema.parse(JSON.parse(row.snapshot)) };
}

export const revisionMetadata = (snapshot: Snapshot) => ({ title: snapshot.metadata.title, description: snapshot.metadata.description, kind: snapshot.content.kind, bytes: snapshotBytes(snapshot) });

// Edits apply to the text a lean read shows, so an old or new may carry the markers the agent saw; the caller restores them against the head.
export function editSnapshot(snapshot: Snapshot, change: EditChange, index?: number): LeanSnapshot {
  const at = index === undefined ? {} : { index };
  const edited = applyEdits(elideDataUris(snapshot.content.text), change.edits);
  if (!edited.ok) throw new ArtifactError('edit_mismatch', `Edit ${edited.index} matched ${edited.count === 0 ? 'nothing' : `${edited.count} times; add context to old or set all`}`, { ...at, editIndex: edited.index, reason: edited.reason, count: edited.count });
  const { direction, ...content } = snapshot.content;
  const look = change.theme ? { theme: change.theme } : direction ? { direction } : {};
  const next = leanSnapshotSchema.safeParse({ metadata: { ...snapshot.metadata, ...change.metadata }, content: { ...content, text: edited.text, ...look }, files: snapshot.files });
  if (!next.success) throw new z.ZodError(next.error.issues.map((issue) => ({ ...issue, path: [...(index === undefined ? [] : ['operations', index]), ...issue.path] })));
  return next.data;
}
