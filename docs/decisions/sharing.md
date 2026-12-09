# Email shares for published artifacts

## Problem and decision

An owner needs to let one specific person view a published artifact without handing over the owner's account. The owner shares the artifact with an exact email address. An `artifact_share` row records that grant. The invited person signs in with that verified address and opens the existing publication URL. Revoking the share deletes the row, so the next request is denied.

Signed public links were rejected because a forwarded link leaks and cannot be revoked per person. Domain shares were deferred to the enterprise plan, as the last section explains.

## Matching rules

An email share matches when the viewer's email is verified and equals the share value. `share` trims the address, lowercases it, and requires a valid address of at most 254 characters before it stores anything. Every stored value is lowercase, so a match compares the viewer's lowercased email with the stored value.

## What a viewer sees

A viewer sees the published revision, its attachments, and the owner's display name. The display name is the only owner account detail in the guest projection. History, export, editing, project moves, owner IDs, email, and other account details stay owner-only.

`readPublished` returns a `SharedRead` to a viewer who is not the owner. It contains the artifact ID, `ownerName`, the publication (revision ID, version, and URL), and the published revision's ID, creation time, SHA-256, and snapshot. The store builds it from an allow-list, so a field added to `ArtifactRead` later does not reach viewers by default. It leaves out these fields:

- `ownerId` and the revision's `authorUserId`, which both identify the owner's account.
- `headRevisionId`, which would reveal unpublished work.
- `project`, the owner's library folder. The owner's page links to it; a viewer's page has no project link.
- The revision's `parentRevisionId` and `sequence`, which describe the history.
- The revision's `authorClientId`, the OAuth client the owner wrote with. A CLI or MCP registration ID is stable across the owner's artifacts, so it works as a pseudonym for the owner.

The snapshot stays whole, including `metadata.custom`, because it is what the owner published. The publication version stays because it tells the owner and the viewer which publication they are discussing.

The owner keeps receiving the full `ArtifactRead`, unchanged in content and key order. The publication page renders the project link, the `Revisión N` label, and the `Cliente autor` row only for that shape.

`listSharedWithMe` returns separate `SharedArtifactSummary` values with only artifact ID, published title, normalized owner display name, and publication URL. It authorizes `artifacts:read` and the live session, then joins current verified email shares to current publications and their actual revisions. It excludes self-owned artifacts, including self-shares, and orders all results by newest share then artifact ID. The query uses the recipient index and never selects the private draft title, owner ID, email, project, or share roster. REST serves the same collection at `GET /v1/shared`, and the typed client's `listSharedWithMe` parses it with the contracts schema. The panel renders this separate collection only on the unfiltered root first page. Owner filters and counts keep describing owned artifacts.

## Guest scopes

Only the owner writes. With `ALLOW_GUEST_ACCESS=true`, a guest signs in to read what is shared with them and nothing else. When a guest approves a client on the consent page, the authorization server drops `artifacts:write` and `artifacts:publish` from the requested scopes. The token then carries at most `openid profile offline_access artifacts:read`.

The store checks again on every command that needs `artifacts:write` or `artifacts:publish`, and answers `forbidden` to a guest. Consent alone is not enough, because the panel acts with every scope and a token issued before this rule can still carry the owner scopes. A guest therefore cannot create, update, move, delete, publish, or share.

Admission rests on the owner address or a current share. Owning an artifact does not admit anyone, so an artifact that a guest created before this rule does not keep that guest signed in. Co-authors would need an explicit author list, which does not exist.

## Viewer authorization

`canView(connection, userId, artifactId)` returns the artifact row when the user owns the artifact, or when the user's email is verified and equals an email share of that artifact. It returns nothing otherwise, including for a missing artifact. One query does both checks: the owner comparison, or a correlated `EXISTS` that reads the user by primary key and the share through `artifact_share_value_idx` on all three columns. The owner branch does not read `email_verified`, so an owner with an unverified email keeps access, and an owner who shares with their own address still gets the owner shape.

Verified means that the viewer's `user` row has `email_verified = 1` when the request runs. The comparison uses `lower(user.email)`. Better Auth already stores emails in lowercase and this deployment disables email changes, so the lowercase call only matters for rows written outside Better Auth. SQLite's `lower()` folds ASCII only. Share values pass zod's ASCII-only email check, so an account email with other letters never matches a share. Users cannot set `email_verified` themselves. Sign-up writes false, `/update-user` ignores the field, and no verification sender is configured, so S6 (email-code sign-in) is the first production path that sets it.

The publication and preview methods call `canView` inside their own transaction on every call:

- `issuePublicationGrant` returns `not_found` when `canView` fails or the artifact has no publication.
- `consumePublicationGrant` returns `invalid_grant` when `canView` fails for the grant's user. A pending grant issued before a revocation therefore cannot become a viewer.
- `readPublished` checks the live session first, then `canView`, then the publication and the pinned revision. A failure returns `forbidden` for a dead session and `not_found` otherwise.
- `issuePreviewGrant` returns `not_found` when `canView` fails, and for a non-owner when the requested revision is not the published one. `consumePreviewGrant` returns `invalid_grant` like `consumePublicationGrant`. `readPreview` gives a non-owner the revision only while it is still published.

No cookie, grant, viewer, or cache holds an email, a verification state, or an access decision. A revocation, an unverified email, or a deletion therefore denies the next request.

A denied user sees one of two fixed results. A fresh open goes through the panel's `/publication/open`, which answers `404` with `No se puede abrir este artefacto.` A request that still carries a viewer cookie gets `403` from the publication Worker with `Tu sesión o esta publicación ya no están disponibles.`, and the Worker clears that artifact's viewer cookie. The Worker always reads the current publication and compares a content or file request's revision itself, so a link to a revision that a republish replaced answers `404` and keeps the viewer cookie. Error messages never reach the browser.

The publication Worker parses the read response as either the owner shape or the shared shape, each strictly. It still compares `ownerId` with the viewer's user ID when the response has the owner shape. That check costs nothing and turns a store bug that sends the owner shape to a viewer into a `503` instead of a page with the owner's project.

## Managing shares

Only the owner manages shares, under the `artifacts:publish` scope. `share`, `unshare`, and `listShares` check the scope and the live session first, then ownership. A non-owner gets `not_found`, as with every other owner-only command, so the response does not reveal that another owner's artifact exists.

`share` and `unshare` commit an owner-scoped `requestId` receipt in the same transaction as the write, like the other mutations. The receipt hashes the normalized input. A retry that sends `Ana@Example.com` under the same request ID as `ana@example.com` replays the same receipt.

Sharing an address that already has a share returns the existing share with its original ID and creation time. The unique index on `(artifact_id, kind, value)` turns a concurrent duplicate insert into a no-op. `unshare` takes the artifact ID and the share ID. It returns `not_found` when that artifact has no share with that ID, unless its request ID replays an earlier `unshare`. `listShares` is a read, so it takes no request ID. It returns the artifact's shares ordered by kind and value.

MCP exposes the three methods as `artifacts_share`, `artifacts_unshare`, and `artifacts_shares_list`. Each tool returns the store result as structured content and reports a store error as `{ error, message, ...details }`, like the other tools. A token without `artifacts:publish` therefore gets `forbidden` with `requiredScope: "artifacts:publish"`. The HTTP `insufficient_scope` challenge applies only to the identity scope that every MCP request needs. `artifacts_unshare` sets `destructiveHint: true` because it removes a person's access, so a host can ask the user before it runs.

## Lifecycle

No unpublish operation exists. A share on an artifact that the owner never published is kept, and its viewers get 404 until the owner publishes it. Publishing a new revision keeps every share, and the viewer sees the new revision at the same URL.

While the artifact exists, a share receipt keeps the address even after `unshare`. The receipt keeps its original result and the hash of its input, so a retry gets the original answer.

Deleting an artifact deletes its shares through the foreign-key cascade. In the same transaction, the delete command rewrites every receipt whose result names the artifact. It replaces the result with a deletion marker and clears the payload hash. After the delete commits, no share row or receipt row for that artifact holds the address or a hash of it. A later request under one of those request IDs gets `not_found` with any arguments, because the store can no longer compare them. The delete command's own receipt is the exception. The delete writes it after the rewrite, so it keeps its hash and its `{ artifactId }` result. An exact delete retry replays success, and a delete retry with changed arguments gets `request_conflict`. This covers the logical rows only. SQLite can keep the deleted bytes in free pages and in the write-ahead log until it overwrites them.

An `unshare` or a delete that removes an address's last share revokes that guest in the same transaction. When the address is no longer admitted, the store deletes every central session of the accounts that carry it, along with their OAuth access tokens, refresh tokens, and consents. The panel sessions and pending publication grants go with the central sessions through their foreign keys. A guest who still holds another share, or uses the owner address, keeps every credential. A later share therefore admits the guest only after a new sign-in. Without this revocation the inert credentials would work again as soon as the address regained admission.

## Domain shares are an enterprise feature

A verified address at a domain proves control of one mailbox, not membership in a company. Domain shares therefore wait for organizations that verify their domains. When they arrive, these rules hold:

- The organization proves control of the domain with a DNS TXT record.
- Free-mail domains never match.
- A domain matches exactly. Subdomains do not match.
- `domain` becomes a second value of `artifact_share.kind`. Email shares do not change.

`kind` is a Drizzle enum on a text column, not a SQL check constraint. Adding `domain` changes the TypeScript type and needs no table rebuild. Existing email rows and their unique index stay valid.

## Schema and rollout

Migration `0003` creates `artifact_share` with two indexes and changes no existing rows. The unique `artifact_share_value_idx` on `(artifact_id, kind, value)` serves the owner's list and the check for one artifact. `artifact_share_recipient_idx` on `(kind, value)` serves the lookup of every artifact shared with one address. `created_by` records who created the share.

The share schemas, `sharedReadSchema`, and the `Share` and `SharedRead` types live in `@yargote/artifacts-contracts` with the other domain schemas, next to `artifactReadSchema` and `viewerSchema`. They are additive exports.

The publication Worker parses the panel's internal read strictly. Shared reads include the owner's display name. A blank stored name becomes `Usuario de Artifacts`; the owner's email never becomes attribution. The strict reader accepts a missing legacy name with the same generic label and still rejects unknown fields. The store always emits the actual normalized name. Owner reads and owner document output remain unchanged.

Release services run in the declared order `auth`, `mcp`, `view`, `panel`. The viewer deploys first because an old viewer rejects the added name with `503`. A new viewer accepts the old panel's missing name during the forward rollout. A failed viewer deployment stops before the panel. Rollback is coordinated and restores the panel before the viewer. Arbitrary independent component rollback is not supported. This contract needs no representation version header.

Every store call runs in a write transaction, because the libSQL driver opens `BEGIN IMMEDIATE`. Each viewer's document, content, and file request therefore waits for concurrent writers, as the owner's requests already did. Viewers multiply those reads. A read-mode transaction for `readPublished` is the fix if contention appears.
