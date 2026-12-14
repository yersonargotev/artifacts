# Artifacts REST

`createArtifactRestApp(config, store)` returns a Fetch handler. It does not import or construct MCP. The caller supplies the canonical artifact store and the existing bearer resource configuration. Build compiled JavaScript, declarations, and tarballs with `pnpm build:packages`. Install the generated contracts, config, db, artifacts, and rest tarballs together in an external server project. The [repository instructions](https://github.com/yersonargotev/artifacts/blob/5ccb12e7cb9711c7919171602b3af7006e8bc6cc/README.md#use-the-standalone-cli-or-rest-client) describe local installation.

The default portable tarballs keep the upstream registry native graph. Its inherited native statement-retention defect can block later local writes after a failed transaction control or warmed read. This profile does not contain the native correction.

For the private native-fixed profile, run `node scripts/prepare-native.mjs` and `pnpm build:packages:native` on the intended deployment platform. Install the tarballs from `dist/packages-native-fixed/tarballs` together with ordinary `npm install --ignore-scripts`. The private tarball filenames identify the build target. The DB package bundles the unchanged SDK, Drizzle, and the corrected native runtime graph. It needs no consumer compiler, preload, installation script, or producer path. The native inventory cannot be published by the public release command.

Native preparation currently supports macOS arm64 and Linux x64 with glibc. The build manifest records the actual OS, CPU, libc version, N-API requirement, tools, and binary hash. Older Linux libc baselines, other targets, and replica recovery remain unverified. The [native guide](../../native/libsql/README.md) gives the complete requirements and retained limits.

```ts
import { createArtifactRestApp } from '@artifacts/rest';

const fetch = createArtifactRestApp({
	resource: 'https://artifacts.example',
	issuer: 'https://accounts.example/api/auth',
	clientId: process.env.MCP_INTROSPECTION_CLIENT_ID,
	clientSecret: process.env.MCP_INTROSPECTION_CLIENT_SECRET,
}, store);
```

An optional third argument, `{ reportError }`, receives every unexpected error behind a 503 `unavailable` response, including a failed token introspection. Expected outcomes, such as an `ArtifactError`, invalid input, or a rejected token, are never reported. The response does not change. Pass `console.error` or an error tracker's capture function.

The canonical REST resource is the `API_URL` origin. Routes live at `${API_URL}/v1`. MCP uses the same origin with `/mcp` as its separate OAuth resource. Request a token for the REST origin when calling this adapter. Direct consumers need no MCP session. The default `artifacts-api` Worker composes both adapters over one store.

`pnpm dev:rest` starts the REST-only Node listener using `DATABASE_URL`, optional `DATABASE_AUTH_TOKEN`, `AUTH_URL`, `API_URL`, `MCP_URL`, `PUBLISH_URL`, both introspection credentials, and the existing `MCP_PORT` and `MCP_BIND_HOST` variables. `MCP_PORT=0` binds any free port, and the startup line reports the bound port once the listener accepts connections. `API_URL` must be an origin, and `MCP_URL` must be the same origin followed by `/mcp`. Without `API_URL`, older configurations retain `MCP_URL` as the REST resource and expose `${MCP_URL}/v1`. This entry point reads explicit environment variables and does not load `.env`.

## Routes

Paths below are relative to `${API_URL}/v1`.

| Method | Relative path | Input |
| --- | --- | --- |
| GET | `/identity` | None |
| POST | `/artifacts` | Complete create command |
| GET | `/artifacts` | `limit`, `cursor`, `project` |
| GET | `/artifacts/:artifactId` | `revisionId`, `response` |
| GET | `/lookup` | `slug`, optional `project`, `revisionId`, `response` |
| GET | `/search` | `query`, optional `project`, `limit`, `cursor` |
| GET | `/library` | `q`, `status`, `project` or `unfiled`, `cursor` |
| POST | `/batch` | Complete batch command |
| POST | `/edit` | Complete edit command |
| PUT | `/artifacts/:artifactId` | Complete update command |
| GET | `/artifacts/:artifactId/history` | `limit`, `beforeSequence`, `response` |
| PUT | `/artifacts/:artifactId/publication` | Complete publish command |
| POST | `/artifacts/:artifactId/preview` | `{}` or `{ "revisionId": "..." }` |
| PUT | `/artifacts/:artifactId/project` | Complete move command |
| GET | `/artifacts/:artifactId/shares` | None |
| POST | `/artifacts/:artifactId/shares` | `{ "requestId": "...", "email": "ana@example.com" }` |
| DELETE | `/artifacts/:artifactId/shares/:shareId` | `{ "requestId": "..." }` |
| GET | `/artifacts/:artifactId/revisions/:revisionId/export` | None |
| GET | `/projects` | None |
| GET | `/shared` | None |

`response` on reads, lookups, create, update, and edit is `lean`, `full`, or `compact`, and on history `lean`, `full`, or `summary`. An omitted `response` means `lean`: each `data:` URI longer than 1024 bytes becomes `elided:sha256:<hex>:<bytes>`, and each attachment outside the design boards becomes `{ path, mediaType, encoding, sha256, size }` without `data`. Use `response=full` to read the stored bytes. Create and update bodies accept the lean form and the server restores it from the previous revision. The [store README](../artifacts/README.md#response-modes) defines the rules.

Command bodies use the existing strict contracts and require `Content-Type: application/json`. Update, publish, and move bodies include `artifactId`, which must match the route. An edit body addresses its artifact by `artifactId` or by `project` and `slug`, like `/lookup`, so it has its own collection. Share and unshare bodies omit route identifiers and reject them as unknown properties. Unknown or repeated query parameters fail. Sharing routes and `/shared` accept no query parameters. Body streaming stops after 8 MiB. Create and share return 201, including receipt replays. Unshare returns 204 with an empty body. Other successes return 200. All protected responses use `Cache-Control: no-store`.

```sh
curl --fail-with-body "$ARTIFACTS_SERVER/v1/identity" \
	-H "Authorization: Bearer $ARTIFACTS_ACCESS_TOKEN"
curl --fail-with-body "$ARTIFACTS_SERVER/v1/artifacts" \
	-H "Authorization: Bearer $ARTIFACTS_ACCESS_TOKEN" \
	-H 'Content-Type: application/json' --data-binary @create-command.json
```

## Projects

A create command accepts an optional `project` name. Every artifact response and list item includes `project`, a name or null. A name that matches an existing project of the owner regardless of letter case reuses its stored spelling. `GET /artifacts?project=NAME` lists only that project's artifacts. `GET /artifacts` returns items newest first by creation time, then by artifact ID. `nextCursor` is an opaque string or null; pass it back unchanged as `cursor`. A cursor keeps working after its artifact is deleted. A malformed cursor, including a plain artifact ID from before this order, returns 400 `invalid_input`.

A move command is `{ "requestId": "...", "artifactId": "...", "project": "Beta" }`. Use `"project": null` to remove the artifact from its project. The result is `{ "artifactId": "...", "project": "Beta" }` with the stored spelling. A move never creates a revision or changes the publication. Moving to the current project succeeds without change.

`GET /projects` returns `{ "items": [{ "name": "Beta", "artifactCount": 1 }] }`, ordered by name without regard to letter case. Projects exist only while they contain artifacts, so the list has no empty entries and no pagination.

## Slugs

A create command accepts an optional `slug` such as `concepts/rag`. Every artifact response and list item includes `slug`, a name or null. A used slug in the same project fails with 409 `slug_conflict`, and `details` names `slug`, the stored `project`, and the holder's `artifactId`. The move body of `PUT /artifacts/:artifactId/project` takes `project`, `slug`, or both. An omitted field keeps its value and `null` clears it. The move still returns `{ artifactId, project }` and fails with the same 409 `slug_conflict` when the target project already uses the target slug.

`GET /lookup?project=NAME&slug=SLUG` returns the same artifact read as `GET /artifacts/:artifactId`, with the same optional `revisionId` and `response`. An omitted `project` reads artifacts without a project. A lookup with no matching owned artifact returns 404 `not_found`. The lookup has its own collection because a slug such as `history` or `concepts/rag` would otherwise collide with the ID-addressed `/artifacts/:artifactId/...` routes.

## Search

`GET /search?query=TEXT` searches the caller's owned artifacts at their head revision. Markdown and text match by title, description, and content. HTML and pages match by title, description, and visible text, without tags, attributes, scripts, or styles. A design matches by title and description only. Every whitespace-separated term must match, letter case and accents are ignored, and operators or punctuation in the query are treated as text, so input such as `"foo" OR NEAR(` never fails with a syntax error. Attachments, older revisions, and artifacts shared with the caller are not searched. Optional `project` limits results to one project, matched regardless of letter case. `limit` is 1 to 25 and defaults to 10. The response is `{ items, nextCursor }`; pass `nextCursor` as `cursor` for the next page. Items are `{ artifactId, project, slug, title, snippet, rank }`, ordered by `rank` and then `artifactId`. `rank` is the FTS5 `bm25` score, where lower is more relevant, and `snippet` is an excerpt with each match wrapped in `**`. A missing or blank `query`, an unknown or repeated parameter, or a malformed `limit` or `cursor` returns 400 `invalid_input`.

For an origin resource, the metadata URL is `${API_URL}/.well-known/oauth-protected-resource`. MCP metadata lives at `${API_URL}/.well-known/oauth-protected-resource/mcp`. Each document identifies its own exact OAuth resource. Check the REST document's `resource` field against the configured API origin. REST route challenges omit `resource_metadata` because those route URLs differ from the OAuth audience.

## Library

`GET /library` serves the panel's library query, the same list that Modo lectura at `/` shows. The response is `{ items, nextCursor, counts, total, unfiled, projects }`. `items` holds up to 25 owned artifacts in the panel's update order: newest head revision first, then by artifact ID. Each item is `{ artifactId, title, description, kind, project, slug, head, publication }`. `head` is `{ revisionId, sequence, createdAt }`. `publication` is `{ state: "unpublished" }` or `{ state: "published" | "pending", url, version, revision }`, where `revision` is the published one.

`q` matches part of the head title or the artifact ID, ignoring ASCII letter case. `status` is `all`, `published`, `unpublished`, or `pending` and defaults to `all`. `project` limits the list to one project, matched regardless of letter case. `unfiled=true` limits it to artifacts without a project. `counts` holds `all`, `published`, `unpublished`, and `pending` for the search and scope and ignores `status`, so it can label every status tab. `total`, `unfiled`, and each `projects` entry, `{ name, count, published, pending, updatedAt }` ordered by name, count the whole workspace. A project with no artifacts returns no items and zero counts.

`nextCursor` is an opaque string or null on the last page. Pass it back unchanged as `cursor` with the same other parameters. An unknown `status`, a malformed `cursor`, a `q` longer than 256 characters, an `unfiled` other than `true` or `false`, `project` together with `unfiled=true`, and an unknown or repeated parameter return 400 `invalid_input`.

## Batch

`POST /batch` applies 1 to 25 create, update, edit, and move operations as one all-or-nothing command and answers 200 with the receipt. Each operation is `{ op: 'create', snapshot, project?, slug? }`, `{ op: 'update', snapshot, expectedRevisionId? }` addressed by exactly one of `artifactId` or `slug`, with `project` only alongside `slug`, `{ op: 'edit', edits, metadata?, theme?, expectedRevisionId? }` with the same address and the fields of an edit, or `{ op: 'move', project?, slug? }` addressed by exactly one of `artifactId` or `from: { project?, slug }`. A move takes the `move` fields: it needs `project`, `slug`, or both, an absent field keeps its value, and `null` clears it. A slug may name a page created earlier in the same batch, and later operations address a moved page by its new slug. `expectedRevisionId` must equal the head at that point in the batch, and it may be omitted only for a page that an earlier operation in the batch created or updated, whose revision ID the caller cannot know. An update snapshot may be lean and is restored from the head before that operation. An edit applies its replacements on the server to the head at that point in the batch, including a page that an earlier operation created or updated. Operations run in order, and the first failure commits nothing: its error, such as `conflict` with `currentRevisionId`, `edit_mismatch` with `editIndex`, `slug_conflict`, or `not_found`, carries `index`, the 0-based position of the failing operation. Each snapshot, an edited one included, keeps the 1 MiB and 32-file limits, and the snapshots the batch writes have a 4 MiB ceiling of decoded content and metadata. The result is `{ results: [{ index, artifactId, revisionId }] }`, one entry per operation. A move creates no revision, so its `revisionId` is the head it left in place. The batch writes one receipt: the same `requestId` returns it, and a changed batch fails with `request_conflict`. Search reflects the batch when it commits. A batch never publishes. The error's `details` carry the `index` with the usual status for its code.

## Edit

`POST /edit` changes part of an owned artifact on the server and answers 200 with the same artifact receipt as an update, projected by `response` like an update: `lean` by default, `full`, or `compact`. The body is `{ requestId, artifactId | { project?, slug }, expectedRevisionId, edits, metadata?, theme?, response? }`. `edits` is an ordered list of up to 100 replacements `{ old, new, all? }` on `content.text`. Each `old` is nonempty and must appear exactly once in the text at that point, or at least once with `all: true`, which replaces every occurrence. `new` must differ from `old` and is inserted literally. Replacements apply to the text a lean read shows, so `old` and `new` may carry its markers; a marker that matches no `data:` URI in the head returns 422 `unresolved_elision` and writes nothing. Optional `metadata` changes `title`, `description`, or `custom` and keeps the fields it leaves out. Optional `theme` `{ name, accent?, shape? }` replaces the look of a page or Markdown, drops any stored direction, and writes a revision with the same text; `html`, `text`, and `design` reject it. Sending `direction` fails with `invalid_input` that asks for `theme`, and writes nothing. Give at least one edit, a metadata change, or a theme. Files and the content kind never change; use `PUT /artifacts/:artifactId` for those. A failed replacement writes nothing and returns 409 `edit_mismatch` with `details` `{ editIndex, reason, count }`, where `reason` is `not_found` or `ambiguous`. A stale `expectedRevisionId` returns 409 `conflict` with `currentRevisionId`, and an edited snapshot past 1 MiB returns 400 `invalid_input`. The edit has the same receipt, history, and search indexing as an update.

## Sharing

Only an artifact's owner can create, list, or revoke its shares. All three routes require `artifacts:publish`, including GET. An email is trimmed and lowercased. Sharing the same email again returns the existing share. A share has `shareId`, `artifactId`, `kind: "email"`, `value`, and `createdAt`. Listing returns `{ "items": [share] }`.

A verified guest whose email matches a share can open the published revision. A share on an artifact that has never been published waits until publication. Revoking a share denies the guest's next read. Sharing does not grant access to owner history, export, editing, or share management.

`GET /shared` lists the artifacts that other owners shared with the caller's verified email and have published. It requires `artifacts:read`, not ownership. The response is `{ "items": [{ "artifactId": "...", "title": "...", "ownerName": "...", "url": "..." }] }`, ordered by newest share and then artifact ID, with no pagination. `title` is the published revision's title, `ownerName` is the owner's display name, and `url` is the protected publication. The caller's own artifacts, including ones shared with their own email, and shared artifacts that have no publication are omitted. Items never carry the owner's ID, email, project, slug, draft title, or share roster.

The typed client's `share` and `unshare` methods accept complete commands with route identifiers. `listShares` accepts `{ artifactId }`. The client projects the short HTTP bodies, validates returned shares, and resolves `unshare` with `undefined` only after an empty 204 response.

## Preview grants

`POST /artifacts/:artifactId/preview` returns 200 with `{ "url": "...", "revisionId": "...", "expiresAt": "..." }`. The body is `{}` for the default revision or `{ "revisionId": "..." }`. The owner gets the head revision by default and may name any retained revision. A user the artifact is shared with gets only the published revision; another revision, or an artifact without a publication, returns 404 `not_found`. `url` points at `/preview` on the publication origin and carries a single-use code that expires at `expiresAt`, at most 60 seconds later. Opening it in a WebView or browser sets an encrypted preview cookie for that artifact and redirects to `/p/:artifactId/r/:revisionId`. That page frames the revision with the same content route, sandbox, policy, and connection allowlist as a publication, and draws no publication header, so the app supplies its own. The revision's attachments download from `/p/:artifactId/r/:revisionId/files/<path>` with the same headers and checks as a publication's attachments. An engine without a verified connection allowlist, such as the iOS or Android WebView, gets the script-free rendering, as Safari does, and an HTML revision then carries the "Vista sin interactividad" notice above its frame. A redeemed or expired code, a repeated parameter, or a redeem that a link from another site starts (`Sec-Fetch-Site: cross-site` or `same-site`) answers 403.

## Invitations and admission limits

A share POST accepts optional `notify` and literal `requireNew: true`. Omitted fields remain omitted in receipt hashes. An explicitly supplied `notify: false` is a different command argument from absence. `requireNew` rejects an existing grant atomically with HTTP 409, `conflict`, and `details.reason: "share_exists"`. Exact receipt replay returns the original result even if that grant was later revoked.

With `notify: true`, a successful 201 adds one immutable notification disposition.

```json
{"status":"requested"}
{"status":"skipped","reason":"disabled"}
{"status":"skipped","reason":"rate_limited","retryAt":"2026-10-26T00:00:00.000Z"}
```

`requested` records a budget reservation committed atomically with the share and its receipt; the bounded send attempt starts after commit. It does not confirm provider acceptance or mailbox delivery. A crash before the attempt can lose the email. Rejection, timeout, revoked access, or a failed optional lookup preserves the successful access result. Exact retries never start another attempt. A fresh request for existing access can request another invitation once 24 hours have passed since that share's last invitation. Before then it is skipped as `rate_limited`, with `retryAt` 24 hours after the last invitation, and it reserves nothing.

Each owner has 100 invitation reservations per UTC day, based on database time. Revoke, artifact deletion, delivery failure, and crashes do not refund reservations. New grants have caps of 100 per artifact and 1000 per owner. Growth beyond a cap returns HTTP 409 with `details.reason: "share_limit"`, `scope: "artifact"` or `"owner"`, and `limit`. Existing grants remain fully listable, reusable, and revocable, including legacy rows above the caps. List items never include notification dispositions.

## Storage quota and rate limits

Each owner retains at most 256 MiB of decoded content and metadata across the revisions of their artifacts, counted as the 1 MiB revision limit counts it. A create, update, edit, or batch that would pass the quota returns 413 `storage_quota` with `details.used`, `details.requested`, and `details.limit` in bytes, and commits nothing. Deleting an artifact frees the bytes of its revisions.

Each user has 120 requests a minute across REST and MCP, and at most 30 of them can be writes. A write is any route that requires `artifacts:write` or `artifacts:publish`. A request past either limit returns 429 `rate_limited` with a `Retry-After` header in seconds, and `details` holds `kind` (`request` or `write`), `limit`, `windowSeconds`, and `retryAfter`. A window lasts 60 seconds from the first request after the previous window ended. A refused write still counts as a request. A refused request changes nothing, so retry the exact command after `Retry-After`.

## Errors and retries

Errors have the shape `{ "error": { "code": "conflict", "message": "Artifact head changed", "details": { "currentRevisionId": "..." } } }`. Invalid input returns 400, missing authentication 401, forbidden access 403, missing owned objects 404, conflicts 409, a lean write with an unresolved marker or elided file 422 `unresolved_elision`, oversized requests and writes past the storage quota 413, too many requests 429 with `Retry-After`, unsupported content types 415, unsupported methods 405 with `Allow`, and unavailable dependencies 503.

Every bearer request verifies signature, claims, and fresh introspection. Artifact reads, lookups, artifact lists, the library, search, projects, the shared list, and preview grants require `artifacts:read`. Create, update, edit, move, and batch require `artifacts:write`. Publication and every sharing route require `artifacts:publish`. A missing scope returns 403 with JSON code `forbidden`, `details.requiredScopes`, and a `WWW-Authenticate` challenge containing `insufficient_scope`. The store independently verifies scopes and live sessions before receipt lookup.

Retry a mutation with its exact complete command. Preserve omitted response fields, request ID, snapshot or replacements, and expected versions. While the artifact exists, an exact retry returns the original receipt, which can describe an older head or publication. Read fresh state separately. A conflict requires a deliberate new command, not a changed retry.

REST and MCP use the same sharing receipts. An exact share retry returns its historical share even after that share has been revoked. Replaying that command does not restore access. An exact unshare retry still returns 204 after removal. A new unshare command for a missing share returns 404. Changing the arguments of a reserved request ID returns 409 `request_conflict`. Email normalization applies before receipt comparison.

Export returns the store's deterministic ZIP bytes with `Content-Disposition`, `X-Artifact-SHA256`, and `X-Content-Type-Options: nosniff`. The HTTP adapter does not rebuild archives.

Permanent deletion from the panel invalidates historical content-bearing receipts. An exact create, update, publish or move retry for a deleted artifact returns `not_found`; request identity remains reserved, so a changed command still returns `request_conflict` and an old create cannot recreate it. Live-session and scope checks still precede replay. This package exposes no deletion operation.
