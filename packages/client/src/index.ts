import { z } from 'zod';
import { artifactReadSchema, batchResultSchema, batchSchema, createSchema, editSchema, exportSchema, historySchema, libraryQuerySchema, libraryResultSchema, listSchema, listSharesSchema, moveResultSchema, moveSchema, previewGrantSchema, previewSchema, publishResultSchema, publishSchema, readSchema, searchResultSchema, searchSchema, shareCommandResultSchema, shareResultSchema, shareSchema, unshareSchema, updateSchema, type ArtifactLibraryPage, type ArtifactLibraryQuery, type ArtifactRead, type BatchResult, type EditInput, type PreviewGrant, type SearchResult, type Share, type ShareResult, type UpdateInput } from '@yargote/artifacts-contracts';
import { compactArtifactReadSchema, historyResultSchema, httpErrorSchema, identitySchema, leanArtifactReadSchema, leanHistoryResultSchema, listResultSchema, projectsResultSchema, restBase, sharedWithMeResultSchema, summaryHistoryResultSchema, type Identity } from '@yargote/artifacts-contracts/http';
import { sha256 } from '@yargote/artifacts-contracts/serialization';
import type { CompactArtifactRead, LeanArtifactRead } from '@yargote/artifacts-contracts/workflow';

export type { ArtifactRead, EditInput, LeanSnapshot, Replacement, Share, SharedArtifactSummary, Snapshot, UpdateInput } from '@yargote/artifacts-contracts';
export type { Identity } from '@yargote/artifacts-contracts/http';
export type { CompactArtifactRead, LeanArtifactRead, LeanRevision, RevisionSummary } from '@yargote/artifacts-contracts/workflow';

export type CreateInput = z.input<typeof createSchema>;
export type BatchInput = z.input<typeof batchSchema>;
export type { BatchResult };
export type ReadInput = z.input<typeof readSchema>;
export type PublishInput = z.input<typeof publishSchema>;
export type ShareInput = z.input<typeof shareSchema>;
export type UnshareInput = z.input<typeof unshareSchema>;
export type ListSharesInput = z.input<typeof listSharesSchema>;
export type ListSharesResult = { items: Share[] };
export type SharedWithMeResult = z.infer<typeof sharedWithMeResultSchema>;
export type ListInput = z.input<typeof listSchema>;
export type PreviewInput = z.input<typeof previewSchema>;
export type { PreviewGrant };
export type SearchInput = z.input<typeof searchSchema>;
export type { SearchResult };
export type LibraryInput = ArtifactLibraryQuery;
export type LibraryResult = ArtifactLibraryPage;
export type MoveInput = z.input<typeof moveSchema>;
export type MoveResult = z.infer<typeof moveResultSchema>;
export type ProjectsResult = z.infer<typeof projectsResultSchema>;
export type HistoryInput = z.input<typeof historySchema>;
export type ExportInput = z.input<typeof exportSchema>;
export type ArtifactArchive = { filename: string; mediaType: 'application/zip'; bytes: Uint8Array; sha256: string };
export type HistoryResult = z.infer<typeof historyResultSchema>;
export type SummaryHistoryResult = z.infer<typeof summaryHistoryResultSchema>;
export type LeanHistoryResult = z.infer<typeof leanHistoryResultSchema>;

export class HttpError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: Record<string, unknown>;

  constructor(status: number, code: string, message: string, details: Record<string, unknown> = {}, options?: ErrorOptions) {
    super(message, options);
    this.name = 'HttpError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export interface ArtifactHttpClient {
  identity(): Promise<Identity>;
  create(input: CreateInput & { response: 'compact' }): Promise<CompactArtifactRead>;
  create(input: CreateInput & { response: 'full' }): Promise<ArtifactRead>;
  create(input: CreateInput & { response?: 'lean' }): Promise<LeanArtifactRead>;
  create(input: CreateInput): Promise<ArtifactRead | LeanArtifactRead | CompactArtifactRead>;
  list(input?: ListInput): Promise<z.infer<typeof listResultSchema>>;
  projects(): Promise<ProjectsResult>;
  library(input?: LibraryInput): Promise<LibraryResult>;
  search(input: SearchInput): Promise<SearchResult>;
  read(input: ReadInput & { response: 'compact' }): Promise<CompactArtifactRead>;
  read(input: ReadInput & { response: 'full' }): Promise<ArtifactRead>;
  read(input: ReadInput & { response?: 'lean' }): Promise<LeanArtifactRead>;
  read(input: ReadInput): Promise<ArtifactRead | LeanArtifactRead | CompactArtifactRead>;
  update(input: UpdateInput & { response: 'compact' }): Promise<CompactArtifactRead>;
  update(input: UpdateInput & { response: 'full' }): Promise<ArtifactRead>;
  update(input: UpdateInput & { response?: 'lean' }): Promise<LeanArtifactRead>;
  update(input: UpdateInput): Promise<ArtifactRead | LeanArtifactRead | CompactArtifactRead>;
  edit(input: EditInput & { response: 'compact' }): Promise<CompactArtifactRead>;
  edit(input: EditInput & { response: 'full' }): Promise<ArtifactRead>;
  edit(input: EditInput & { response?: 'lean' }): Promise<LeanArtifactRead>;
  edit(input: EditInput): Promise<ArtifactRead | LeanArtifactRead | CompactArtifactRead>;
  batch(input: BatchInput): Promise<BatchResult>;
  history(input: HistoryInput & { response: 'summary' }): Promise<SummaryHistoryResult>;
  history(input: HistoryInput & { response: 'full' }): Promise<HistoryResult>;
  history(input: HistoryInput & { response?: 'lean' }): Promise<LeanHistoryResult>;
  history(input: HistoryInput): Promise<HistoryResult | LeanHistoryResult | SummaryHistoryResult>;
  publish(input: PublishInput): Promise<z.infer<typeof publishResultSchema>>;
  share(input: ShareInput): Promise<ShareResult>;
  unshare(input: UnshareInput): Promise<void>;
  listShares(input: ListSharesInput): Promise<ListSharesResult>;
  listSharedWithMe(): Promise<SharedWithMeResult>;
  preview(input: PreviewInput): Promise<PreviewGrant>;
  move(input: MoveInput): Promise<MoveResult>;
  export(input: ExportInput): Promise<ArtifactArchive>;
}

const maxJsonBytes = 64 * 1024 * 1024;
const maxArchiveBytes = 8 * 1024 * 1024;
const listSharesResultSchema = z.strictObject({ items: z.array(shareResultSchema) });
type HttpMethod = 'GET' | 'POST' | 'PUT' | 'DELETE';
const readSchemas = { lean: leanArtifactReadSchema, full: artifactReadSchema, compact: compactArtifactReadSchema };
const historySchemas = { lean: leanHistoryResultSchema, full: historyResultSchema, summary: summaryHistoryResultSchema };

async function boundedBytes(response: Response, maximum: number): Promise<Uint8Array> {
  const length = response.headers.get('content-length');
  if (length !== null && (!/^\d+$/.test(length) || Number(length) > maximum)) {
    await response.body?.cancel();
    throw new HttpError(response.status, 'response_too_large', 'The server response exceeds the size limit');
  }
  const reader = response.body?.getReader();
  if (!reader) return new Uint8Array();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const next = await reader.read();
      if (next.done) break;
      size += next.value.byteLength;
      if (size > maximum) {
        await reader.cancel();
        throw new HttpError(response.status, 'response_too_large', 'The server response exceeds the size limit');
      }
      chunks.push(next.value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

function query(values: Record<string, unknown>): string {
  const parameters = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) if (value !== undefined) parameters.set(key, String(value));
  const encoded = parameters.toString();
  return encoded ? `?${encoded}` : '';
}

function parseResponse<S extends z.ZodType>(schema: S, value: unknown, status: number): z.output<S> {
  const result = schema.safeParse(value);
  if (!result.success) throw new HttpError(status, 'invalid_response', 'The server returned an invalid response');
  return result.data;
}

export function createArtifactHttpClient(options: {
  resource: string;
  accessToken: string | (() => Promise<string>);
  fetch?: typeof globalThis.fetch;
  timeoutMs?: number;
}): ArtifactHttpClient {
  const base = restBase(options.resource);
  const fetcher = options.fetch ?? globalThis.fetch;
  const timeoutMs = options.timeoutMs ?? 30_000;
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs <= 0 || timeoutMs > 2_147_483_647) throw new TypeError('timeoutMs must be a positive integer no greater than 2147483647');

  async function request<T>(path: string, method: HttpMethod, expectedStatus: 200 | 201 | 204, parse: (response: Response, bytes: Uint8Array) => Promise<T> | T, input?: unknown, maximum = maxJsonBytes): Promise<T> {
    const token = typeof options.accessToken === 'string' ? options.accessToken : await options.accessToken();
    if (!token || /[\r\n]/.test(token)) throw new TypeError('A nonempty access token is required');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetcher(`${base}${path}`, {
        method,
        redirect: 'manual',
        signal: controller.signal,
        headers: { authorization: `Bearer ${token}`, accept: maximum === maxArchiveBytes ? 'application/zip, application/json' : 'application/json', ...(input === undefined ? {} : { 'content-type': 'application/json' }) },
        ...(input === undefined ? {} : { body: JSON.stringify(input) }),
      });
      if (response.status >= 300 && response.status < 400) {
        await response.body?.cancel();
        throw new HttpError(response.status, 'redirect_refused', 'The server attempted to redirect an authenticated request');
      }
      const bytes = await boundedBytes(response, response.ok ? maximum : Math.min(maximum, 1024 * 1024));
      if (!response.ok) {
        let value: unknown;
        try { value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)); }
        catch { throw new HttpError(response.status, 'invalid_response', 'The server returned an invalid error response'); }
        const { error } = parseResponse(httpErrorSchema, value, response.status);
        throw new HttpError(response.status, error.code, error.message, error.details);
      }
      if (response.status !== expectedStatus) throw new HttpError(response.status, 'invalid_response', `The server returned status ${response.status}, expected ${expectedStatus}`);
      return await parse(response, bytes);
    } catch (error) {
      if (error instanceof HttpError) throw error;
      if (controller.signal.aborted) throw new HttpError(0, 'timeout', 'The server request timed out', {}, { cause: error });
      throw new HttpError(0, 'network_error', 'The server request failed', {}, { cause: error });
    } finally {
      clearTimeout(timer);
    }
  }

  function json<S extends z.ZodType>(path: string, method: HttpMethod, schema: S, input?: unknown, status: 200 | 201 = method === 'POST' ? 201 : 200): Promise<z.output<S>> {
    return request(path, method, status, (response, bytes) => {
      if (response.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') throw new HttpError(response.status, 'invalid_response', 'The server did not return JSON');
      let value: unknown;
      try { value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)); }
      catch { throw new HttpError(response.status, 'invalid_response', 'The server returned invalid JSON'); }
      return parseResponse(schema, value, response.status);
    }, input);
  }

  const client = {
    identity: () => json('/identity', 'GET', identitySchema),
    create(value: CreateInput) {
      const input = createSchema.parse(value);
      return json('/artifacts', 'POST', readSchemas[input.response ?? 'lean'], input);
    },
    list(value: ListInput = {}) {
      return json(`/artifacts${query(listSchema.parse(value))}`, 'GET', listResultSchema);
    },
    projects: () => json('/projects', 'GET', projectsResultSchema),
    library(value: LibraryInput = {}) {
      return json(`/library${query(libraryQuerySchema.parse(value))}`, 'GET', libraryResultSchema);
    },
    search(value: SearchInput) {
      return json(`/search${query(searchSchema.parse(value))}`, 'GET', searchResultSchema);
    },
    read(value: ReadInput) {
      const { artifactId, ...parameters } = readSchema.parse(value);
      return json(`${artifactId === undefined ? '/lookup' : `/artifacts/${encodeURIComponent(artifactId)}`}${query(parameters)}`, 'GET', readSchemas[parameters.response ?? 'lean']);
    },
    update(value: UpdateInput) {
      const input = updateSchema.parse(value);
      return json(`/artifacts/${encodeURIComponent(input.artifactId)}`, 'PUT', readSchemas[input.response ?? 'lean'], input);
    },
    edit(value: EditInput) {
      const input = editSchema.parse(value);
      return json('/edit', 'POST', readSchemas[input.response ?? 'lean'], input, 200);
    },
    batch(value: BatchInput) {
      return json('/batch', 'POST', batchResultSchema, batchSchema.parse(value), 200);
    },
    history(value: HistoryInput) {
      const { artifactId, ...parameters } = historySchema.parse(value);
      return json(`/artifacts/${encodeURIComponent(artifactId)}/history${query(parameters)}`, 'GET', historySchemas[parameters.response ?? 'lean']);
    },
    publish(value: PublishInput) {
      const input = publishSchema.parse(value);
      return json(`/artifacts/${encodeURIComponent(input.artifactId)}/publication`, 'PUT', publishResultSchema, input);
    },
    share(value: ShareInput) {
      const { artifactId, ...input } = shareSchema.parse(value);
      return json(`/artifacts/${encodeURIComponent(artifactId)}/shares`, 'POST', shareCommandResultSchema, input);
    },
    listShares(value: ListSharesInput) {
      const { artifactId } = listSharesSchema.parse(value);
      return json(`/artifacts/${encodeURIComponent(artifactId)}/shares`, 'GET', listSharesResultSchema);
    },
    listSharedWithMe: () => json('/shared', 'GET', sharedWithMeResultSchema),
    preview(value: PreviewInput) {
      const { artifactId, ...input } = previewSchema.parse(value);
      return json(`/artifacts/${encodeURIComponent(artifactId)}/preview`, 'POST', previewGrantSchema, input, 200);
    },
    unshare(value: UnshareInput) {
      const { artifactId, shareId, ...input } = unshareSchema.parse(value);
      return request(`/artifacts/${encodeURIComponent(artifactId)}/shares/${encodeURIComponent(shareId)}`, 'DELETE', 204, (response, bytes) => {
        if (bytes.byteLength !== 0) throw new HttpError(response.status, 'invalid_response', 'The server returned a nonempty response');
      }, input);
    },
    move(value: MoveInput) {
      const input = moveSchema.parse(value);
      return json(`/artifacts/${encodeURIComponent(input.artifactId)}/project`, 'PUT', moveResultSchema, input);
    },
    export(value: ExportInput) {
      const input = exportSchema.parse(value);
      return request(`/artifacts/${encodeURIComponent(input.artifactId)}/revisions/${encodeURIComponent(input.revisionId)}/export`, 'GET', 200, async (response, bytes) => {
        const disposition = response.headers.get('content-disposition');
        const filename = /^attachment; filename="([A-Za-z0-9._-]+\.zip)"$/.exec(disposition ?? '')?.[1];
        const digest = response.headers.get('x-artifact-sha256');
        if (!filename || !digest || !/^[a-f0-9]{64}$/.test(digest) || response.headers.get('content-type')?.split(';')[0].trim() !== 'application/zip') throw new HttpError(response.status, 'invalid_response', 'The server returned invalid archive headers');
        if (await sha256(bytes) !== digest) throw new HttpError(response.status, 'archive_digest_mismatch', 'The archive SHA-256 does not match its response header');
        return { filename, mediaType: 'application/zip' as const, bytes, sha256: digest };
      }, undefined, maxArchiveBytes);
    },
  };
  return client as ArtifactHttpClient;
}
