---
name: artifacts-cli
description: Create, revise, inspect, publish, and export retained Artifacts through the artifacts CLI and REST API. Use when the user chooses the CLI or a terminal workflow for Artifacts. Exclude generic build artifacts and unrelated local files.
---

# Manage retained Artifacts with the CLI

Use the installed `artifacts` executable. Run `artifacts --help` and read [the command workflow](references/commands.md) before the first operation. With bundled skills support, `artifacts skills get artifacts-cli --full` returns this skill and its complete command reference. If the executable is unavailable, report that prerequisite. Do not substitute database writes or invent CLI results.

## Select the account and resource

Use the resource selected by the user. Service commands select `--server RESOURCE` before `ARTIFACTS_SERVER`, then the connection saved by a successful login in the selected private state directory. Ordinary command overrides do not replace that connection. Skills, themes, help, and version commands work offline without a server or login. Check installed help for saved-connection support. A resource is the canonical OAuth URL, such as `https://artifacts.example.test/mcp`. REST routes are below that resource at `/v1`. Do not infer a production connection from an example or silently switch to a local server.

Run `artifacts whoami` before the first mutation when the current identity is not established. Keep the selected resource and owner consistent throughout one operation. If login is needed, use `artifacts login --server RESOURCE`. The user authenticates in the browser. Do not collect their password or read another application's credentials. Never put tokens in command arguments, operation files, logs, or the final reply.

## Prepare retained content

A revision is a complete snapshot with `metadata`, `content`, and `files`. The command reference contains its JSON shape. Use the requested title, language, content, and attachments. Do not include unrelated files or credentials.

Create a page (`content.kind: "page"`) by default: semantic HTML composed from the platform's components, which the platform renders with the artifact's theme. Use `html` or `design` only where the design skill calls for a Document: an interactive tool that needs scripts, a bespoke look the user asks for, or several HTML boards in one canvas, which follows the design skill's `references/canvas.md`. A Document's HTML is self-contained: inline styles and scripts and embed required assets as data URLs. External requests, CDN dependencies, relative executable assets, forms, browser storage, and multi-file websites are unsupported. Attachments are downloads, not importable website resources. Markdown renders without scripts, and text displays inertly.

Keep the whole revision within 1 MiB of decoded content, metadata, attachment paths, media types, and attachment bytes. At most 32 attachments are accepted. Base64 changes wire size, not the decoded limit. If required content exceeds a limit, explain the constraint without silently removing it.

All revisions of the owner's artifacts share a 256 MiB storage quota. A `storage_quota` error, status 413, reports `used`, `requested`, and `limit` in bytes. Report it, because only the user can free space by deleting artifacts. A `rate_limited` error, status 429, changed nothing. Wait `retryAfter` seconds, then run `artifacts retry REQUEST_ID`.

Before writing or restyling a page, HTML, or design boards, run `artifacts skills get artifacts-design --full` and follow it. It owns the choice between a page and a Document, the page components and theme, and a Document's typography, embedded fonts, color, layout, and rendered checks. A page needs no fonts, CSS, or local checks: saving validates it, and an `invalid_input` error names each element or attribute to fix with its line and column. For a Document, finish the design skill's checks before saving when browser tools are available. A successful CLI write proves persistence, not visual quality or browser compatibility. Interactive HTML follows the server's Chrome policy; do not promise it in every browser.

## Create or revise

Create a draft when the user asks to save new content. Leave out `content.theme` unless the user asks for another look: the server stores the default Catppuccin theme. `artifacts themes` lists the themes with their accents and shapes. A theme is `{ name, accent?, shape? }`. `content.direction` is a legacy read format that every write rejects. Use a complete snapshot file and retain the CLI's request ID and operation record until its outcome is known.

Resolve an existing artifact by its supplied ID, an observed publication URL, or a paginated list. If several results match, ask which one the user means. Read its current head before editing. Reads are lean: large `data:` URIs appear as `elided:sha256:<hex>:<bytes>` markers and attachments as their digest and size. Use `read --response full` only when you need the bytes themselves.

Use `edit` to revise an artifact. Write exact replacements `{ old, new }` copied from the text you read into an `--edits` file, with optional `metadata` or a new page or Markdown `theme`, and pass the observed `headRevisionId` as `--expected-revision`. The server applies them, so the command never resends the snapshot, its embedded fonts, or its attachments, and every field you do not replace survives. Each `old` must appear exactly once; add surrounding text to make it unique, or set `all: true` to replace every occurrence. An `edit_mismatch` error wrote nothing and names the `editIndex` that matched nothing or several times; read again and fix that replacement. Add `--response compact` to `edit` and `update` unless you need the new content back. Stdout still carries the new `headRevisionId` for the next edit or `publish`, but not the text of a long page again. Use `update` with a complete next snapshot only to change the attachments or the content kind, or to rewrite most of the content, and preserve the metadata, custom JSON, and attachments the user did not ask to change. To convert a Document to a page when the user asks, rewrite its content in the page vocabulary and update it with `kind: "page"`; the server stores the default theme unless you pass one. Changing the attachment list replaces that inventory; an empty list removes all attachments. An edit or an update creates a retained revision and does not change the published revision.

## Organize projects

When the user names a project for new content, add `--project NAME` to `create`. Run `artifacts projects` first when an existing project may already fit. A name matching an existing project regardless of letter case joins it and keeps the stored spelling. Do not invent a project the user did not ask for. Use `list --project NAME` to find artifacts in a project.

When the user names a page, add `--slug SLUG` such as `concepts/rag` to `create`, and read it later with `read --project NAME --slug SLUG`, or `read --slug SLUG` for an unfiled page, instead of listing for its ID. Omit the `.md` suffix. A `slug_conflict` error names the `artifactId` that already holds the slug in that project. Rename a page with `move ID --slug SLUG` and clear its slug with `move ID --no-slug`. A move to another project keeps the slug, and a move into a used slug fails with `slug_conflict` without changing anything.

To find a page by what it says, run `artifacts search QUERY`, optionally with `--project NAME`, instead of listing and reading every artifact. Every term must match, and letter case and accents are ignored. Read a hit by its `artifactId`, or by `--project` and `--slug` when it has a slug. Search covers owned artifacts at their head revision. Markdown and text match by title, description, and content. HTML and pages match by title, description, and visible text, without tags, attributes, scripts, or styles. A design matches by title and description only. Attachments, older revisions, and shared artifacts are not searched.

To change several pages together, such as an ingest that creates pages and updates the index and log, or a reorganization that moves pages and renames their slugs, write one batch command file and run `artifacts batch --command FILE` instead of one command per page. To patch a page that already exists, such as appending to the log, use an `edit` operation with exact replacements instead of restating its full snapshot. All operations commit or none do, and a failure names the 0-based `index` of the failing operation. Fix that operation and send the corrected batch in a file with a new `requestId`, because the CLI already retained the failed one. A batch never publishes.

Use `move ID --project NAME` to file an existing artifact under a project and `move ID --no-project` to remove it from one. A move changes only the project. It creates no revision and leaves the publication unchanged. It is a retained mutation, so recover an uncertain move with `retry`. A project disappears when its last artifact leaves it.

## Publish deliberately

Publish when the user requests publication, a shareable artifact URL, or a change to the live artifact. Use the exact saved revision selected by the user or returned by the edit. Read the current publication version before preparing publication. Use zero only when the artifact is unpublished.

A published URL requires sign-in by the owner or a user whose verified email matches a current share. Publishing a historical revision leaves the draft head unchanged. Report the returned protected URL only after the publication succeeds.

## Share publication access

Check installed help for `share`, `shares`, and `unshare` support. These commands are available from `0.1.0-beta.6`. Share only when the user requests access for an exact email. Use `share ARTIFACT_ID --email EMAIL`; its result holds the normalized email and the `shareId`. Use the observed `shareId` with `unshare ARTIFACT_ID SHARE_ID` to revoke it. Unshare and its successful retry exit zero with empty stdout.

A matching signed-in user must have a verified email. Access covers the published revision and its attachments. History, export, editing, and project moves stay owner-only. A share before first publication remains stored and waits for publication. Add `--notify` when the user asks for an invitation email. Invited people can sign in with an email code when the server enables email.

Recover uncertain share or unshare results with `retry REQUEST_ID`. Replay confirms the original operation and does not establish current grants. An old share replay does not restore revoked access. An old unshare replay does not remove a deliberate new share. Verify current grants with `shares ARTIFACT_ID`.

When the user asks to notify an invited person, add `--notify` to `artifacts share`. Preserve that flag in the retained command and use `artifacts retry` after an uncertain response. Report `requested` as an invitation request, never as confirmed delivery. A skipped notification still grants access. A new deliberate share command can request another attempt for existing access, subject to the owner's daily allowance.

## Recover an uncertain write

The CLI retains complete mutations before sending them. After a connection failure or uncertain result, use `retry` with that retained request ID once. Keep the same resource, owner, request ID, response mode, snapshot, and expected versions. Do not rerun an edit or generate a new ID to repeat an operation whose outcome is unknown.

If the retry remains unavailable, report the uncertainty and retain the recovery record. A conflict stops the failed operation. Read the current state and report the concurrent change. Do not replace expected versions to force a write. A changed operation needs a deliberate new command and request ID.

A `request_conflict` means the ID was used with different arguments. Do not describe it as success. Authentication, validation, missing-artifact, and service failures likewise remain failures.

## Deliver

A successful command's stdout is the committed state. Create, update, and edit print the saved revision with its `sha256` and parent, publish prints the publication, and share prints the stored grant. Do not read again only to confirm a successful write. After a `retry` replay, read current state, because the receipt describes the original commit and another writer may have changed it since.

Retain successful create, update, edit, and publish stdout in private receipt files. When the user asks for proof in the panel or the protected publication, follow [the exact saved revision recipe](references/verify-retained.md) with those receipts. It also gives an installed-browser route when the complete verifier runtime is unavailable. Report persistence, local rendering, panel rendering, and protected publication separately. Input preparation is not a browser pass.

Follow list and history cursors when the request needs more than the first page. Export an explicit retained revision to the requested destination. The CLI checks the archive digest.

Report the title, saved revision, and draft or published state in the user's language. Link the actual export or returned protected publication URL. Distinguish persistence from any visual or browser checks that did not run. Keep local credential and session identifiers private.
