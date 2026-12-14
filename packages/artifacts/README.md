# Artifact store

`createArtifactStore(db, { publishOrigin })` owns retained snapshots, draft heads, publication pointers, retry receipts, and publication grants. MCP, REST, and panel callers use this API. `@yargote/artifacts-contracts` owns the database-free schemas and workflow helpers. Import them from that package. This package does not re-export them. HTTP consumers use [the client package](../client/README.md).

A snapshot contains `metadata`, `content`, and `files`. Metadata retains the title, description, and optional JSON custom value, nested at most 64 levels of arrays and objects. Content contains its kind and text. Files retain normalized relative paths, media types, the original UTF-8 or base64 encoding, and their data. Each revision stores the entire snapshot, parent, sequence, author, creation time, and SHA-256 of canonical snapshot JSON. It also stores copies of the snapshot's title, description, and content kind, which lists and the panel read instead of the snapshot. Unknown fields are rejected.

The initial product limit is 1 MiB of decoded content, file bytes, file names, media types, and serialized metadata, with at most 32 attachments. Published HTML is self-contained. Attachments remain downloadable and exportable. Arbitrary relative JavaScript imports and multi-file websites are outside this contract.

Each owner retains at most 256 MiB across all revisions, counted per revision as the 1 MiB limit counts it. `create`, `update`, and `batch` fail with `storage_quota` and `{ used, requested, limit }` when their new revisions would pass the quota. `throttle(actor, kind)` counts one REST or MCP request against the per-user limits of 120 requests and 30 writes a minute, and fails with `rate_limited` and `{ kind, limit, windowSeconds, retryAfter }`. The commands do not call it, so the panel is not limited. `src/limits.ts` holds both limits.

## Commands and reads

Every method checks a live central session. An actor contains `userId`, `sessionId`, `clientId`, and granted `scopes`, supplied by the caller's verified authentication adapter. The store checks artifact ownership independently of the adapter.

| Method | Arguments after actor | Required scope | Result |
| --- | --- | --- | --- |
| `create` | `requestId`, `snapshot`, optional `project` and `slug` | `artifacts:write` | Complete artifact and revision |
| `read` | Exactly one of `artifactId` or `slug` with optional `project`, optional `revisionId` | `artifacts:read` | Complete artifact and selected revision |
| `update` | `requestId`, `artifactId`, `expectedRevisionId`, `snapshot` | `artifacts:write` | Complete artifact and new revision |
| `publish` | `requestId`, `artifactId`, `revisionId`, `expectedPublicationVersion` | `artifacts:publish` | Artifact ID, revision ID, version, and URL |
| `list` | Optional `limit`, `cursor`, and `project` | `artifacts:read` | Summaries newest first by creation time, then by artifact ID, and `nextCursor` |
| `search` | `query`, optional `project`, `limit`, and `cursor` | `artifacts:read` | Search hits and `nextCursor` |
| `batch` | `requestId` and 1 to 25 `create`, `update`, or `move` operations | `artifacts:write` | `{ results: [{ index, artifactId, revisionId }] }` |
| `move` | `requestId`, `artifactId`, and at least one of `project` (name or null) and `slug` (slug or null) | `artifacts:write` | Artifact ID and stored project |
| `projects` | None | `artifacts:read` | Project names and artifact counts |
| `history` | `artifactId`, optional `limit` and `beforeSequence` | `artifacts:read` | Revisions and `nextBeforeSequence` |
| `export` | `artifactId`, `revisionId` | `artifacts:read` | ZIP base64, filename, media type, and SHA-256 |
| `share` | `requestId`, `artifactId`, `email` | `artifacts:publish` | Share ID, artifact ID, kind, lowercase value, and creation time |
| `unshare` | `requestId`, `artifactId`, `shareId` | `artifacts:publish` | Artifact ID and share ID |
| `listShares` | `artifactId` | `artifacts:publish` | `items` with the shares ordered by kind and value |

Every artifact read and summary includes `project`, a name or null. A project is a label on the artifact, outside the immutable snapshot. It exists while at least one owned artifact carries it. Names are NFC-normalized, trimmed, 1 to 80 characters, and free of control characters. Create and move reuse an existing project name of the same owner regardless of letter case and keep its stored spelling. Otherwise they store the given name. The `project` filter of `list` and the panel library matches the same way. `projects` returns `{ items: [{ name, artifactCount }] }` ordered by name without regard to letter case. Moving never creates a revision or changes the publication, and moving to the current project succeeds without change.

Every artifact read and summary also includes `slug`, a page name or null. A slug contains 1 to 160 characters of lowercase ASCII kebab-case segments separated by `/`, such as `concepts/rag` or `index`. It is never normalized, and a trailing `.md` is rejected with a hint to remove it. Like the project, it is a label on the artifact row outside the snapshot, so it changes no digest, export, or publication, and shared reads and the shared-with-me list omit it. A partial unique index on `(owner_id, coalesce(project, ''), slug)` backs a check inside the create and move transactions, which fail with `slug_conflict` and the holder's `artifactId` when the canonical project already uses the slug. `read` with a slug resolves `project` to its stored spelling, or to the unfiled namespace when omitted, among the caller's owned artifacts. `readPublished` takes only an artifact ID. `move` sets, changes, or clears the slug with the same check: an omitted `project` or `slug` keeps its value and `null` clears it. A slug change creates no revision. The panel's bulk move checks every selected artifact first and fails with one `slug_conflict` whose details hold the destination `project` and `conflicts: [{ artifactId, slug }]`, listing both members of a duplicate inside the selection and each mover whose slug the destination holds. Nothing moves. The move result stays `{ artifactId, project }`. Create and move inputs without a slug keep their receipt fingerprints, and create receipts written before slugs replay with `slug: null`.

`search` reads the FTS5 table `artifact_search`, which holds one row per artifact with its `artifact_id`, `title`, `description`, and `body` from the head snapshot, tokenized with `unicode61 remove_diacritics 2`. The body is the content of a Markdown or text head and the visible text of an HTML head, extracted with `htmlparser2` without tags, attributes, scripts, or styles. A design has an empty body, so only its title and description match. Attachments are never indexed. `create` and `update` rewrite the row inside their transaction. `reindexSearch(db)` rewrites the row of every artifact from its current head, one write transaction per artifact, and returns the count. Rerunning it converges. `pnpm search:reindex` runs it against `DATABASE_URL` and the optional `DATABASE_AUTH_TOKEN`, loading `.env` when it exists. The row holds no owner, project, or slug: search joins `artifact` for them, so `move` and the panel's bulk move never touch the index. An `AFTER DELETE` trigger on `artifact` removes the row for `delete` and for owner cascades. The query is 1 to 256 characters after trimming. The store quotes each whitespace-separated term and joins the quoted terms, so all must match. Every whitespace-separated term must match, letter case and accents are ignored, and operators or punctuation in the query are treated as text, so input such as `"foo" OR NEAR(` never fails with a syntax error. Attachments, older revisions, and artifacts shared with the caller are not searched. `project` resolves to its stored spelling like `list`. `limit` is 1 to 25 and defaults to 10. `cursor` is the offset string from the previous `nextCursor`. Items are `{ artifactId, project, slug, title, snippet, rank }`, ordered by `rank` and then `artifactId`. `rank` is the FTS5 `bm25` score, where lower is more relevant, and `snippet` is an excerpt with each match wrapped in `**`. Search reads only and writes no receipt.

`batch` applies its operations as one all-or-nothing command. Each operation is `{ op: 'create', snapshot, project?, slug? }`, `{ op: 'update', snapshot, expectedRevisionId? }` addressed by exactly one of `artifactId` or `slug`, with `project` only alongside `slug`, or `{ op: 'move', project?, slug? }` addressed by exactly one of `artifactId` or `from: { project?, slug }`. A move takes the `move` fields: it needs `project`, `slug`, or both, an absent field keeps its value, and `null` clears it. A slug may name a page created earlier in the same batch, and later operations address a moved page by its new slug. `expectedRevisionId` must equal the head at that point in the batch, and it may be omitted only for a page that an earlier operation in the batch created or updated, whose revision ID the caller cannot know. Operations run in order, and the first failure commits nothing: its error, such as `conflict` with `currentRevisionId`, `slug_conflict`, or `not_found`, carries `index`, the 0-based position of the failing operation. Each snapshot keeps the 1 MiB and 32-file limits, and the whole batch has a 4 MiB ceiling of decoded content and metadata. The result is `{ results: [{ index, artifactId, revisionId }] }`, one entry per operation. A move creates no revision, so its `revisionId` is the head it left in place. The batch writes one receipt: the same `requestId` returns it, and a changed batch fails with `request_conflict`. Search reflects the batch when it commits. A batch never publishes. The store authorizes the actor and its live session, looks up the receipt, and reads the project spellings and every referenced page before a pure planner walks the operations over an in-memory namespace. The writes and the receipt then travel as one libSQL `batch(..., 'write')` request instead of an interactive transaction, so a batch costs a few HTTP exchanges regardless of its size. The write request fails when a read stopped holding: the revision sequence index catches a concurrent update, the revision foreign key a delete, the slug index a claimed slug, and the receipt key a raced retry. A move updates its artifact only at the location the planner read, and a guard statement then fails a NOT NULL constraint unless the artifact stands at its destination under the planned head, which catches a concurrent move, update, or delete. The store then reads and plans again, so the caller gets the precise domain error with its index, or the raced receipt. Deleting an artifact also scrubs the batch receipts whose `results` name it.

Lists default to 25 summaries and allow at most 100 per page. History defaults to 5 complete revisions and allows at most 10 per page. Callers use the returned cursor to request the next page.

Creation, update, publication, move, share, and unshare store their result under an owner-scoped request ID in the same transaction as the change. Matching retries return the committed result after checking current authority. Changed arguments under that ID fail with `request_conflict`, except under the request IDs of a deleted artifact, which fail with `not_found` (see Permanent deletion). Updates compare the expected head. Publication compares the expected version before considering a same-revision no-op. Version zero means unpublished. Busy retries retain the caller's expected versions.

The publication URL is `${publishOrigin}/a/${artifactId}`. It remains stable when the selected revision changes. Publishing does not move the draft head. Composite foreign keys enforce revision membership for parents, heads, and publication pointers. The head membership constraint is deferred to commit so a new artifact and its first revision enter together. A database trigger rejects revision updates.

## Shares

A share lets one person view the published revision of an artifact and its attachments. `share` trims the email, stores it in lowercase, and returns the existing share when that address already has one. `unshare` removes one share by its ID and fails with `not_found` when the artifact has no share with that ID. A non-owner gets `not_found` from all three methods.
The MCP tools `artifacts_share`, `artifacts_unshare`, and `artifacts_shares_list` call these methods with the same arguments and return the store result as structured content. A missing `artifacts:publish` scope returns `forbidden` with `requiredScope`. An invalid email fails the tool's input validation before the store runs.

## Response modes

Create, update, read, and lookup take an optional `response` of `lean`, `full`, or `compact`, in MCP, REST, the client, and the CLI. History takes `lean`, `full`, or `summary`. An omitted mode means `lean`. Batch returns only IDs. Every mode is a projection of the stored revision, which always keeps the complete bytes. History keeps its pagination limits and cursor in every mode.

A lean revision keeps the whole snapshot except large inline data:

- Each `data:` URI longer than 1024 UTF-8 bytes in `content.text` becomes the marker `elided:sha256:<hex>:<bytes>`, where `<hex>` is the lowercase SHA-256 of the exact URI text and `<bytes>` is its UTF-8 length. The same applies inside the HTML of each design board, which keeps the rest of its text. A design's boards are the files that `canvas.json` lists.
- Every other file becomes `{ path, mediaType, encoding, sha256, size }` without `data`. `sha256` and `size` describe the decoded file bytes.

A lean read is valid write input. Create, update, and batch create and update accept the same markers and elided files, and `restoreSnapshot` in `src/restore.ts` replaces them before anything is stored. A marker resolves to a `data:` URI with that SHA-256 and byte length anywhere in the previous revision's content or UTF-8 files. An elided file resolves to a file of the previous revision with the same encoding, SHA-256, and decoded size, under any path. The previous revision is the head the update checked, or the head left by an earlier operation of the same batch. Sending a lean read back with only its text changed therefore stores the same `data:` URIs and attachment bytes as the revision it came from. A marker or file that resolves to nothing fails with `unresolved_elision` and writes nothing. Its details name `path` (`content.text` or `files/<path>`) and the `marker` or the file's `sha256`, and a batch adds the operation `index`. A create has no previous revision, so any marker or elided file fails. The 1 MiB revision limit and the 4 MiB batch limit count a marker at its `<bytes>` and an elided file at its `size`, so a lean write and its restored form have the same size.

Compact reads keep artifact identity, the current head, publication state, and revision provenance. Each revision summary contains the title, description, content kind, content UTF-8 byte count, and attachment summaries. An attachment summary contains `path`, `mediaType`, `encoding`, `decodedBytes`, and `sha256` of the decoded bytes. Summaries omit custom metadata, content text, and attachment data. History `summary` returns the same revision summaries.

The store saves complete command receipts and returns complete revisions. MCP and REST project the result after the operation completes, so modes reduce wire payloads, not stored snapshots or database reads. A `full` read or an export verifies saved bytes.

Response modes are part of the exact create and update arguments. Omission, `"lean"`, `"full"`, and `"compact"` have distinct request identities. A retry must preserve the original mode. Reusing a request ID with a different mode fails with `request_conflict`. While the artifact exists, an identical retry returns the original receipt's head and publication state, even after later edits or publication changes. A retry of a request that omitted the mode, including one saved before lean responses existed, returns the lean projection of its receipt.

`@yargote/artifacts-contracts/workflow` exports `summarizeRevision(revision)`, `compactArtifactRead(document)`, `leanSnapshot(snapshot)`, `leanArtifactRead(document)`, `artifactResponse(document, response)`, `historyResponse(page, response)`, and `compareRevisions(before, after)`. MCP, REST, and the panel share these projections. Comparisons include changed metadata rows, before and after content with `kindChanged` and `textChanged`, and added, removed, or changed attachments sorted by path. A file changes when its decoded bytes, media type, or encoding change. Custom JSON comparison ignores object key order.

## Prepare and retry an edit

`prepareArtifactEdit(client, { artifactId, requestId, changes })` reads the current head through `client.read({ artifactId })`, which returns a lean read by default. The helper validates that result and rejects a different artifact or a selected revision that is not the head.

`changes.metadata` and `changes.content` replace only supplied fields. Omitted metadata, custom values, content fields, and attachments survive in the next snapshot. A lean head keeps its markers and elided files there, and the update restores them. `changes.files` replaces the entire attachment inventory. An empty array removes all attachments. `metadata.custom: null` stores JSON null. An own `metadata.custom: undefined` property removes custom metadata.

The helper returns an `UpdateInput` with the observed `expectedRevisionId` and supplied `requestId`. It clones caller data and freezes the command recursively. It does not save a revision or retry conflicts. The command contains only JSON data and can be persisted before submission.

With an authenticated `store`, `actor`, and `artifactId`, prepare and save the exact command before sending it:

```ts
import { randomUUID } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { updateSchema } from '@yargote/artifacts-contracts';
import { prepareArtifactEdit } from '@yargote/artifacts-contracts/workflow';

const command = await prepareArtifactEdit(
	{ read: (input) => store.read(actor, input) },
	{
		artifactId,
		requestId: randomUUID(),
		changes: { content: { text: '<h1>Updated report</h1>' } },
	},
);
await writeFile('pending-edit.json', JSON.stringify(command), { mode: 0o600 });
const saved = await store.update(actor, command);
```

After an uncertain transport failure, reload and submit the saved command without changing any arguments:

```ts
const retry = updateSchema.parse(JSON.parse(await readFile('pending-edit.json', 'utf8')));
const saved = await store.update(actor, retry);
```

While the artifact exists, the same committed request returns its original receipt without creating another revision. A stale head fails with `conflict` and leaves the current artifact unchanged. Preparing again reads a new head and creates a new operation, so that decision requires a new request ID.

## Publication admission

`issuePublicationGrant(actor, { artifactId, state })` requires `artifacts:read`, view access, and an existing publication. A user has view access when they own the artifact, or when their email is verified and equals an email share of the artifact. It returns a random code and expiration time. The database stores only the code hash, bound to the state, artifact, user, central session, fixed `/callback` URL, and a deadline of at most 60 seconds.

`consumePublicationGrant({ code, state, artifactId })` checks those bindings, the live central session, and the user's view access, then consumes the code atomically. It returns a viewer containing `artifactId`, `userId`, `sessionId`, and `expiresAt` in epoch milliseconds. The viewer expires within one hour and no later than the central session.

`readPublished(viewer, { artifactId, revisionId? })` checks the viewer's artifact and expiry, the live central session, view access, and the current publication in one transaction. A supplied revision must still be published. The owner receives the full artifact read. Any other viewer receives a shared read that contains only the artifact ID, the publication, and the published revision's ID, creation time, SHA-256, and snapshot. The publication adapter authenticates its viewer cookie and service request before calling this method. The Worker does not receive database credentials or authoring credentials.

## Preview grants

A preview grant lets a client that holds a bearer token, such as the mobile app, read one revision on the publication origin. `issuePreviewGrant(actor, { artifactId, revisionId? })` requires `artifacts:read` and view access. The owner may name any retained revision and gets the head by default. Any other viewer gets the published revision, and naming another revision, or an artifact without a publication, returns `not_found`. It returns `{ url, revisionId, expiresAt }`: `url` is `${PUBLISH_URL}/preview` with `artifactId`, `revisionId`, and a random `code`, and `expiresAt` is an ISO time at most 60 seconds away. The grant uses the `publication_grant` row. It stores the code hash bound to the artifact, the user, the central session, the revision in `state`, and the fixed `/preview` URL, so a preview code never redeems at `/callback` and a publication code never redeems at `/preview`.

`consumePreviewGrant({ artifactId, revisionId, code })` checks those bindings, the live central session, and view access, then consumes the code atomically, like `consumePublicationGrant`. It returns a viewer that also carries `revisionId`. `readPreview(viewer)` checks the viewer's expiry, the live central session, and view access. The owner receives the full read of that revision. Any other viewer receives the shared read only while that revision is the published one, and `not_found` after another revision is published.

## ZIP format

The archive contains `artifact.json`, a content document with the matching extension, and `files/<path>` entries sorted by path. The manifest retains artifact metadata, revision provenance, content kind, and each file's media type, encoding, size, and SHA-256. Credentials are excluded. Fixed ZIP timestamps and attributes make repeated exports of one revision byte-identical. The implementation uses `fflate` 0.8.3 with stored ZIP entries.

Run `pnpm exec tsx --test tests/artifacts.test.ts tests/workflow.test.ts` to exercise real migrated SQLite databases, competing writers, stale publication requests, retry receipts, session revocation, one-use grants, schema rejection, MCP tools, decompressed export bytes, compact responses, revision comparisons, and persisted prepared edits.

## Permanent deletion

The panel calls `store.delete(actor, { requestId, artifactId, expectedRevisionId, expectedPublicationVersion })`. It requires a live owner session and `artifacts:write`. Confirmation observes both the current head and publication version (zero when unpublished). A changed value fails with `conflict` and requires a fresh confirmation. The operation returns only `{ artifactId }`. No public MCP, REST, client or CLI deletion operation is registered.

Deletion atomically removes the owned root, all revisions and embedded files, publication and pending grants. It replaces the results of this owner's other commands for that artifact with private tombstones. A tombstone keeps the request ID and timestamp but clears the payload hash, so no receipt can confirm a guessed argument. Any later retry of those commands fails with `not_found`, whether its arguments match or not. Erased snapshots cannot be replayed, and old creates cannot recreate the artifact. The delete command's own receipt is written after that rewrite, so it keeps its hash and its `{ artifactId }` result. An exact delete retry returns that result, including from another live session of the same owner, and a delete retry with changed arguments fails with `request_conflict`. Scope and session checks always precede replay. Receipts for other artifacts and panel move receipts remain unchanged.

This removes retained application records. It does not promise secure erasure of SQLite free pages, WAL files or backups. Already admitted publication viewers are denied on their next read. Content already rendered in a browser cannot be recalled.

Run `node --import tsx --test tests/artifact-deletion.test.ts tests/deletion-form.test.ts` for deletion contracts and `pnpm build && node --import tsx tests/artifact-deletion.browser.proof.ts` for the actual panel path.
