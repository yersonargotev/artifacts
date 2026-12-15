---
name: artifacts
description: Create, revise, publish, share, inspect, or export retained artifacts through the Artifacts MCP. Use for requests to save content in Artifacts, explain a topic with a visual page, publish an artifact, or share it with a person by email. Exclude generic build artifacts and unrelated file creation.
---

# Create and manage Artifacts

Turn the user's content into a retained artifact through the connected MCP. Save a draft when the user asks to create or edit. Publish when the user requests publication or a shareable artifact URL. Published URLs require an Artifacts login by the owner or by a person the owner shared the artifact with.

## Select the connection

Use `artifacts-cloud` unless the user selects another Artifacts connection. Its MCP endpoint is `https://artifacts-api.sparkydevs.com/mcp`. The dashboard is `https://artifacts.sparkydevs.com`.

Discover the tools exposed by that connection. Host prefixes vary. Match the underlying names in [the tool contract](references/tool-contract.md). Keep all calls for one operation on the same connection. Do not silently substitute the local `artifacts` server.

If tools or authentication are unavailable, report the missing connection or login. Do not simulate tool results or bypass MCP with database writes. Before the first mutation, call `whoami` if the connection's identity is not established in this session. Keep session identifiers out of the final reply.

## Prepare the snapshot

Read [the tool contract](references/tool-contract.md) before constructing tool arguments. A revision contains the complete `metadata`, `content`, and `files` snapshot. Reads, history, and write results are lean by default: large `data:` URIs appear as `elided:sha256:<hex>:<bytes>` markers and attachments as their digest and size.

Create a page (`content.kind: "page"`) by default: semantic HTML composed from the platform's components, which the platform renders with the artifact's theme. Use `html` or `design` only where the design skill calls for a Document: an interactive tool that needs scripts, a bespoke look the user asks for, or several HTML boards in one canvas. Choose Markdown or text when the user asks for those formats. Markdown renders without scripts, takes a theme like a page, and viewers can switch to its source.

Use the user's requested title, language, content, and files. Infer a descriptive title when none is given. Provide `description` and `files` even when they are empty. Do not include unrelated local files or credentials.

Keep a Document's HTML self-contained. Inline styles and scripts, and embed required assets as data URLs. External network requests, CDN libraries, relative executable assets, forms, persistent browser storage, and multi-file websites are unsupported. Attachments are downloads. They do not become resources the document can import. Compile a requested framework into self-contained HTML only if the result preserves the requested behavior and fits the limit.

Keep the full revision within 1 MiB of decoded content, metadata, file names, media types, and attachment bytes. Base64 expansion does not change the decoded limit. Use at most 32 attachments. If required content cannot fit, explain the limit without silently dropping content.

All revisions of the owner's artifacts share a 256 MiB storage quota. A `storage_quota` error reports `used`, `requested`, and `limit` in bytes. Report it, because only the user can free space by deleting artifacts. A `rate_limited` error changed nothing. Wait `retryAfter` seconds, then retry the exact call with the same `requestId`.

Interactive HTML follows the server's current Chrome compatibility policy. Other browsers render it without scripts. Do not promise interaction in every browser.

## Author the content

Before writing or restyling a page, HTML, or design boards, load the `artifacts-design` skill and follow it. It owns the choice between a page and a Document, the page components and theme, and a Document's typography, embedded fonts, color, layout, and rendered checks. A page needs no fonts, CSS, or local checks: saving validates it, and an `invalid_input` result names each element or attribute to fix with its line and column. For a Document, finish the design skill's checks before saving. When browser verification is unavailable, inspect the source and disclose that visual behavior remains unverified.

## Create or revise

For a new artifact, call `artifacts_create` with a unique `requestId` and the complete snapshot. Leave out `content.theme` unless the user asks for another look: the server stores the default Catppuccin theme. The tool descriptions list the themes with their accents and shapes. A theme is `{ name, accent?, shape? }`. `content.direction` is a legacy read format that every write rejects. Use its returned `artifactId` and `revision.id` for subsequent calls.

For an existing artifact, resolve the exact artifact before a write. Use the supplied ID or an observed publication URL. Otherwise, use `artifacts_list` and its cursors to find the intended artifact. When the user names a project, pass it as the `project` filter. If several artifacts match, ask which one the user means.

Call `artifacts_read` without `revisionId` to obtain the current head. Pass `response: "full"` only when you need the bytes themselves, such as an embedded image or an attachment you must copy or change. To change part of the content or metadata, call `artifacts_edit` with the observed `headRevisionId` as `expectedRevisionId`, a new `requestId`, and exact replacements `{ old, new }` copied from the text you read. The read is lean: each large `data:` URI appears as an `elided:sha256:<hex>:<bytes>` marker, and an `old` or `new` may include a marker exactly as returned, which keeps its bytes. The server applies them, so you never resend the snapshot, its embedded fonts, or its attachments. Each `old` must appear exactly once; add surrounding text to make it unique, or set `all: true` to replace every occurrence. Change `title`, `description`, or `custom` with `metadata`. If a replacement fails, nothing is written and `edit_mismatch` names its `editIndex` and whether it matched nothing or several times; read again, fix that replacement, and send the edit with a new `requestId`. An `unresolved_elision` result means a marker was changed or invented: copy it again as returned. Pass `response: "compact"` to `artifacts_edit` and `artifacts_update` unless you need the new content back. The result still carries the new `headRevisionId` for the next edit or a publication, but not the text of a long page again.

Use `artifacts_update` with the complete next snapshot only to change the attachments or the content kind, or to rewrite most of the content. To convert a Document to a page when the user asks, rewrite its content in the page vocabulary and update it with `kind: "page"`; the server stores the default theme unless you pass one. Preserve the metadata, content, and attachments the user did not ask to change. A lean snapshot can go back as read: the server restores each marker and elided attachment from the head.

An edit or an update creates a revision. It does not change the published revision. If the user asks to change the live artifact, publish the returned revision as part of that request.

## Organize projects

When the user names a project for new content, pass it as `project` to `artifacts_create`. Call `projects_list` first when an existing project may already fit. A name matching an existing project regardless of letter case joins it, so reuse the existing spelling in your reply. Do not invent a project the user did not ask for.

When the user names a page, such as a wiki page, pass a `slug` like `concepts/rag` to `artifacts_create` and read it later with `artifacts_read` and `{ project, slug }` instead of listing for its ID. Omit the `.md` suffix. A `slug_conflict` result names the `artifactId` that already holds the slug in that project; read that artifact and update it rather than creating another.

To find a page by what it says, call `artifacts_search` with a plain-text `query` and an optional `project` instead of listing and reading every artifact. Every term must match, and letter case and accents are ignored. Read a hit by its `artifactId`, or by `{ project, slug }` when it has a slug. Search covers owned artifacts at their head revision. Markdown and text match by title, description, and content. HTML and pages match by title, description, and visible text, without tags, attributes, scripts, or styles. A design matches by title and description only. Attachments, older revisions, and shared artifacts are not searched.

To change several pages together, such as an ingest that creates pages and updates the index and log, or a reorganization that moves pages and renames their slugs, call `artifacts_batch` once instead of one tool per page. Use an `edit` operation to patch a page, such as appending to the log, instead of restating its full snapshot. All operations commit or none do, and a failure names the 0-based `index` of the failing operation. Fix that operation and send the corrected batch. A failed batch leaves no receipt, so its `requestId` can be reused. A batch never publishes.

To file an existing artifact under a project, or to take it out of one, call `artifacts_move` with a new `requestId`, the `artifactId`, and the project name or `null`. To rename a page, pass `slug` instead, or `slug: null` to clear it. An omitted field keeps its value, so a move to another project keeps the slug. A move into a slug the target project already uses fails with `slug_conflict` and changes nothing. A move changes only the artifact's project and slug. It creates no revision and leaves the publication unchanged, so do not follow it with an update or publication. A project disappears when its last artifact leaves it.

## Publish the selected revision

Read the artifact to obtain its current publication version. Call `artifacts_publish` with the intended `revisionId`, the observed `publication.version` as `expectedPublicationVersion`, and a new `requestId`. Use zero when `publication` is null.

Use the saved revision selected by the user or returned by this operation. Publishing a historical revision does not move the draft head. Return the URL from the successful publication result. Do not describe that URL as anonymous or public access.

## Share with a person

To let a specific person view an artifact, call `artifacts_share` with a new `requestId`, the `artifactId`, and the email address the user gave. Never guess an address from a name. The result contains the `shareId` and the stored `value`, which is the address trimmed and in lowercase. Sharing an address that already has a share returns the existing share.

The person opens the same publication URL and signs in with an Artifacts account whose email is verified and equals the shared address. They see the published revision and its attachments. They never see the history, export, draft head, project, or owner account. If the artifact is not published, they get a not-found page until it is. Publishing another revision keeps every share, so they see the new revision at the same URL.

Call `artifacts_shares_list` with the `artifactId` to report who has access. To revoke access, call `artifacts_unshare` with a new `requestId`, the `artifactId`, and the `shareId` from the list. The person loses access on their next request. The three tools require `artifacts:publish` and work only on the user's own artifacts.

## Handle retries and conflicts

Keep a mutation's `requestId` and exact arguments until its outcome is known. After an ambiguous transport failure, retry that exact call once. Never use a new ID to repeat an operation whose outcome is unknown. If the result remains unavailable, report the uncertainty.

For changed arguments or a different command, generate a new `requestId`. A `request_conflict` means the ID was already used with different arguments. Do not disguise that failure as a successful retry.

An `artifacts_unshare` that fails with `not_found` under a new `requestId` means the share is already gone. Confirm with `artifacts_shares_list` before you report it.

On an edit, update, or publication `conflict`, read the current state. Report the concurrent change and leave the failed command stopped. Do not overwrite another revision or replace the expected version just to force success.

For permission, validation, missing-artifact, or service errors, report the tool's outcome. Do not claim the operation completed.

## Deliver

A successful result is the committed state. `artifacts_create`, `artifacts_edit`, and `artifacts_update` return the saved revision with its `sha256` and parent, `artifacts_publish` returns the publication, `artifacts_share` returns the stored share, and `artifacts_move` returns the stored project. Do not read again only to confirm a successful mutation. Read current state when the user asks for it or a conflict requires it.

For history, follow `nextBeforeSequence` when the user needs older revisions. For export, call `artifacts_export` with an explicit retained `revisionId`. Decode its base64 ZIP to the requested destination. Verify its SHA-256 before linking the local file. If the host cannot save files, report the export limitation without inventing a download URL.

Report the title, saved revision, draft or published status, and any address you shared or revoked in the user's language. Include the returned publication URL when published, or the dashboard when saved as a draft. Link an exported file only after writing and verifying it. Claim visual or browser checks only when you actually ran them.
