import { z } from 'zod';
import { ArtifactError, decodeFile, isDirectedKind, snapshotSchema, type LeanSnapshot, type Snapshot } from '@yargote/artifacts-contracts';
import { dataUris, hasMarkers, replaceMarkers } from '@yargote/artifacts-contracts/lean';
import { sha256Hex } from '@yargote/artifacts-contracts/serialization';
import { defaultTheme, validatePage } from './page/index.ts';

type Parent = { id: string; snapshot: Snapshot } | null;

export const isLean = (snapshot: LeanSnapshot) => hasMarkers(snapshot.content.text) || snapshot.files.some((file) => !('data' in file) || (file.encoding === 'utf8' && hasMarkers(file.data)));
/** The write takes something from the head: the bytes of its markers and elided files, or the look it omits. */
export const needsHead = (snapshot: LeanSnapshot) => isLean(snapshot) || (isDirectedKind(snapshot.content.kind) && !snapshot.content.theme && !snapshot.content.direction);

/**
 * Every write stores what this returns: the snapshot with the bytes of its markers and elided files restored, the look of a page or Markdown, and, for a page, its markup checked against the page vocabulary.
 * A page or Markdown that omits its theme keeps its head's theme, or the direction its head stored, or nothing when its head had neither, so only an explicit theme alters its look. Without a page or Markdown head to keep one from, it takes the default theme.
 */
export function restoreSnapshot(snapshot: LeanSnapshot, parent: Parent, details: Record<string, unknown> = {}): Snapshot {
  const restored = isLean(snapshot) ? restoreElided(snapshot, parent, details) : snapshotSchema.parse(snapshot);
  const issues = restored.content.kind === 'page' ? validatePage(restored.content.text, restored.files) : [];
  if (issues.length) throw new z.ZodError(issues.map(({ message }) => ({ code: 'custom', path: [...(typeof details.index === 'number' ? ['operations', details.index] : []), 'content', 'text'], message, input: undefined })));
  const { content } = restored;
  if (!isDirectedKind(content.kind) || content.theme || content.direction) return restored;
  const head = parent && isDirectedKind(parent.snapshot.content.kind) ? parent.snapshot.content : undefined;
  const look = !head ? { theme: defaultTheme } : head.theme ? { theme: head.theme } : head.direction ? { direction: head.direction } : {};
  return { ...restored, content: { ...content, ...look } };
}

function restoreElided(snapshot: LeanSnapshot, parent: Parent, details: Record<string, unknown>): Snapshot {
  const source = parent ? `revision ${parent.id}` : 'a create, which has no previous revision';
  const uris = new Map<string, string>();
  const files = new Map<string, Snapshot['files'][number]>();
  for (const text of parent ? [parent.snapshot.content.text, ...parent.snapshot.files.flatMap((file) => file.encoding === 'utf8' ? [file.data] : [])] : []) {
    for (const uri of dataUris(text)) uris.set(sha256Hex(uri), uri);
  }
  for (const file of parent?.snapshot.files ?? []) files.set(`${file.encoding}:${sha256Hex(decodeFile(file))}`, file);
  const restore = (text: string, at: string) => replaceMarkers(text, ({ marker, sha256, size }) => {
    const uri = uris.get(sha256);
    if (uri === undefined || new TextEncoder().encode(uri).length !== size) throw new ArtifactError('unresolved_elision', `Marker ${marker} in ${at} matches no data: URI in ${source}`, { ...details, marker, path: at });
    return uri;
  });
  return snapshotSchema.parse({
    metadata: snapshot.metadata,
    content: { ...snapshot.content, text: restore(snapshot.content.text, 'content.text') },
    files: snapshot.files.map((file) => {
      if ('data' in file) return file.encoding === 'utf8' ? { ...file, data: restore(file.data, `files/${file.path}`) } : file;
      const { sha256, size, ...identity } = file;
      const kept = files.get(`${file.encoding}:${sha256}`);
      if (!kept || decodeFile(kept).length !== size) throw new ArtifactError('unresolved_elision', `File ${file.path} names SHA-256 ${sha256} with ${file.encoding} encoding and ${size} bytes, which matches no file in ${source}`, { ...details, path: `files/${file.path}`, sha256 });
      return { ...identity, data: kept.data };
    }),
  });
}
