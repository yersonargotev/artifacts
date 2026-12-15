# Artifacts HTTP client reference

`@yargote/artifacts-client` is a typed Fetch client for the Artifacts REST API. It depends on `@yargote/artifacts-contracts` and Zod. It does not install the artifact store or a database driver. It uses no Node `Buffer` or `crypto.subtle`, so it also runs on React Native's Hermes engine with a streaming `fetch` such as `expo/fetch`. Node 24 or later is required.

```sh
npm install @yargote/artifacts-client@0.1.0-beta.14
```

```ts
import { createArtifactHttpClient, HttpError } from '@yargote/artifacts-client';

const client = createArtifactHttpClient({
	resource: process.env.ARTIFACTS_SERVER!,
	accessToken: async () => obtainAccessToken(),
	timeoutMs: 30_000,
});

const identity = await client.identity();
const document = await client.read({ artifactId: 'artifact-id' });
```

## Configuration

`createArtifactHttpClient({ resource, accessToken, fetch?, timeoutMs? })` returns an `ArtifactHttpClient`.

`resource` is the exact canonical REST OAuth resource. Set it to the deployment's `API_URL` origin, such as `https://artifacts.example`, to use routes under `/v1`. Request access tokens for that same origin. MCP uses a separate `/mcp` audience. The client appends `/v1` to the supplied resource and does not remove or rewrite paths. Older deployments without `API_URL` retain their complete MCP resource and `/mcp/v1` routes.

HTTPS is required except for HTTP on `localhost`, `127.0.0.1`, or `[::1]`. Credentials, queries, fragments, and noncanonical URLs are rejected. The client has no default resource.

`accessToken` is a bearer token or an asynchronous function that returns one. The function runs once per method call. The caller owns credential storage and refresh.

`fetch` defaults to `globalThis.fetch`. `timeoutMs` defaults to 30 seconds and covers the request and response body. It must be a positive safe integer no greater than 2147483647.

## Methods

Every method makes one HTTP request. The client does not retry, follow redirects, rebase conflicts, or change expected versions.

| Method | Input | Result |
| --- | --- | --- |
| `identity()` | None | Verified user, session, client, and scopes |
| `create(command)` | `requestId`, `snapshot`, optional `project`, `slug`, and `response` | Artifact receipt |
| `list(query?)` | Optional `limit`, `cursor`, and `project` | Artifact summaries newest first by creation time, then by artifact ID, and `nextCursor` |
| `projects()` | None | `{ items: [{ name, artifactCount }] }` |
| `library(query?)` | Optional `q`, `status`, `project` or `unfiled`, and `cursor` | `{ items, nextCursor, counts, total, unfiled, projects }` |
| `search(query)` | `query`, optional `project`, `limit`, and `cursor` | `{ items: SearchHit[], nextCursor }` |
| `read(query)` | Exactly one of `artifactId` or `slug` with optional `project`, optional `revisionId` and `response` | Artifact revision |
| `edit(command)` | `requestId`, exactly one of `artifactId` or `slug` with optional `project`, `expectedRevisionId`, `edits` of `{ old, new, all? }`, optional `metadata`, `theme` and `response` | Artifact receipt |
| `update(command)` | `requestId`, `artifactId`, `expectedRevisionId`, `snapshot` (complete or lean), optional `response` | Artifact receipt |
| `batch(command)` | `requestId` and 1 to 25 `create`, `update`, `edit`, or `move` operations | `{ results: [{ index, artifactId, revisionId }] }` |
| `history(query)` | `artifactId`, optional `limit`, `beforeSequence`, and `response` | Revisions and `nextBeforeSequence` |
| `publish(command)` | `requestId`, `artifactId`, `revisionId`, `expectedPublicationVersion` | Publication receipt |
| `share(command)` | `requestId`, `artifactId`, `email`, optional `notify` and `requireNew: true` | Share receipt with optional notification disposition |
| `listShares(query)` | `artifactId` | `{ items: Share[] }` |
| `listSharedWithMe()` | None | `{ items: SharedArtifactSummary[] }` |
| `preview(input)` | `{ artifactId, revisionId? }` | `{ url, revisionId, expiresAt }` |
| `unshare(command)` | `requestId`, `artifactId`, `shareId` | `void` after an empty HTTP 204 |
| `move(command)` | `requestId`, `artifactId`, and at least one of `project` (name or null) and `slug` (slug or null) | `{ artifactId, project }` |
| `export(query)` | `artifactId`, `revisionId` | `{ filename, mediaType, bytes, sha256 }` |

Create, read, edit, and update accept `response: 'lean'`, `'full'`, or `'compact'`, and an omitted response means `'lean'`. A lean revision replaces each `data:` URI longer than 1024 bytes with `elided:sha256:<hex>:<bytes>` and each attachment outside the design boards with `{ path, mediaType, encoding, sha256, size }`. `'full'` returns the complete snapshot. `'compact'` returns metadata and file summaries. History accepts `response: 'lean'`, `'summary'`, or `'full'`, with the same lean default. Its page limit is ten revisions. Overloads reflect these projections in the return type as `LeanArtifactRead`, `ArtifactRead`, `CompactArtifactRead`, and `LeanHistoryResult`. An update accepts a lean snapshot and the server restores its markers and elided files from the previous revision. One that resolves to nothing fails with an `HttpError` whose code is `unresolved_elision`, status 422. The [store README](../artifacts/README.md#response-modes) defines the rules.

All commands and JSON responses pass the strict domain schemas. An omitted mutation `response` remains omitted in the transmitted command. JSON responses are bounded at 64 MiB, which accommodates ten maximum-size revisions with JSON escaping. Archives are bounded at 8 MiB. Export verifies the binary bytes against `X-Artifact-SHA256` and returns the bytes without rebuilding the ZIP.

`listSharedWithMe()` calls `GET /shared` with `artifacts:read`. It returns the published artifacts that other owners shared with the caller's verified email, newest share first, without pagination. Each `SharedArtifactSummary` is `{ artifactId, title, ownerName, url }`, where `title` comes from the published revision and `url` is the protected publication. The strict schema rejects any item that carries another field, such as the owner's project or slug.

`preview({ artifactId, revisionId? })` calls `POST /artifacts/:artifactId/preview` with `artifacts:read`. It returns a single-use `url` on the publication origin that opens the revision in a WebView or browser within `expiresAt`, about a minute. The owner gets the head revision unless `revisionId` names another; a shared user gets only the published revision.

The other sharing methods require `artifacts:publish` and artifact ownership. `share` trims and lowercases the email. The client places identifiers in encoded URL segments and sends `{ requestId, email }` plus any explicitly supplied `notify` or `requireNew` for share or `{ requestId }` for unshare. `unshare` resolves with `undefined` and requires no JSON content type on its empty response.

Artifact reads and list items include `project`, a name or null. A project name matches an existing project regardless of letter case and keeps its stored spelling. `move` never creates a revision or changes the publication. `projects()` lists only projects that contain artifacts, ordered by name. Because response schemas are strict, this client requires a server that returns `project`. Version `0.1.0-beta.4` and earlier reject responses from such a server with `invalid_response`.

Artifact reads and list items also include `slug`, a page name or null. `read({ project, slug })` calls `GET /lookup` and `read({ artifactId })` calls `GET /artifacts/:artifactId`. An omitted `project` reads the unfiled namespace. A used slug fails `create` with an `HttpError` whose code is `slug_conflict`, status 409, and whose details name the holder's `artifactId`. Version `0.1.0-beta.7` and earlier reject responses that include `slug` with `invalid_response`. `move` sets, changes, or clears the slug: an omitted field keeps its value and `null` clears it. A move into a used slug fails with the same `slug_conflict`. The move result is unchanged, so published clients keep parsing it. Read the artifact to see its new slug.

`library({ q?, status?, project?, unfiled?, cursor? })` calls `GET /library` with `artifacts:read` and returns the page that the panel's Modo lectura shows. It holds up to 25 items in the panel's update order, the per-status `counts` for the search and scope, and the workspace `total`, `unfiled`, and `projects` tallies. Pass `nextCursor` as `cursor` with the same query for the next page. The [REST reference](../rest/README.md#library) describes each field.

`search({ query, project?, limit?, cursor? })` calls `GET /search` and searches the caller's owned artifacts at their head revision. Markdown and text match by title, description, and content. HTML and pages match by title, description, and visible text, without tags, attributes, scripts, or styles. A design matches by title and description only. Every whitespace-separated term must match, letter case and accents are ignored, and operators or punctuation in the query are treated as text, so input such as `"foo" OR NEAR(` never fails with a syntax error. Attachments, older revisions, and artifacts shared with the caller are not searched. Items are `{ artifactId, project, slug, title, snippet, rank }`, ordered by `rank` and then `artifactId`. `rank` is the FTS5 `bm25` score, where lower is more relevant, and `snippet` is an excerpt with each match wrapped in `**`. Pass `nextCursor` as `cursor` for the next page. `limit` is 1 to 25 and defaults to 10.

`batch({ requestId, operations })` calls `POST /batch`. Each operation is `{ op: 'create', snapshot, project?, slug? }`, `{ op: 'update', snapshot, expectedRevisionId? }` addressed by exactly one of `artifactId` or `slug`, with `project` only alongside `slug`, `{ op: 'edit', edits, metadata?, theme?, expectedRevisionId? }` with the same address and the fields of an edit, or `{ op: 'move', project?, slug? }` addressed by exactly one of `artifactId` or `from: { project?, slug }`. A move takes the `move` fields: it needs `project`, `slug`, or both, an absent field keeps its value, and `null` clears it. A slug may name a page created earlier in the same batch, and later operations address a moved page by its new slug. `expectedRevisionId` must equal the head at that point in the batch, and it may be omitted only for a page that an earlier operation in the batch created or updated, whose revision ID the caller cannot know. An edit applies its replacements on the server to the head at that point in the batch, including a page that an earlier operation created or updated. An update snapshot may be lean: the server restores it from the head before that operation, which can be a revision an earlier operation wrote, and an edit restores the markers in its replacements the same way. A create snapshot must be complete. Operations run in order, and the first failure commits nothing: its error, such as `conflict` with `currentRevisionId`, `edit_mismatch` with `editIndex`, `slug_conflict`, or `not_found`, carries `index`, the 0-based position of the failing operation. Each snapshot, an edited one included, keeps the 1 MiB and 32-file limits, and the snapshots the batch writes have a 4 MiB ceiling of decoded content and metadata. The result is `{ results: [{ index, artifactId, revisionId }] }`, one entry per operation. A move creates no revision, so its `revisionId` is the head it left in place. The batch writes one receipt: the same `requestId` returns it, and a changed batch fails with `request_conflict`. Search reflects the batch when it commits. A batch never publishes. A failure rejects with an `HttpError` whose `details.index` names the operation.

`edit({ requestId, artifactId | { project?, slug }, expectedRevisionId, edits, metadata?, theme?, response? })` calls `POST /edit` and is the normal way to revise an artifact. The server applies the replacements to the head, so the request never carries the snapshot, its embedded fonts, or its attachments. `edits` is an ordered list of up to 100 `{ old, new, all? }`. Each `old` is nonempty and must appear exactly once in the text at that point, or at least once with `all: true`, which replaces every occurrence, and `new` must differ from `old`. Replacements apply to the text a lean read shows, so `old` and `new` may carry its markers, and a marker that matches no `data:` URI in the head rejects with `unresolved_elision`. `metadata` changes `title`, `description`, or `custom` and keeps the fields it leaves out. Optional `theme` `{ name, accent?, shape? }` replaces the look of a page or Markdown, drops any stored direction, and writes a revision with the same text; `html`, `text`, and `design` reject it. Sending `direction` fails with `invalid_input` that asks for `theme`, and writes nothing. Give at least one edit, a metadata change, or a theme. Files and the content kind never change; use `update` for those. A failed replacement rejects with an `HttpError` whose code is `edit_mismatch`, status 409, and whose details hold `editIndex`, `reason` `not_found` or `ambiguous`, and `count`, and nothing is written. A stale `expectedRevisionId` rejects with `conflict` and `currentRevisionId`. `applyEdits(text, edits)` from `@yargote/artifacts-contracts` applies the same replacements locally and returns `{ ok: true, text }` or `{ ok: false, index, reason, count }`. Versions `0.1.0-beta.12` and earlier exported `prepareArtifactEdit`, `prepareBatch`, and `BatchOperationError` instead.

## Errors and retries

`HttpError` extends `Error` and contains `status`, `code`, and `details`. Server conflicts preserve the server's details. Transport failures use status `0` and code `network_error` or `timeout`. Rejected redirects use `redirect_refused`. Invalid response schemas use `invalid_response`. Oversized responses use `response_too_large`. A mismatched archive digest uses `archive_digest_mismatch`.

Invalid local commands throw a Zod validation error before any HTTP request. Invalid configuration throws `TypeError`.

A caller that needs recovery retains the complete create, update, edit, publish, move, share, or unshare command before its first request. While the artifact exists, retrying that exact command returns the original receipt or confirms unshare with another empty 204. Changing `response`, the snapshot, the replacements, an expected version, or a sharing argument changes the command. A conflict requires a new deliberate command with a new request ID. A replayed receipt describes the original operation and can differ from a fresh read. Replaying a share after revocation returns its historical receipt without restoring access. A new unshare command for a removed share returns `not_found`.

## Compiled installation

The registry package contains compiled ESM JavaScript and declarations. Consumers need no TypeScript loader or database package. For repository development, `pnpm build:packages` produces local tarballs and a `dist/packages/manifest.json` inventory. `pnpm test:packages` verifies an ordinary Node consumer and its types.

This package is MIT licensed. The license applies to this package and does not license the private Artifacts application repository.

Permanent deletion from the panel invalidates historical content-bearing receipts. An exact create, update, publish or move retry for a deleted artifact returns `not_found`; request identity remains reserved, so a changed command still returns `request_conflict` and an old create cannot recreate it. Live-session and scope checks still precede replay. This package exposes no deletion operation.

`notify: true` requests one invitation attempt. The result adds `notification` with `status: "requested"`, or `status: "skipped"` and `reason: "disabled"` or `"rate_limited"`. A rate-limited result includes in `retryAt` the next UTC day for the owner's daily budget, or 24 hours after the share's last invitation. Access succeeds in each case. `requested` does not confirm delivery. Exact retries never send again. A fresh request can notify existing access at most once every 24 hours. `requireNew: true` atomically rejects existing access with `conflict` and `details.reason: "share_exists"`. Plain and explicit-false results keep the five grant fields.
