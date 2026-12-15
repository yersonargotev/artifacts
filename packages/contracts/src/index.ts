import { z } from 'zod';
import { base64ByteLength, decodeBase64, utf8Bytes } from './bytes.ts';
import { fileSchema, restoredTextBytes, snapshotFileSchema } from './lean.ts';

const identifier = z.string().min(1).max(128);
const requestId = z.string().min(8).max(128);
export const contentKinds = ['html', 'markdown', 'text', 'design', 'page'] as const;
/** The kinds whose look comes from the platform. Each takes a theme; html, text and design carry their own look. */
export const directedKinds = ['page', 'markdown'] as const;
export type DirectedKind = typeof directedKinds[number];
/** Whether the kind takes a theme. The panel and the publication also use it to frame the rendered view without scripts and with links a reader can follow. */
export const isDirectedKind = (kind: string): kind is DirectedKind => (directedKinds as readonly string[]).includes(kind);
export const grounds = ['white', 'cool', 'warm', 'tinted', 'band'] as const;
export const accents = ['blue', 'indigo', 'violet', 'magenta', 'copper', 'olive', 'teal', 'cyan', 'ink'] as const;
export const typePairings = ['grotesque', 'editorial', 'book', 'technical', 'modern', 'literary', 'elegant', 'plain'] as const;
export const shapes = ['hairline', 'bordered', 'filled', 'soft', 'block'] as const;
export const directionSchema = z.strictObject({ ground: z.enum(grounds), accent: z.enum(accents), type: z.enum(typePairings), shape: z.enum(shapes) })
  .meta({ description: 'The legacy look of a page or Markdown: a ground, an accent, a type pairing and a shape. A revision that stored one keeps it; a write cannot set it.' });
export type Direction = z.infer<typeof directionSchema>;
export const catppuccinAccents = ['rosewater', 'flamingo', 'pink', 'mauve', 'red', 'maroon', 'peach', 'yellow', 'green', 'teal', 'sky', 'sapphire', 'blue', 'lavender'] as const;
/**
 * The named themes of a page or Markdown, each with the accents and shapes it takes and the accent and shape it uses when the theme leaves them out.
 * Catppuccin is the default. The others start from a ground, an accent, a type pairing and a shape of the legacy directions, and take every direction accent.
 */
export const pageThemes = [
  { name: 'catppuccin', accents: catppuccinAccents, shapes, accent: 'blue', shape: 'bordered' },
  { name: 'editorial', accents, shapes, accent: 'copper', shape: 'soft' },
  { name: 'technical', accents, shapes, accent: 'ink', shape: 'hairline' },
  { name: 'modern', accents, shapes, accent: 'teal', shape: 'filled' },
  { name: 'bold', accents, shapes, accent: 'indigo', shape: 'bordered' },
  { name: 'elegant', accents, shapes, accent: 'magenta', shape: 'soft' },
] as const;
export const themeNames = pageThemes.map(({ name }) => name);
type ThemeEntry = typeof pageThemes[number];
// One object per theme, so an invalid accent or shape fails with the values of the theme it names and no other.
const themeVariant = ({ name, accents: themeAccents, shapes: themeShapes }: ThemeEntry) => z.strictObject({
  name: z.literal(name),
  accent: z.enum(themeAccents, { error: `Use an accent: ${themeAccents.join(', ')}` }).optional(),
  shape: z.enum(themeShapes, { error: `Use a shape: ${themeShapes.join(', ')}` }).optional(),
});
export const themeSchema = z.discriminatedUnion('name', pageThemes.map(themeVariant) as [ReturnType<typeof themeVariant>, ...ReturnType<typeof themeVariant>[]], { error: `Use a theme name: ${themeNames.join(', ')}` }).meta({ description: `The look of a page or Markdown: a theme name, and optionally one of its accents and shapes. ${pageThemes.map(({ name, accents, shapes, accent, shape }) => `${name} takes accent ${accents.join('|')} (default ${accent}) and shape ${shapes.join('|')} (default ${shape})`).join('; ')}.` });
export type Theme = z.infer<typeof themeSchema>;
// A write rejects direction by name, so the caller learns that theme replaced it. Its type still admits a direction so that a snapshot read back type-checks as a write; the parse refuses it.
const directionRejected: z.ZodType<Direction> = z.never({ error: 'direction is a legacy read format that a write cannot set; use theme { name, accent?, shape? } instead' });
const noDirection = directionRejected.optional();
const canvasId = z.string().regex(/^[A-Za-z0-9_-]{1,40}$/, 'Use 1 to 40 letters, digits, underscores, or hyphens').refine((id) => id !== '__proto__', 'Use an id other than __proto__');
const boardPath = z.string().regex(/^boards\/[A-Za-z0-9_][A-Za-z0-9_.-]*\.html$/, 'Use a board path such as boards/Home.html');
const coordinate = z.number().min(-1_000_000).max(1_000_000);
const extent = z.number().min(40).max(8000);
const label = z.string().min(1).max(256);

// An oversized count or a bad key aborts before any entry is parsed, so an oversized collection reports one issue.
// Keys are read from the raw object because a zod record skips a __proto__ key without checking it.
function keyed<T extends z.ZodType>(key: z.ZodType<string>, value: T, max: number, noun: string) {
  return z.unknown().superRefine((input, context) => {
    if (typeof input !== 'object' || input === null || Array.isArray(input)) return;
    const keys = Object.keys(input);
    if (keys.length > max) {
      context.addIssue({ code: 'too_big', origin: 'object', maximum: max, inclusive: true, input, continue: false, message: `A canvas holds at most ${max} ${noun}` });
      return;
    }
    for (const name of keys) {
      const result = key.safeParse(name);
      if (!result.success) context.addIssue({ code: 'invalid_key', origin: 'record', issues: result.error.issues, input: name, path: [name], continue: false, message: result.error.issues[0]!.message });
    }
  }).pipe(z.record(z.string(), value));
}

export const canvasIndexSchema = z.strictObject({
  v: z.literal(1),
  boards: keyed(boardPath, z.strictObject({ x: coordinate, y: coordinate, w: extent, h: extent, title: label.optional(), page: canvasId.optional() }), 32, 'boards'),
  order: z.array(z.unknown()).min(1, 'A canvas needs at least one board').max(32, { message: 'A canvas holds at most 32 boards', abort: true }).pipe(z.array(boardPath)),
  notes: keyed(canvasId, z.strictObject({ x: coordinate, y: coordinate, text: z.string(), w: extent.optional(), page: canvasId.optional() }), 200, 'notes').optional(),
  pages: z.array(z.unknown()).max(32, { message: 'A canvas holds at most 32 pages', abort: true }).pipe(z.array(z.strictObject({ id: canvasId, name: label }))).optional(),
}).superRefine((index, context) => {
  const ordered = new Set<string>();
  index.order.forEach((path, position) => {
    if (!Object.hasOwn(index.boards, path)) context.addIssue({ code: 'custom', path: ['order', position], message: `Canvas order names ${path}, which is not a board` });
    else if (ordered.has(path)) context.addIssue({ code: 'custom', path: ['order', position], message: `Canvas order lists ${path} more than once` });
    ordered.add(path);
  });
  for (const path of Object.keys(index.boards)) if (!ordered.has(path)) context.addIssue({ code: 'custom', path: ['order'], message: `Canvas order omits board ${path}` });
  const pages = new Set<string>();
  index.pages?.forEach(({ id }, position) => {
    if (pages.has(id)) context.addIssue({ code: 'custom', path: ['pages', position, 'id'], message: `Canvas page ${id} is declared more than once` });
    pages.add(id);
  });
  for (const [path, board] of Object.entries(index.boards)) if (board.page !== undefined && !pages.has(board.page)) context.addIssue({ code: 'custom', path: ['boards', path, 'page'], message: `Canvas board ${path} names unknown page ${board.page}` });
  for (const [id, note] of Object.entries(index.notes ?? {})) if (note.page !== undefined && !pages.has(note.page)) context.addIssue({ code: 'custom', path: ['notes', id, 'page'], message: `Canvas note ${id} names unknown page ${note.page}` });
});

const customMetadataMaxDepth = 64;

// z.json() recurses once per nesting level, so a deep enough value overflows the stack before z.json() can reject it.
// This walk keeps its own stack and runs first.
function nestsDeeperThan(value: unknown, maxDepth: number): boolean {
  const pending: [unknown, number][] = [[value, 0]];
  while (pending.length) {
    const [item, depth] = pending.pop()!;
    if (typeof item !== 'object' || item === null) continue;
    if (depth === maxDepth) return true;
    for (const child of Object.values(item)) pending.push([child, depth + 1]);
  }
  return false;
}

const customMetadataSchema = z.unknown()
  .refine((value) => !nestsDeeperThan(value, customMetadataMaxDepth), { message: `Custom metadata can nest at most ${customMetadataMaxDepth} levels`, abort: true })
  .pipe(z.json())
  .meta({ description: `Any JSON value, nested at most ${customMetadataMaxDepth} levels of arrays and objects` });

const contentFields = { kind: z.enum(contentKinds), text: z.string().max(1_048_576).refine((text) => text.isWellFormed(), 'Content must contain well-formed Unicode'), theme: themeSchema.optional() };
const snapshotFields = {
  metadata: z.strictObject({ title: z.string().min(1).max(256), description: z.string().max(8192), custom: customMetadataSchema.optional() }),
  content: z.strictObject({ ...contentFields, direction: directionSchema.optional() }),
};
const leanSnapshotObject = z.strictObject({ ...snapshotFields, files: z.array(snapshotFileSchema).max(32) });
export type LeanSnapshot = z.infer<typeof leanSnapshotObject>;

// A lean snapshot counts each marker and elided file at the size of the bytes it stands for, so both forms meet the same limits.
function checkSnapshot(snapshot: LeanSnapshot, context: z.core.$RefinementCtx) {
  const paths = snapshot.files.map((file) => file.path);
  if (paths.some((path, index) => paths.some((other, otherIndex) => index !== otherIndex && (path === other || other.startsWith(`${path}/`))))) context.addIssue({ code: 'custom', path: ['files'], message: 'File paths must be unique and cannot contain another file' });
  const { kind, theme, direction } = snapshot.content;
  if (theme && !isDirectedKind(kind)) context.addIssue({ code: 'custom', path: ['content', 'theme'], message: `A ${kind} carries its own look, so only a page or Markdown takes a theme` });
  if (direction && !isDirectedKind(kind)) context.addIssue({ code: 'custom', path: ['content', 'direction'], message: `A ${kind} carries its own look, so only a page or Markdown takes a direction` });
  if (theme && direction) context.addIssue({ code: 'custom', path: ['content', 'direction'], message: 'A snapshot takes a theme or a direction, not both' });
  const bytes = snapshotBytes(snapshot);
  if (bytes > 1_048_576) context.addIssue({ code: 'custom', message: 'A revision must fit within 1 MiB of decoded content and metadata' });
  // A request body can reach 8 MiB, so the index of an oversized design is not parsed.
  if (snapshot.content.kind !== 'design' || bytes > 1_048_576) return;
  const canvas = readCanvas(snapshot);
  if (!canvas.success) for (const issue of canvas.issues) context.addIssue({ ...issue });
}

export const snapshotSchema = z.strictObject({ ...snapshotFields, files: z.array(fileSchema).max(32) }).superRefine(checkSnapshot);
export const leanSnapshotSchema = leanSnapshotObject.superRefine(checkSnapshot);
/** The snapshot a create, update or batch writes: a lean snapshot whose content sets a theme and never a direction. */
export const writeSnapshotSchema = z.strictObject({ ...snapshotFields, content: z.strictObject({ ...contentFields, direction: noDirection }), files: leanSnapshotObject.shape.files }).superRefine(checkSnapshot);
export type WriteSnapshot = z.input<typeof writeSnapshotSchema>;

export function snapshotBytes(snapshot: LeanSnapshot): number {
  return utf8Bytes(JSON.stringify(snapshot.metadata)).length + restoredTextBytes(snapshot.content.text) + snapshot.files.reduce((total, file) => total + utf8Bytes(file.path).length + utf8Bytes(file.mediaType).length + (!('data' in file) ? file.size : file.encoding === 'utf8' ? restoredTextBytes(file.data) : base64ByteLength(file.data)), 0);
}

export type CanvasIndex = z.infer<typeof canvasIndexSchema>;
export type CanvasBoard = CanvasIndex['boards'][string] & { path: string; html: string };
export type Canvas = { index: CanvasIndex; boards: CanvasBoard[] };

function readCanvas({ content, files }: Pick<LeanSnapshot, 'content' | 'files'>): { success: true; data: Canvas } | { success: false; issues: z.core.$ZodIssue[] } {
  let value: unknown;
  try {
    value = JSON.parse(content.text);
  } catch {
    return { success: false, issues: [{ code: 'custom', path: ['content', 'text'], message: 'Design content must be a canvas index in JSON' }] };
  }
  const index = canvasIndexSchema.safeParse(value);
  if (!index.success) return { success: false, issues: index.error.issues.map((issue) => ({ ...issue, path: ['content', 'text', ...issue.path] })) };
  const positions = new Map(files.map((file, position) => [file.path, position]));
  const boards: CanvasBoard[] = [];
  const issues: z.core.$ZodIssue[] = [];
  for (const path of index.data.order) {
    const position = positions.get(path);
    if (position === undefined) {
      issues.push({ code: 'custom', path: ['content', 'text', 'boards', path], message: `Canvas board ${path} has no matching file` });
      continue;
    }
    const file = files[position]!;
    if (file.mediaType !== 'text/html' || file.encoding !== 'utf8') issues.push({ code: 'custom', path: ['files', position], message: `Canvas board ${path} must be a text/html file with utf8 encoding` });
    else boards.push({ ...index.data.boards[path]!, path, html: 'data' in file ? file.data : '' });
  }
  return issues.length ? { success: false, issues } : { success: true, data: { index: index.data, boards } };
}

export function parseCanvas(snapshot: Pick<Snapshot, 'content' | 'files'>): Canvas {
  if (snapshot.content.kind !== 'design') throw new TypeError('Only a design snapshot has a canvas');
  const canvas = readCanvas(snapshot);
  if (!canvas.success) throw new z.ZodError(canvas.issues);
  return canvas.data;
}

export const projectNameSchema = z.string().normalize('NFC').trim().min(1).max(80).refine((name) => name.isWellFormed() && !/\p{Cc}/u.test(name), 'Use a project name without control characters');
export const responseModes = ['lean', 'full', 'compact'] as const;
const response = z.enum(responseModes).optional();
// The .md check aborts so a file-style name gets the suffix hint instead of the generic pattern message.
export const slugSchema = z.string().min(1).max(160)
  .refine((slug) => !slug.endsWith('.md'), { message: 'Remove the .md suffix: a slug names a page, not a file', abort: true })
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*(\/[a-z0-9]+(-[a-z0-9]+)*)*$/, 'Use lowercase kebab-case segments separated by /, such as concepts/rag');
export const createSchema = z.strictObject({ requestId, snapshot: writeSnapshotSchema, project: projectNameSchema.optional(), slug: slugSchema.optional(), response });
export const readByIdSchema = z.strictObject({ artifactId: identifier, revisionId: identifier.optional(), response });
export const locator = { artifactId: identifier.optional(), project: projectNameSchema.optional(), slug: slugSchema.optional() };
export const locatorRule = [(input: { artifactId?: string; project?: string; slug?: string }) => (input.artifactId === undefined) !== (input.slug === undefined) && (input.project === undefined || input.slug !== undefined), 'Specify exactly one of artifactId or slug; project applies only with slug'] as const;
export const readSchema = z.strictObject({ ...locator, revisionId: identifier.optional(), response }).refine(...locatorRule);
export const updateSchema = z.strictObject({ requestId, artifactId: identifier, expectedRevisionId: identifier, snapshot: writeSnapshotSchema, response });
// Claude Code's Edit tool rejects a replacement that changes nothing, and so does this one.
export const replacementSchema = z.strictObject({
  old: z.string().min(1, 'old must not be empty').max(1_048_576),
  new: z.string().max(1_048_576),
  all: z.boolean().optional(),
}).refine((replacement) => replacement.old !== replacement.new, { path: ['new'], message: 'new must differ from old' });
const editChange = { edits: z.array(replacementSchema).max(100).default([]), metadata: snapshotSchema.shape.metadata.partial().optional(), theme: themeSchema.optional(), direction: noDirection };
export const editChangeSchema = z.strictObject(editChange);
export type EditChange = z.infer<typeof editChangeSchema>;
const editRule = [(input: { edits: unknown[]; metadata?: object; theme?: object }) => input.edits.length > 0 || input.metadata !== undefined || input.theme !== undefined, 'Specify at least one edit, a metadata change or a theme'] as const;
export const editSchema = z.strictObject({ requestId, ...locator, expectedRevisionId: identifier, ...editChange, response }).refine(...locatorRule).refine(...editRule);
export type Replacement = z.infer<typeof replacementSchema>;
export type EditInput = z.input<typeof editSchema>;
export type EditFailure = { index: number; reason: 'not_found' | 'ambiguous'; count: number };

// Each old matches the running text left to right without overlaps, so an earlier replacement can create or remove a later match.
export function applyEdits(text: string, edits: readonly Replacement[]): { ok: true; text: string } | ({ ok: false } & EditFailure) {
  let result = text;
  for (const [index, edit] of edits.entries()) {
    const parts = result.split(edit.old);
    const count = parts.length - 1;
    if (count === 0 || (count > 1 && !edit.all)) return { ok: false, index, reason: count === 0 ? 'not_found' : 'ambiguous', count };
    result = parts.join(edit.new);
  }
  return { ok: true, text: result };
}

export const batchOperationSchema = z.discriminatedUnion('op', [
  z.strictObject({ op: z.literal('create'), snapshot: writeSnapshotSchema, project: createSchema.shape.project, slug: createSchema.shape.slug }),
  z.strictObject({ op: z.literal('update'), ...locator, expectedRevisionId: identifier.optional(), snapshot: writeSnapshotSchema }).refine(...locatorRule),
  z.strictObject({ op: z.literal('edit'), ...locator, expectedRevisionId: identifier.optional(), ...editChange }).refine(...locatorRule).refine(...editRule),
  z.strictObject({ op: z.literal('move'), artifactId: identifier.optional(), from: z.strictObject({ project: projectNameSchema.optional(), slug: slugSchema }).optional(), project: projectNameSchema.nullable().optional(), slug: slugSchema.nullable().optional() })
    .refine((input) => (input.artifactId === undefined) !== (input.from === undefined), 'Specify exactly one of artifactId or from')
    .refine((input) => input.project !== undefined || input.slug !== undefined, 'Specify project, slug, or both; null clears either'),
]);
export const batchCeiling = { bytes: 4_194_304, message: 'A batch must fit within the 4 MiB ceiling of decoded content and metadata across its operations' } as const;
// An edit's snapshot exists only once the server applies it, so the server checks the ceiling again over the snapshots it writes.
export const batchSchema = z.strictObject({ requestId, operations: z.array(batchOperationSchema).min(1).max(25) }).superRefine((batch, context) => {
  if (batch.operations.reduce((total, operation) => total + (operation.op === 'create' || operation.op === 'update' ? snapshotBytes(operation.snapshot) : 0), 0) > batchCeiling.bytes) context.addIssue({ code: 'custom', path: ['operations'], message: batchCeiling.message });
});
export const batchResultSchema = z.strictObject({ results: z.array(z.strictObject({ index: z.number().int().nonnegative(), artifactId: identifier, revisionId: identifier })) });
export type BatchOperation = z.infer<typeof batchOperationSchema>;
export type BatchInput = z.infer<typeof batchSchema>;
export type BatchResult = z.infer<typeof batchResultSchema>;
export const publishSchema = z.strictObject({ requestId, artifactId: identifier, revisionId: identifier, expectedPublicationVersion: z.number().int().nonnegative() });
export const deleteSchema = z.strictObject({ requestId, artifactId: identifier, expectedRevisionId: identifier, expectedPublicationVersion: z.number().int().nonnegative() });
export const deleteResultSchema = z.strictObject({ artifactId: identifier });
export type DeleteInput = z.infer<typeof deleteSchema>;
export type DeleteResult = z.infer<typeof deleteResultSchema>;
export const moveSchema = z.strictObject({ requestId, artifactId: identifier, project: projectNameSchema.nullable().optional(), slug: slugSchema.nullable().optional() })
  .refine((input) => input.project !== undefined || input.slug !== undefined, 'Specify project, slug, or both; null clears either');
export const moveResultSchema = z.strictObject({ artifactId: identifier, project: z.string().nullable() });
export type MoveResult = z.infer<typeof moveResultSchema>;
export const shareSchema = z.strictObject({ requestId, artifactId: identifier, email: z.string().trim().toLowerCase().pipe(z.email().max(254)).meta({ format: 'email', description: 'Email address, trimmed and lowercased; at most 254 characters after trimming' }), notify: z.boolean().optional(), requireNew: z.literal(true).optional() });
export const unshareSchema = z.strictObject({ requestId, artifactId: identifier, shareId: identifier });
export const listSharesSchema = z.strictObject({ artifactId: identifier });
export const shareResultSchema = z.strictObject({ shareId: identifier, artifactId: identifier, kind: z.literal('email'), value: z.email(), createdAt: z.iso.datetime() });
export const notificationSchema = z.union([
  z.strictObject({ status: z.literal('requested') }),
  z.strictObject({ status: z.literal('skipped'), reason: z.literal('disabled') }),
  z.strictObject({ status: z.literal('skipped'), reason: z.literal('rate_limited'), retryAt: z.iso.datetime() }),
]);
export const shareCommandResultSchema = shareResultSchema.extend({ notification: notificationSchema.optional() });
export const unshareResultSchema = z.strictObject({ artifactId: identifier, shareId: identifier });
export type Share = z.infer<typeof shareResultSchema>;
export type ShareResult = z.infer<typeof shareCommandResultSchema>;
export type Notification = z.infer<typeof notificationSchema>;
export type UnshareResult = z.infer<typeof unshareResultSchema>;
export const exportSchema = z.strictObject({ artifactId: identifier, revisionId: identifier });
export const listSchema = z.strictObject({ limit: z.number().int().min(1).max(100).default(25), cursor: z.string().regex(/^\d{1,16}\.[\w-]{1,100}$/, 'Use the nextCursor from a previous list').optional(), project: projectNameSchema.optional() });
export const searchSchema = z.strictObject({
  query: z.string().trim().min(1).max(256),
  project: projectNameSchema.optional(),
  limit: z.number().int().min(1).max(25).default(10),
  cursor: z.string().regex(/^\d{1,6}$/, 'Use the nextCursor from a previous search').optional(),
});
export const searchHitSchema = z.strictObject({ artifactId: identifier, project: z.string().nullable(), slug: z.string().nullable(), title: z.string(), snippet: z.string(), rank: z.number() });
export const searchResultSchema = z.strictObject({ items: z.array(searchHitSchema).max(25), nextCursor: z.string().nullable() });
export type SearchHit = z.infer<typeof searchHitSchema>;
export type SearchResult = z.infer<typeof searchResultSchema>;
export const libraryQuerySchema = z.strictObject({
  q: z.string().trim().max(256).default(''),
  status: z.enum(['all', 'published', 'unpublished', 'pending']).default('all'),
  project: projectNameSchema.optional(),
  unfiled: z.boolean().optional(),
  cursor: z.string().regex(/^(0|[1-9]\d{0,15}):[A-Za-z0-9_-]{1,128}$/, 'Use the nextCursor from a previous library page').optional(),
}).refine((input) => input.project === undefined || input.unfiled !== true, { path: ['unfiled'], message: 'Project and unfiled cannot be combined' });
const libraryTallySchema = z.strictObject({ count: z.number().int().nonnegative(), published: z.number().int().nonnegative(), pending: z.number().int().nonnegative() });
const libraryRevisionSchema = z.strictObject({ revisionId: identifier, sequence: z.number().int().positive(), createdAt: z.iso.datetime() });
export const libraryItemSchema = z.strictObject({
  artifactId: identifier,
  title: z.string(),
  description: z.string(),
  kind: z.enum(contentKinds),
  project: z.string().nullable(),
  slug: z.string().nullable(),
  head: libraryRevisionSchema,
  publication: z.union([
    z.strictObject({ state: z.literal('unpublished') }),
    z.strictObject({ state: z.enum(['published', 'pending']), url: z.url(), version: z.number().int().positive(), revision: libraryRevisionSchema }),
  ]),
});
export const libraryResultSchema = z.strictObject({
  items: z.array(libraryItemSchema).max(25),
  nextCursor: z.string().nullable(),
  counts: z.strictObject({ all: z.number().int().nonnegative(), published: z.number().int().nonnegative(), unpublished: z.number().int().nonnegative(), pending: z.number().int().nonnegative() }),
  total: libraryTallySchema,
  unfiled: libraryTallySchema,
  projects: z.array(libraryTallySchema.extend({ name: z.string(), updatedAt: z.iso.datetime() })),
});
export const historySchema = z.strictObject({ artifactId: identifier, limit: z.number().int().min(1).max(10).default(5), beforeSequence: z.number().int().positive().optional(), response: z.enum(['lean', 'full', 'summary']).optional() });
export const issueGrantSchema = z.strictObject({ artifactId: identifier, state: z.string().min(16).max(256) });
export const consumeGrantSchema = issueGrantSchema.extend({ code: z.string().min(32).max(128) });
export const viewerSchema = z.strictObject({ artifactId: identifier, userId: identifier, sessionId: identifier, expiresAt: z.number().int().positive() });
export const previewSchema = z.strictObject({ artifactId: identifier, revisionId: identifier.optional() });
export const previewGrantSchema = z.strictObject({ url: z.url(), revisionId: identifier, expiresAt: z.iso.datetime() });
export const consumePreviewSchema = z.strictObject({ artifactId: identifier, revisionId: identifier, code: consumeGrantSchema.shape.code });
export const previewViewerSchema = viewerSchema.extend({ revisionId: identifier });

export type Snapshot = z.infer<typeof snapshotSchema>;
export type ReadonlyJsonValue = string | number | boolean | null | { readonly [key: string]: ReadonlyJsonValue } | readonly ReadonlyJsonValue[];
export type UpdateInput = {
  readonly requestId: string;
  readonly artifactId: string;
  readonly expectedRevisionId: string;
  readonly snapshot: {
    readonly metadata: { readonly title: string; readonly description: string; readonly custom?: ReadonlyJsonValue };
    readonly content: Readonly<WriteSnapshot['content']>;
    readonly files: readonly Readonly<LeanSnapshot['files'][number]>[];
  };
  readonly response?: typeof responseModes[number];
};
export type Actor = Readonly<{ userId: string; sessionId: string; clientId: string; scopes: readonly string[] }>;
export type Viewer = z.infer<typeof viewerSchema>;
export type PreviewGrant = z.infer<typeof previewGrantSchema>;
export type PreviewViewer = z.infer<typeof previewViewerSchema>;
export type Publication = z.infer<typeof publicationSchema>;
export type Revision = z.infer<typeof revisionSchema>;
export type ArtifactRead = z.infer<typeof artifactReadSchema>;
export type SharedRead = z.infer<typeof sharedReadSchema>;
export type SharedArtifactSummary = Readonly<z.infer<typeof sharedArtifactSummarySchema>>;
export type ArtifactSummary = { artifactId: string; title: string; headRevisionId: string; createdAt: string; project: string | null; slug: string | null; publication: Publication | null };
export type ProjectSummary = { name: string; artifactCount: number };
export type ArtifactLibraryQuery = z.input<typeof libraryQuerySchema>;
export type ArtifactLibraryPage = z.infer<typeof libraryResultSchema>;
export type Archive = { filename: string; mediaType: 'application/zip'; base64: string; sha256: string };
export type ArtifactErrorCode = 'forbidden' | 'not_found' | 'conflict' | 'edit_mismatch' | 'request_conflict' | 'slug_conflict' | 'invalid_grant' | 'storage_quota' | 'rate_limited' | 'unresolved_elision';
export class ArtifactError extends Error {
  readonly code: ArtifactErrorCode;
  readonly details: Record<string, unknown>;
  constructor(code: ArtifactErrorCode, message: string, details: Record<string, unknown> = {}) {
    super(message);
    this.code = code;
    this.details = details;
  }
}

export function decodeFile(file: { encoding: 'utf8' | 'base64'; data: string }): Uint8Array {
  if (file.encoding === 'utf8') return utf8Bytes(file.data);
  const bytes = decodeBase64(file.data);
  if (!bytes) throw new TypeError('Use canonical padded base64');
  return bytes;
}

export const publicationSchema = z.strictObject({ revisionId: identifier, version: z.number().int().positive(), url: z.url() });
export const revisionSchema = z.strictObject({ id: identifier, parentRevisionId: identifier.nullable(), sequence: z.number().int().positive(), authorUserId: identifier, authorClientId: identifier, createdAt: z.iso.datetime(), sha256: z.string().regex(/^[a-f0-9]{64}$/), snapshot: snapshotSchema });
export const artifactReadSchema = z.strictObject({ artifactId: identifier, ownerId: identifier, headRevisionId: identifier, project: z.string().nullable(), slug: z.string().nullable(), publication: publicationSchema.nullable(), revision: revisionSchema });
export const sharedReadSchema = z.strictObject({ artifactId: identifier, ownerName: z.string().default('Usuario de Artifacts'), publication: publicationSchema, revision: revisionSchema.pick({ id: true, createdAt: true, sha256: true, snapshot: true }) });
export const sharedArtifactSummarySchema = z.strictObject({ artifactId: identifier, title: z.string(), ownerName: z.string(), url: z.url() });
export const publishResultSchema = publicationSchema.extend({ artifactId: identifier });
