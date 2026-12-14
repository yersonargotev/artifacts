import { ArtifactError, decodeFile, snapshotSchema, type LeanSnapshot, type Snapshot } from '@yargote/artifacts-contracts';
import { dataUris, hasMarkers, replaceMarkers } from '@yargote/artifacts-contracts/lean';
import { sha256Hex } from '@yargote/artifacts-contracts/serialization';

type Parent = { id: string; snapshot: Snapshot } | null;

export const isLean = (snapshot: LeanSnapshot) => hasMarkers(snapshot.content.text) || snapshot.files.some((file) => !('data' in file) || (file.encoding === 'utf8' && hasMarkers(file.data)));

export function restoreSnapshot(snapshot: LeanSnapshot, parent: Parent, details: Record<string, unknown> = {}): Snapshot {
  if (!isLean(snapshot)) return snapshotSchema.parse(snapshot);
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
    content: { kind: snapshot.content.kind, text: restore(snapshot.content.text, 'content.text') },
    files: snapshot.files.map((file) => {
      if ('data' in file) return file.encoding === 'utf8' ? { ...file, data: restore(file.data, `files/${file.path}`) } : file;
      const { sha256, size, ...identity } = file;
      const kept = files.get(`${file.encoding}:${sha256}`);
      if (!kept || decodeFile(kept).length !== size) throw new ArtifactError('unresolved_elision', `File ${file.path} names SHA-256 ${sha256} with ${file.encoding} encoding and ${size} bytes, which matches no file in ${source}`, { ...details, path: `files/${file.path}`, sha256 });
      return { ...identity, data: kept.data };
    }),
  });
}
