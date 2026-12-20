# State machines

This file lists every entity in Artifacts that moves between states. For each one it gives the states, the invariants that must hold, and a transition table that points at the code. The last section lists the invalid states and transitions that the code could reach, with their evidence and status.

Most of these machines are implicit. Their state is a set of rows, columns, cookies, or files, and the transitions are spread across the store, the Workers, and the CLI. When you change a transition, update its table here and the finding it affects.

Two serialization facts hold across the store:

- libSQL opens every interactive transaction with `BEGIN IMMEDIATE`. The store's `transaction` helper therefore serializes all of its writers, and it retries `SQLITE_BUSY` up to five times (`packages/artifacts/src/access.ts`).
- The store's reads (`read`), the batch command's planning reads, and every query outside `transaction` see no snapshot shared with a later write. A guard in the write must recheck anything they decided.

## Artifact

An artifact row owns an immutable revision chain, one head pointer, one optional publication pointer, and one location. These are four machines that share a row. They change independently.

### Revision chain and head

States: `Absent`, `Live(head = rₙ)`, `Deleted`.

Invariants:

- Revisions are immutable. A trigger rejects every `UPDATE` on `artifact_revision` (migration `0001`, recreated by the table rebuild in `0007`).
- Sequences are dense per artifact: 1, 2, …, n. The `artifact_revision_sequence_idx` unique index rejects a second revision with the same sequence.
- The head and the parent of each revision belong to the same artifact (composite foreign keys `artifact_head_membership_fk` and `artifact_parent_membership_fk`, deferred).
- The head is the revision with the highest sequence. Only create, update, edit, and batch write revisions, and each one moves the head in the same commit. Update and edit share one write path (`commitHead`).
- A page or Markdown revision carries the theme its write named. A write without a theme keeps its page or Markdown parent's theme, or the direction that parent stored, and neither when the parent had neither. A create, or an update that turns another kind into a page or Markdown, stores `{ name: 'catppuccin' }` when it names no theme. A write with a theme drops the parent's direction, and a write that sends `direction` fails with `invalid_input` and writes nothing (`restore.ts` `restoreSnapshot`).
- The search row mirrors the head snapshot. A trigger deletes it with the artifact (migration `0006`).

| From | Event | Guard | To | Code |
| --- | --- | --- | --- | --- |
| Absent | `create` | live session, `artifacts:write`, slug free | `Live(r₁)` | `index.ts` `create` |
| `Live(rₙ)` | `update` | `expectedRevisionId = rₙ` | `Live(rₙ₊₁)` | `index.ts` `update` |
| `Live(rₙ)` | `update` | `expectedRevisionId ≠ rₙ` | unchanged, `conflict` with `currentRevisionId` | `index.ts` `update` |
| `Live(rₙ)` | `edit` | `expectedRevisionId = rₙ`, every replacement matches once, or at least once with `all` | `Live(rₙ₊₁)` | `index.ts` `edit` |
| `Live(rₙ)` | `edit` | `expectedRevisionId ≠ rₙ` | unchanged, `conflict` with `currentRevisionId`, before any replacement runs | `index.ts` `commitHead` |
| `Live(rₙ)` | `edit` | a replacement matches nothing, or several times without `all` | unchanged, `edit_mismatch` with `editIndex`, `reason`, `count` | `revision.ts` `editSnapshot` |
| `Live(rₙ)` | panel Tema choice: `edit` with only `theme` | `expectedRevisionId = rₙ`, the head the picker showed, and the choice changes its look | `Live(rₙ₊₁)` with the metadata, text and files of `rₙ` | `apps/dashboard/src/theme-picker.ts` `submitTheme` |
| `Live(rₙ)` | panel Tema choice of the current value | — | unchanged, no write | `theme-picker.ts` `chosenTheme` |
| `Live(rₙ)` | batch `update` | plan matches head; sequence index, head guard | `Live(rₙ₊₁)` | `batch.ts`, `index.ts` `batch` |
| `Live(rₙ)` | batch `edit` | as batch `update`, with the replacements applied to the head the plan holds at that point | `Live(rₙ₊₁)`, or the whole batch fails with `edit_mismatch` and `index` | `batch.ts`, `index.ts` `batch` |
| `Live` | `delete` | expected head and publication version match | `Deleted` (cascade: revisions, publication, shares, grants, search) | `index.ts` `delete` |
| `Deleted` | any command naming it | — | `not_found` | `index.ts` `owned` |

### Publication

States: `Unpublished` (no row, version 0), `Published(r, v)`. The panel derives `current` when `r` is the head and `pending` when it is not (`panel/model.ts` `isPending`). There is no unpublish.

Invariants: `r` belongs to the artifact (`artifact_publication_membership_fk`). Each change of `r` increments `v` by one.

| From | Event | Guard | To | Code |
| --- | --- | --- | --- | --- |
| `Unpublished` | `publish(r, expected 0)` | `r` belongs to the artifact | `Published(r, 1)` | `index.ts` `publish` |
| `Published(r, v)` | `publish(r', expected v)` | `r' ≠ r` | `Published(r', v + 1)` | `index.ts` `publish` |
| `Published(r, v)` | `publish(r, expected v)` | — | unchanged, success | `index.ts` `publish` |
| any | `publish(…, expected ≠ v)` | — | unchanged, `conflict` with `currentPublicationVersion` | `index.ts` `publish` |

### Location

States: `(project | null, slug | null)`.

Invariants:

- A slug is unique per owner and exact project spelling (`artifact_owner_project_slug_idx` over `coalesce(project, '')`).
- A project exists while one artifact carries it. Commands reuse the stored spelling of a project whose lowercase key matches (`projectSpelling`).

| From | Event | Guard | To | Code |
| --- | --- | --- | --- | --- |
| `(p, s)` | `move(p', s')` | `s'` free in `p'` | `(p', s')` | `index.ts` `move` |
| `(p, s)` | batch `move` | `moved` and `spelled` guards hold | `(p', s')` | `index.ts` `batch` |
| `(p, s)` | panel move to `p'` | no moved slug taken in `p'`, none shared within the selection | `(p', s)` | `panel/index.ts` `move` |
| any | move to the current location | — | unchanged, success | all three |

## Command receipt

One row per `(owner, requestId)` in `artifact_command`. Every mutation writes its receipt in the same commit as its effect. A command that throws commits no receipt, so its request ID stays usable.

States: `None`, `Stored(hash, result)`, `Tombstoned` (result is `{ kind: 'artifact_deleted' }`, hash empty).

| From | Event | Guard | To | Code |
| --- | --- | --- | --- | --- |
| `None` | command commits | authority holds | `Stored` | `access.ts` `receipt` |
| `Stored` | same request ID, same hash | authority holds now | unchanged, original result | `access.ts` `replay` |
| `Stored` | same request ID, other hash | — | unchanged, `request_conflict` | `access.ts` `replay` |
| `Stored` | the artifact its result names is deleted | not the delete's own receipt | `Tombstoned` | `index.ts` `delete` |
| `Tombstoned` | any request under that ID | — | `not_found` | `access.ts` `replay` |

A panel move receipt names no top-level `artifactId`, so a delete keeps it (`docs/decisions/projects.md`).

## Batch attempt

`store.batch` reads outside a transaction, plans in memory, and sends every write as one `db.$client.batch(…, 'write')`. Each guard turns a stale read into a constraint failure. The TLA+ model in `.agents/skills/verify-batch-concurrency` checks this machine.

| From | Event | Guard | To |
| --- | --- | --- | --- |
| `Reading` | receipt exists | hash matches | `Replayed` |
| `Reading` | plan succeeds | — | `Writing` |
| `Reading` | plan fails | — | `Failed` (domain error) |
| `Writing` | commit | — | `Committed` |
| `Writing` | constraint failure | at most 2 retries so far | `Reading` |
| `Writing` | `SQLITE_BUSY` | at most 5 retries so far | `Reading` after backoff |
| `Writing` | anything else, or retries exhausted | — | `Failed` (REST maps it to 503) |

## Share and invitation

A share is an `artifact_share` row: `Absent`, `Active`, `Removed`. Removing a share keeps the share receipt and its result (`docs/decisions/sharing.md`).

| From | Event | Guard | To | Code |
| --- | --- | --- | --- | --- |
| `Absent` | `share` | under 100 per artifact and 1000 per owner | `Active` | `index.ts` `share` |
| `Active` | `share` | `requireNew` | unchanged, `conflict` (`share_exists`) | `index.ts` `share` |
| `Active` | `share` | not `requireNew` | unchanged, success | `index.ts` `share` |
| `Active` | `unshare` | — | `Removed` | `index.ts` `unshare` |
| `Active` | the address's last share is removed | not otherwise admitted | `Removed`; the guest's sessions and OAuth tokens are deleted | `index.ts` `revokeUnadmitted` |
| `Removed` | `unshare` with a new request ID | — | `not_found`; the panel reports it as confirmed because it read the artifact first | `index.ts` `unshare`, `share.ts` `submitShare` |

The notification has its own outcome: `skipped(disabled)`, `skipped(rate_limited)`, or `requested`. A share's `notified_at` records its last `requested` invitation, and a request before 24 hours have passed on the database clock is `skipped(rate_limited)` with `retryAt` at the end of that window and reserves no budget. The day budget resets when `date('now')` differs from the stored day. Both are read and written in the share's transaction. Removing a share deletes its `notified_at`, so a new share to the same address starts a new window. The email is sent after the commit and only on a fresh receipt. A lost send stays `requested`, and an exact retry does not resend it.

## Panel login transaction

An `oidc_transaction` row, bound to the browser by an `artifacts-login-<state prefix>` cookie, which holds a random token whose hash is the row key. Each login has its own cookie, so concurrent tabs keep separate transactions.

States: `Pending`, `Expired` (row present, past `expiresAt`), `Consumed` (row deleted).

| From | Event | Guard | To | Code |
| --- | --- | --- | --- | --- |
| — | `GET /auth/login` | none | `Pending` (600 s) with its own cookie | `apps/dashboard/src/identity.ts` `startLogin` |
| `Pending` | `GET /auth/callback` | the `state` cookie's token and the `state` match the row, not expired, code valid | `Consumed`, panel session created | `identity.ts` `completeLogin` |
| `Pending` | another tab's callback | `state` differs | stays `Pending` | `identity.ts` `completeLogin` |
| `Pending` | 600 s pass | — | `Expired`; the next `GET /auth/login` deletes the row | `identity.ts` `startLogin` |
| any | callback | — | the callback `state`'s cookie deleted | `apps/dashboard/src/pages/auth/callback.ts` |

## Panel session

A `panel_session` row: `Live`, `Expired`, `Orphaned` (the central session expired, or a guest lost admission another way, such as the server closing guest access, row present), `Deleted`. Every page load joins the central session and rechecks admission, so `Expired` and `Orphaned` rows deny access.

| From | Event | Guard | To | Code |
| --- | --- | --- | --- | --- |
| — | callback | central session live, subject matches, admitted (one transaction) | `Live` | `identity.ts` `completeLogin` |
| `Live` | page load | join and admission hold | `Live`; otherwise the cookie is dropped | `identity.ts` `load`, `middleware.ts` |
| `Live` | panel logout | — | `Deleted`; the central session stays | `identity.ts` `logout` |
| `Live` | revoke-all or central sign-out | — | `Deleted` by cascade | `apps/auth/src/revocation.ts` |
| `Live` | the guest's last share is removed by `unshare` or a delete | the address is no longer admitted | `Deleted` with the central session and OAuth tokens | `index.ts` `revokeUnadmitted` |

## Central session and OAuth tokens

Better Auth owns these rows. The app adds admission checks on sign-in, refresh, and every resource request.

| From | Event | Guard | To | Code |
| --- | --- | --- | --- | --- |
| — | password or email-code sign-in | admitted; verified for email code | session | `apps/auth/src/auth-core.ts`, `email-code.ts` |
| session | revoke-all | Origin check, live session | sessions deleted, then token cleanup | `apps/auth/src/http-core.ts`, `revocation.ts` |
| authorization request | consent | admitted; a guest loses `artifacts:write` and `artifacts:publish` | authorization code with the accepted scopes | `auth-core.ts` |
| refresh token | refresh | admitted | new access token | `auth-core.ts` |
| access token | MCP or REST request | JWT valid, introspection active, admitted | principal | `packages/rest/src/identity.ts` |
| principal | write or publish command | the scope is granted and the account is the owner | command runs; a guest gets `forbidden` | `packages/artifacts/src/access.ts` `admitted` |
| one-time code | redeem | consumed atomically by Better Auth | session | `email-code.ts` |

## Publication handoff

The publication Worker admits a viewer through three stages: a transaction cookie, a one-use grant row, and a viewer cookie.

States: `NoCookie`, `Transaction(artifact, state)` (encrypted cookie named by a state prefix, one per open, 600 s), `Grant` (`publication_grant` row, at most 60 s, one use; once expired, the next `issuePublicationGrant` or `issuePreviewGrant` deletes it), `Viewer(artifact)` (encrypted cookie per artifact, at most 1 h and never past the central session).

| From | Event | Guard | To | Code |
| --- | --- | --- | --- | --- |
| `NoCookie` | `GET /a/:id` without a viewer | — | a new `Transaction` beside any earlier one | `apps/publication/src/http.ts` `begin` |
| `Transaction` | panel `/publication/open` | panel identity, `canView`, published | `Grant` | `index.ts` `issuePublicationGrant` |
| `Grant` | `/callback` | the `state` cookie's state and artifact match, not expired | grant deleted, `Viewer` set, that transaction cookie cleared | `http.ts`, `index.ts` `consumePublicationGrant` |
| `Grant` | `/callback` whose code, state, and artifact match and are not expired, but the live session, admission, or `canView` check fails | — | grant deleted, answers like a failed callback | `index.ts` `consume` |
| `Transaction` | `/callback` that fails | — | only the callback `state`'s cookie cleared | `http.ts` |
| `Viewer` | read | live session, admitted, `canView`, published | page | `index.ts` `readPublished` |
| `Viewer` | content or file request for a revision that is no longer published | — | `Viewer`; answers 404 | `http.ts` |
| `Viewer` | backend answers 401, 403, 404, or 409 to the current-publication read | — | viewer cookie cleared | `http.ts` |

## Preview grant

A client that holds a bearer token, such as the mobile app, opens one revision on the publication origin through a one-use grant row and a preview cookie.

States: `Grant(artifact, revision)` (`publication_grant` row whose `state` is the revision and whose redeem URL is `/preview`, at most 60 s, one use), `Preview(artifact, revision)` (encrypted cookie per artifact, at most 1 h and never past the central session; a redeem keeps the newest eight).

| From | Event | Guard | To | Code |
| --- | --- | --- | --- | --- |
| — | `POST /v1/artifacts/:id/preview` | `artifacts:read`, live session, `canView`; the owner names any retained revision or gets the head, a shared user gets only the published one | `Grant` | `index.ts` `issuePreviewGrant` |
| `Grant` | `GET /preview` | code, artifact, revision, and `/preview` match, not expired, live session, admitted, `canView` | grant deleted, `Preview` set, older previews past the newest eight cleared | `http.ts` `redeemPreview`, `index.ts` `consumePreviewGrant` |
| `Grant` | `GET /preview` whose code, artifact, revision, and `/preview` match and are not expired, but the live session, admission, or `canView` check fails | — | grant deleted, answers 403, no cookie | `index.ts` `consume` |
| `Grant` | `GET /preview` that fails, or does not come from the app or the publication itself (`Sec-Fetch-Site` is missing or neither `none` nor `same-origin`) | — | answers 403, no cookie | `http.ts` |
| `Preview` | page, content, or file request under `/p/:id/r/:rev` | the cookie names that revision; live session, admitted, `canView`; for a shared user the revision is still published | page | `index.ts` `readPreview` |
| `Preview` | request for another revision, or without the cookie | — | `Preview`; answers 401 | `http.ts` |
| `Preview` | backend answers 401, 403, 404, or 409 | — | preview cookie cleared | `http.ts` |

## CLI credential profile

The CLI keeps one profile per resource: `{ epoch, registration, tokens, refreshAttempt }`. Every transition runs under `CredentialStore.exclusive`, a `BEGIN IMMEDIATE` on a lock database, so concurrent CLI processes serialize.

States: `SignedOut`, `Valid`, `Expired`, `RefreshUncertain` (`refreshAttempt` set), `LoginPending` (epoch bumped).

Invariants: once `refreshAttempt` is set, no token is used or refreshed until the next login. A login commits only while its epoch is current.

| From | Event | Guard | To | Code |
| --- | --- | --- | --- | --- |
| any | login starts | — | `LoginPending` (epoch + 1) | `apps/cli/src/auth.ts` |
| `LoginPending` | callback and code grant | epoch unchanged | `Valid` | `auth.ts`, `credentials.ts` |
| `LoginPending` | another login or logout | epoch changed | aborted | `auth.ts` |
| `Expired` | token needed | refresh token present | `RefreshUncertain`, then `Valid` | `auth.ts` |
| `RefreshUncertain` | refresh fails or the process dies | — | stays; login required | `auth.ts` |
| any | logout | — | `SignedOut` (epoch + 1, revocation attempted) | `auth.ts` |

## CLI retained operation

A file keyed by `sha256(resource, requestId)`, written with `O_EXCL` and `fsync` before the request is sent. States: `Absent`, `Retained`. The HTTP client never retries on its own. `artifacts retry ID` resends the retained bytes, so a retry always carries the same request ID and payload.

| From | Event | Guard | To | Code |
| --- | --- | --- | --- | --- |
| `Absent` | a mutating command | identity resolved | `Retained`, then sent | `apps/cli/src/operations.ts`, `index.ts` |
| `Retained` | a new command with the same request ID | — | rejected locally | `operations.ts` |
| `Retained` | `artifacts retry ID` | same resource and owner | resent unchanged | `index.ts` |

## Panel mutation forms

Every panel mutation is a server-rendered POST followed by a redirect, so the panel holds no optimistic state. Each form carries a request ID minted when the form renders, and its uncertain page resubmits the same command.

| Form | Request ID minted | Outcomes |
| --- | --- | --- |
| Publish | at render | published, conflict (409, observed state), uncertain (503) |
| Delete | at the confirmation page | redirect to its local `return` path, or `/` without one, conflict (409), uncertain (503) |
| Move dialog and page | when it opens | moved, partial, invalid, conflict, slug conflict (form kept), uncertain |
| Share dialog | per loaded view | confirmed, invalid, conflict, share limit, uncertain, denied |

The share dialog moves `Loading → Ready → Submitting → Ready | Uncertain | Denied`. `Uncertain` disables the inputs and allows only a retry of the same command. A generation counter discards a load that lands while a submit is in flight. Removing a share that another tab already removed confirms and reloads the list. `Denied` comes only from an artifact the owner cannot read.

## Panel reading list

On a desktop width the reading list at `/` is `pinned` or `rail` (`apps/dashboard/src/components/reader/list-toggle.ts`). The `panel_list` cookie holds the state, and `ReadMode.astro` reads it, so the first HTML already has it as `data-list` on `.reader`. `rail` and the older `closed` render `rail`; any other value, the older `open` included, renders `pinned`. The rail can unfold: a `data-open` attribute that shows the whole card over the document and is never stored (`list-toggle-client.ts`). So the list is in one of three states: `pinned`, `rail` folded, or `rail` unfolded.

At 760 px or less, with an artifact selected, the list is a bottom sheet that is `closed` or `open`, the `data-sheet` attribute on `.reader`. The same script owns it. It is never stored, and the server never renders it, so every page load starts `closed`. The server marks `.reader` with `data-docked` when it renders the dock, so the sheet is `closed` from the first paint, before the parser reaches the dock, and no load slides it away. The dock's Lista button carries it as `aria-expanded`.

Invariants: `data-open` is present only while `data-list="rail"`. The card always measures 312 px; the rail clips it to 60 px with `clip-path`, so neither the mode nor the unfolding moves the document, and the folded part takes no pointer. Switching modes runs no animation; only unfolding and folding the rail animate, and not under reduced motion. While the rail is unfolded or the card is hovered, the document frame ignores the pointer, because a pointer that jumps into a sandboxed frame leaves no `pointerleave` in the panel. The toggle's `aria-pressed`, name, and tooltip derive from `data-list`. At 760 px or less `data-list` has no effect and the toggle is hidden. The sheet changes neither `data-list` nor the cookie. Lista's `aria-expanded` derives from `data-sheet`, and a selection swap closes the sheet before anyone reads it, because the swapped-in dock renders `false`. An open sheet sits above the dock, so Lista stays visible and closes it. Without JavaScript the list shows pinned whatever the cookie says, and on a phone it is page content with no sheet and no Lista button.

| From | Event | Guard | To |
| --- | --- | --- | --- |
| `pinned` | the toggle, or `l` outside a text field and an open overlay | width over 760 px for `l` | `rail` folded; writes the cookie |
| `rail`, folded or unfolded | the toggle, or `l` | same | `pinned`; writes the cookie |
| `rail` folded | the pointer rests 140 ms on the rail, or keyboard focus enters the card | — | `rail` unfolded |
| `rail` folded | the pointer leaves the rail before 140 ms | — | unchanged |
| `rail` unfolded | the pointer stays off the card for 220 ms, focus leaves the card, Escape, or a row chosen | — | `rail` folded |

The phone sheet:

| From | Event | Guard | To |
| --- | --- | --- | --- |
| sheet `closed` | Lista, or `l` outside a text field and an open overlay | width 760 px or less and an artifact selected for `l` | sheet `open`; focuses the current row, or the first |
| sheet `open` | Lista, `l`, or the scrim | same for `l` | sheet `closed`; focus in the list moves to Lista |
| sheet `open` | Escape | — | sheet `closed`; focuses Lista |
| sheet `open` | a row chosen, a selection swap (Anterior, Siguiente, `j`, `k`, arrows, Back), or the width growing past 760 px | — | sheet `closed` |

## Mobile session

The app keeps its tokens and client registration in the platform secure store, and its status in memory (`apps/mobile/src/session.ts`, `session-store.ts`, `session-state.ts`). States: `Checking`, `SignedIn`, `SignedOut(notice?)`. The root layout routes `SignedIn` to the two tabs, Leer and Compartidos conmigo, and `SignedOut` to the sign-in screen. The account menu in the tab header signs out.

Invariants: only one refresh runs at a time, and it reads the stored tokens itself, because the provider rotates refresh tokens. Leaving `SignedIn` switches the screens to `SignedOut` first, then deletes the tokens and the last-seen cache, then asks the server to revoke the refresh token without waiting for the answer. Each session is a generation: a refresh or a read that started in an ended session saves no tokens and caches nothing, and a token request that started in one sends no refresh token. A refresh that cannot reach the server leaves the session alone. A new install starts signed out, because iOS keeps Keychain items after the app is deleted.

| From | Event | Guard | To | Code |
| --- | --- | --- | --- | --- |
| `Checking` | launch | first launch since install (no marker in AsyncStorage) | `SignedOut`; deletes the tokens and the registration, then writes the marker | `session-store.ts` `restore` |
| `Checking` | launch | tokens stored | `SignedIn`, else `SignedOut` | `session-store.ts` `restore` |
| `SignedOut` | sign-in | code exchanged; on iOS the authentication session is ephemeral, so the sign-in server asks for an account again after a sign-out; Android continues its browser session | `SignedIn` | `session.ts` `signIn` |
| `SignedOut` | sign-in | refused, dismissed, or unreachable | `SignedOut(notice)` | `session.ts` `signIn`, `session-state.ts` `signInNotice` |
| `SignedIn` | token needed | access token expires within 30 s | refresh, or join the one in flight, then `SignedIn` | `session-store.ts` `accessToken` |
| `SignedOut` | refresh returns | started in an ended session | unchanged; the tokens are not saved and the caller gets `SessionEnded` | `session-store.ts` `renew` |
| `SignedOut` | token request resumes after reading the tokens | started in an ended session | unchanged; no refresh starts and the caller gets `SessionEnded` | `session-store.ts` `accessToken` |
| `SignedIn` | refresh | `invalid_grant` | `SignedOut(expired or refused)` | `session.ts` `refresh`, `use-read.ts` |
| `SignedIn` | refresh | network failure | unchanged; the read is offline | `session.ts` `refresh` |
| `SignedIn` | REST 401 | — | `SignedOut(expired)` | `screen.ts` `failure`, `use-read.ts` |
| `SignedIn` | sign-out | — | `SignedOut`; the refresh token is revoked when the server can be reached | `session.ts` `signOut`, `revoke`, `session-store.ts` `end` |

## Mobile screen read

Each app screen renders one `Screen<T>` value from one read (`apps/mobile/src/screen.ts` `next`). The last-seen cache keeps the last successful response of each read, keyed by the request (`cache.ts`). A read can opt out: the reading list keeps no searched page, because every search text would leave an entry until sign-out. Writes are never queued.

| From | Event | Guard | To |
| --- | --- | --- | --- |
| any | started | data seen, in memory or cached | `Loading(cached)`, else `Loading` |
| any | succeeded | — | `Ready(data, fetchedAt)`; the cache is written unless the session ended since the read started |
| any | unreachable | data seen | `Offline(cached)`, else `Failed(error)` |
| any | rejected | data seen | `Failed(error, cached)`, else `Failed(error)` |
| any | unauthorized | — | `SignedOut`; the session ends |

## Mobile paged list

A paged screen reads its first page as a screen read, so the first page is cached and refreshed there. The pages after it live in memory as `Pages<T>`, the loaded items and a `Tail` (`apps/mobile/src/pages.ts` `nextPages`, `createPageRequests`, `use-pages.ts`). States of the tail: `More(cursor)`, `Loading(cursor)`, `Failed(cursor, error)`, `End`. The reading list (`apps/mobile/app/(tabs)/index.tsx`) pages project sections instead of rows: each page is grouped the way the panel groups one page, and a section that ends one page joins the next page's first section when both name the same project. While a new filter loads, the previous list stays on screen; the list remounts when the new filter's first page arrives, so a new filter opens at the top as the panel's does.

Invariants: at most one page request runs, and only a response for the cursor in flight changes the list. A new first page, from the cache, the network, or a pull to refresh, restarts the tail from its `nextCursor`. A scroll or retry that lands while a request for an earlier first page runs waits for it, then runs against the list on screen, so it is neither dropped nor sent beside the old request. Scrolling requests only from `More`; `Failed` waits for the retry button.

| From | Event | Guard | To |
| --- | --- | --- | --- |
| — | first page | `nextCursor` | `More(nextCursor)`, else `End` |
| `More` | scrolled to the end | — | `Loading(cursor)` |
| `Failed` | retry | — | `Loading(cursor)` |
| `Loading(cursor)` | page loaded for `cursor` | `nextCursor` | items appended, `More(nextCursor)`, else `End` |
| `Loading(cursor)` | page failed for `cursor` | — | `Failed(cursor, error)`; an auth failure ends the session instead |
| `Loading(cursor)` | response for another cursor | — | unchanged |

## Mobile share write

The detail reads the share list as a second screen read, which its pull to refresh reloads with the detail, and the share section runs one write at a time as a `ShareWrite` (`apps/mobile/src/shares.ts` `next`, `shares-section.tsx`). States: `Idle`, `Confirming(unshare)`, `Sending(intent)`, `Done(intent, notification?)`, `Failed(invalid email)`, `Failed(intent, error)`. An intent carries its request ID.

Invariants: a request starts only on the move into `Sending`, so an invalid address never reaches the network. An intent that failed offline or `rejected` may have been applied, so it stays unsettled until it is sent again and answered, through an invalid address, a cancelled removal, or another write. A tap that repeats an unsettled intent (the same normalized address and notify choice, or the same share) reuses its request ID, so the server replays a write it already applied. A refusal the server explained (`exists`, `share-limit`, `request-conflict`) settles the intent. Nothing retries on its own, and writes are never queued offline. Shares are sent with `requireNew`, so an address that already has access fails as `exists` instead of sending a second invitation.

| From | Event | Guard | To |
| --- | --- | --- | --- |
| not `Sending` or `Confirming` | share tapped | address fails the contracts' email schema | `Failed(invalid email)` |
| not `Sending` or `Confirming` | share tapped | valid address | `Sending(share)`, with an unsettled intent's request ID when it is the same intent, else a new one |
| not `Sending` or `Confirming` | remove tapped | — | `Confirming(unshare)`, with the same request ID rule |
| `Confirming` | cancel | — | `Idle` |
| `Confirming` | confirm | — | `Sending(unshare)` |
| `Sending` | sent, or unshare answered `not_found` | — | `Done`; the share list is read again |
| `Sending` | refused | — | `Failed(intent, error)` with `offline`, `exists`, `share-limit`, `request-conflict`, or `rejected`; an auth failure ends the session instead |

## Mobile publish

The reader's Publicar publishes the revision its header names through one `Publish` value (`apps/mobile/src/publish.ts` `nextPublish`, `use-publish.ts`). States: `Idle`, `Confirming(intent)`, `Sending(intent)`, `Done(publication)`, `Failed(reason, error, intent)` with reason `offline`, `conflict`, or `rejected`. The intent is the `PublishInput`: a request ID generated when the owner taps publish, that revision, and the publication version the reader last read (0 when unpublished).

Invariants: at most one publish request runs. A retry sends the same intent, so the store replays its receipt instead of publishing twice. Nothing retries on its own, and nothing is queued offline. A conflict cannot be retried, because its expected version is stale; the reader reads the artifact again and the owner asks again. The action is hidden when the head revision is the published one, and after a publish the reader shows the publication it made until a read brings a newer one (`publish.ts` `afterPublish`), so Publicar hides before the reread lands. Cancelling an `offline` or `rejected` failure keeps its intent unsettled, because the store may have published it; asking again for the same revision and expected version sends that intent, so the store replays its receipt instead of answering `conflict`.

| From | Event | Guard | To |
| --- | --- | --- | --- |
| `Idle`, `Done`, `Failed(conflict)` | publish tapped | head is not published | `Confirming(intent)` with a new request ID, or the unsettled intent when it names the same revision and version |
| `Confirming` | cancel | — | `Idle` |
| `Confirming` | confirm | — | `Sending(intent)` |
| `Sending` | published | — | `Done(publication)`; the reader reads the artifact again |
| `Sending` | failed | network error or timeout | `Failed(offline)` |
| `Sending` | failed | 409 `conflict` | `Failed(conflict)`; the reader reads the artifact again |
| `Sending` | failed | other error | `Failed(rejected)`; a 401 ends the session instead |
| `Failed(offline)`, `Failed(rejected)` | retry | — | `Sending(intent)`, same request ID |
| `Failed(offline)`, `Failed(rejected)` | cancel | — | `Idle`, keeping the intent unsettled |

## Mobile reader

Tapping a row in the reading list or in Compartidos conmigo opens a full-screen reader over a copy of that list's loaded rows in their displayed order (`apps/mobile/src/artifact-reader.tsx`). Each row is a `ReaderRow` (`apps/mobile/src/reader.ts`): an owner row from the library, or a shared row from the shared-with-me list. A shared row asks for a preview grant without a revision, so the store grants the published one, and its page offers only Abrir publicación and Pantalla completa. The page on screen loads its document through one `DocumentLoad` value (`apps/mobile/src/reader.ts` `nextDocument`, `document-view.tsx`). States: `Granting(attempt)`, `Loading(attempt, url)`, `Shown(attempt, url)`, `Failed(attempt, reason, message)` with reason `offline` or `rejected`.

Invariants: only the page on screen mounts a WebView, because Android's incognito mode clears the app-wide cookie jar on every mount. Each attempt, the first one and every retry, asks REST for a new preview grant, because a grant redeems once; a result that belongs to an earlier attempt changes nothing. On an owner row the header, its revision time, the document and Publicar name one revision: the row's head, until a read after a publish attempt replaces it and the document loads again. A shared row's header says Publicado and who shared it, because the shared-with-me list carries no revision. A revision made elsewhere after the list loaded reaches the reader when it next opens after the list reloads. The WebView loads only the publication origin and `about:blank` or `about:srcdoc` frames, and refuses everything else unless a rule below sends it to an in-app browser tab. On iOS a tapped http(s) link or a top-frame move to another site opens in that tab, and a frame that loads another site by itself is refused. Only Markdown links get that far: the Markdown frame may navigate the top frame on a tap, while an HTML artifact's frame may not, and the page's `frame-src 'self'` stops it from loading another site, so a link inside HTML does nothing. Android's event carries neither the frame nor the navigation type, so on Android the reader refuses every off-origin move, Markdown links included; no Android device has run this yet. The reader opens on a copy of the list's loaded rows and loads the next pages itself, so a list load that lands while it is open, such as the first fetch after launch or the reload after a publish, leaves the artifact on screen and the reader's pages in place. Each publish attempt from the reader reloads the list. When the reader nears its last two loaded rows it asks for the next page, which takes the place of its trailing loading page.

| From | Event | Guard | To |
| --- | --- | --- | --- |
| — | page on screen | — | `Granting(1)` |
| `Granting(n)` | grant issued | URL on the publication origin | `Loading(n, url)`, else `Failed(n, rejected)` |
| `Granting(n)` | grant failed | network error or timeout | `Failed(n, offline)` |
| `Granting(n)` | grant failed | other error | `Failed(n, rejected)`; a 401 ends the session instead |
| `Loading(n)` | main frame loaded | — | `Shown(n, url)` |
| `Loading(n)`, `Shown(n)` | WebView error | offline code (iOS `NSURLErrorDomain` -1009, -1004, -1001, -1005, -1020; Android -2, -6, -8) | `Failed(n, offline)` |
| `Loading(n)`, `Shown(n)` | WebView error or main-frame HTTP status of 400 or more | other | `Failed(n, rejected)` |
| any | retry | — | `Granting(n + 1)` |
| any at `n` | result of attempt `m ≠ n` | — | unchanged |

## Findings

Ranked by impact. Each confirmed finding has a runtime repro.

| # | Finding | Impact | Status |
| --- | --- | --- | --- |
| 1 | The publication transaction cookie is one per browser. A second publication tab overwrites it, and a failed callback clears whichever transaction is current. | A guest who opens two shared links, or clicks one twice, gets "El enlace de acceso ha vencido" in both tabs. | Fixed in [#194](https://github.com/yersonargotev/artifacts/pull/194) |
| 2 | The panel login transaction is one per browser, and `completeLogin` deletes the row before it checks `state`. A callback from the other tab consumes the current transaction. | Two panel tabs signing in both land on `/?login=failed` after a correct sign-in. | Fixed in [#194](https://github.com/yersonargotev/artifacts/pull/194) |
| 3 | A stale revision URL makes `readPublished` answer `not_found`. The Worker treats it as a revocation and clears a valid viewer cookie. | After a republish, an open page or an old attachment link logs the viewer out of the artifact. | Fixed in [#193](https://github.com/yersonargotev/artifacts/pull/193) |
| 4 | The publication transaction lasts 300 s while the panel login lasts 600 s and an email code 5 min. | A first-time guest who waits for the code signs in and still gets "El enlace de acceso ha vencido". | Fixed in [#194](https://github.com/yersonargotev/artifacts/pull/194) |
| 5 | Expired `oidc_transaction` rows and unconsumed `publication_grant` rows are never deleted, and anonymous `GET /auth/login` creates the former. | Unbounded table growth from an unthrottled endpoint. | Fixed in [#192](https://github.com/yersonargotev/artifacts/pull/192) |
| 6 | A second "Quitar" on a share another tab already removed returns `not_found`. The share dialog maps it to `denied`. | The owner sees "No se puede abrir este artefacto." for an artifact that is fine. | Fixed in [#191](https://github.com/yersonargotev/artifacts/pull/191) |
| 7 | Removing a guest's last share leaves their sessions and refresh tokens inert. Sharing again revives them. | A guest whose access was removed regained every old session and token when shared again. | Fixed in [#195](https://github.com/yersonargotev/artifacts/pull/195) |
| 8 | The selection bar mints a request ID per submit, so a double click sends two commands. | An extra receipt. The command is absolute, so nothing changes twice. | Gone: the panel no longer has a selection bar ([#271](https://github.com/yersonargotev/artifacts/issues/271)) |
| 9 | A batch that exhausts its constraint retries throws a raw constraint error, which REST reports as 503 and Sentry. | Noise under heavy contention. A retry with the same request ID is safe. | Suspected |
| 10 | A mobile token request that read the tokens before sign-out started its refresh after it, in the new generation, so the refresh read the tokens before the delete and saved the rotated ones. | Sign-out left valid tokens in the Keychain, and the next launch was signed in. | Fixed; `tests/mobile-shell.test.ts` |
| 11 | The mobile reader kept offering Publicar until its reread landed, and a cancelled offline publish took a new request ID. Both sent a stale expected version. | The owner was told the publication changed elsewhere after their own publish. | Fixed; `tests/mobile-publish.test.ts` |
| 12 | A mobile scroll that landed while a page for an earlier first page loaded was dropped when the cursors matched, and sent beside it when they did not. | The list stopped at its end until the user scrolled away and back, and two page requests ran. | Fixed; `tests/mobile-library.test.ts` |
| 13 | A mobile share whose answer was lost lost its request ID after an invalid address, a cancelled removal, or another write. | Sharing the same address again answered "ya tiene acceso" for access the owner's own tap had granted. | Fixed; `tests/mobile-shares.test.ts` |
