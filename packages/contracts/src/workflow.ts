import { decodeFile, parseCanvas, type ArtifactRead, type LeanSnapshot, type Revision, type Snapshot, type responseModes } from './index.ts';
import { utf8Bytes } from './bytes.ts';
import { elideDataUris } from './lean.ts';
import { canonicalJson, sha256, sha256Hex } from './serialization.ts';

export type { UpdateInput } from './index.ts';

export type AttachmentSummary = {
  path: string;
  mediaType: string;
  encoding: 'utf8' | 'base64';
  decodedBytes: number;
  sha256: string;
};

export type RevisionSummary = Omit<Revision, 'snapshot'> & {
  metadata: Pick<Snapshot['metadata'], 'title' | 'description'>;
  content: { kind: Snapshot['content']['kind']; utf8Bytes: number };
  files: AttachmentSummary[];
};

export type CompactArtifactRead = Omit<ArtifactRead, 'revision'> & { revision: RevisionSummary };
export type LeanRevision = Omit<Revision, 'snapshot'> & { snapshot: LeanSnapshot };
export type LeanArtifactRead = Omit<ArtifactRead, 'revision'> & { revision: LeanRevision };
export type HistoryPage<T> = { items: T[]; nextBeforeSequence: number | null };
export type MetadataChange =
  | { field: 'title' | 'description'; before: string; after: string }
  | { field: 'custom'; before?: Snapshot['metadata']['custom']; after?: Snapshot['metadata']['custom'] };
export type AttachmentChange =
  | { path: string; change: 'added'; before: null; after: AttachmentSummary }
  | { path: string; change: 'removed'; before: AttachmentSummary; after: null }
  | { path: string; change: 'changed'; before: AttachmentSummary; after: AttachmentSummary };
export type RevisionComparison = {
  beforeRevisionId: string;
  afterRevisionId: string;
  metadata: MetadataChange[];
  content: { before: Snapshot['content']; after: Snapshot['content']; kindChanged: boolean; textChanged: boolean };
  files: AttachmentChange[];
};

async function summarizeFiles(files: Snapshot['files']): Promise<AttachmentSummary[]> {
  return Promise.all([...files].sort((left, right) => left.path < right.path ? -1 : left.path > right.path ? 1 : 0).map(async ({ path, mediaType, encoding, data }) => {
    const bytes = decodeFile({ encoding, data });
    return { path, mediaType, encoding, decodedBytes: bytes.length, sha256: await sha256(bytes) };
  }));
}

export async function summarizeRevision(revision: Revision): Promise<RevisionSummary> {
  const { snapshot, ...identity } = revision;
  return {
    ...identity,
    metadata: { title: snapshot.metadata.title, description: snapshot.metadata.description },
    content: { kind: snapshot.content.kind, utf8Bytes: utf8Bytes(snapshot.content.text).length },
    files: await summarizeFiles(snapshot.files),
  };
}

export async function compactArtifactRead(document: ArtifactRead): Promise<CompactArtifactRead> {
  const { revision, ...identity } = document;
  return { ...identity, revision: await summarizeRevision(revision) };
}

// Design boards are the content of a design, so they keep their text with markers like content.text. Every other file loses its bytes.
export function leanSnapshot(snapshot: Snapshot): LeanSnapshot {
  const boards = new Set(snapshot.content.kind === 'design' ? parseCanvas(snapshot).boards.map((board) => board.path) : []);
  return {
    metadata: snapshot.metadata,
    content: { kind: snapshot.content.kind, text: elideDataUris(snapshot.content.text) },
    files: snapshot.files.map((file) => {
      if (boards.has(file.path)) return { ...file, data: elideDataUris(file.data) };
      const bytes = decodeFile(file);
      return { path: file.path, mediaType: file.mediaType, encoding: file.encoding, sha256: sha256Hex(bytes), size: bytes.length };
    }),
  };
}

export function leanRevision(revision: Revision): LeanRevision {
  return { ...revision, snapshot: leanSnapshot(revision.snapshot) };
}

export function leanArtifactRead(document: ArtifactRead): LeanArtifactRead {
  return { ...document, revision: leanRevision(document.revision) };
}

export async function artifactResponse(document: ArtifactRead, response: typeof responseModes[number] = 'lean'): Promise<ArtifactRead | LeanArtifactRead | CompactArtifactRead> {
  return response === 'full' ? document : response === 'compact' ? compactArtifactRead(document) : leanArtifactRead(document);
}

export async function historyResponse(page: HistoryPage<Revision>, response: 'lean' | 'full' | 'summary' = 'lean'): Promise<HistoryPage<Revision | LeanRevision | RevisionSummary>> {
  if (response === 'full') return page;
  return { ...page, items: response === 'summary' ? await Promise.all(page.items.map(summarizeRevision)) : page.items.map(leanRevision) };
}

export async function compareRevisions(before: Revision, after: Revision): Promise<RevisionComparison> {
  const metadata: MetadataChange[] = [];
  for (const field of ['title', 'description'] as const) {
    if (before.snapshot.metadata[field] !== after.snapshot.metadata[field]) metadata.push({ field, before: before.snapshot.metadata[field], after: after.snapshot.metadata[field] });
  }
  if (canonicalJson(before.snapshot.metadata.custom) !== canonicalJson(after.snapshot.metadata.custom)) {
    metadata.push({ field: 'custom', before: structuredClone(before.snapshot.metadata.custom), after: structuredClone(after.snapshot.metadata.custom) });
  }
  const [beforeFiles, afterFiles] = await Promise.all([summarizeFiles(before.snapshot.files), summarizeFiles(after.snapshot.files)]);
  const beforeByPath = new Map(beforeFiles.map((file) => [file.path, file]));
  const afterByPath = new Map(afterFiles.map((file) => [file.path, file]));
  const files: AttachmentChange[] = [];
  for (const path of [...new Set([...beforeByPath.keys(), ...afterByPath.keys()])].sort()) {
    const previous = beforeByPath.get(path);
    const next = afterByPath.get(path);
    if (!previous && next) files.push({ path, change: 'added', before: null, after: next });
    else if (previous && !next) files.push({ path, change: 'removed', before: previous, after: null });
    else if (previous && next && (previous.sha256 !== next.sha256 || previous.mediaType !== next.mediaType || previous.encoding !== next.encoding)) files.push({ path, change: 'changed', before: previous, after: next });
  }
  return {
    beforeRevisionId: before.id,
    afterRevisionId: after.id,
    metadata,
    content: {
      before: { ...before.snapshot.content },
      after: { ...after.snapshot.content },
      kindChanged: before.snapshot.content.kind !== after.snapshot.content.kind,
      textChanged: before.snapshot.content.text !== after.snapshot.content.text,
    },
    files,
  };
}
