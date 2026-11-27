# Artifacts verification map

Build the panel and start a fresh run with `pnpm build && node --import tsx .agents/skills/verify-artifacts/scripts/control.ts launch`.

This directory is the maintained source for Artifacts verification. The primary surfaces are the authenticated Astro panel and the protected publication page. Authoring happens through the HTTP MCP tools, including clients such as Claude Code and Codex, and through the standalone `artifacts` CLI over REST. Read this index and the matching feature file before driving a feature.

## Baseline preconditions

- Use the repository's installed dependencies and Node 24 or newer. The control helper uses the installed Playwright package and actual Chrome; interactive HTML requires Chrome 152 or newer.
- Run `pnpm build` before the first launch so the helper can start the built Astro panel. Complete builds while no verification instance is active.
- Start a disposable instance with `node --import tsx .agents/skills/verify-artifacts/scripts/control.ts launch`. Read the JSON output for its run path and service URLs. A new run owns its database, credentials, processes, and ephemeral ports.
- Pass that same run path to `doctor`, `drive`, and `cleanup`. Require `doctor` to pass before driving. Never substitute the normal `.env`, an existing account, or a deployed service.
- Add `--allow-guests` when launching the sharing or invited email-code recipes. The server otherwise admits only the disposable owner.
- Run exactly one feature drive per fresh run. Identity verification revokes all sessions for the disposable account. Most other drives create an artifact with the same fixed title. `projects` creates several project fixtures, and `screens` creates 12.
- The feature files show explicit run paths for reproducibility. `launch --run` requires the path to be absent. Use a new path for subsequent runs; keep completed evidence.
- The local authorization, panel, and publication hosts are deliberately distinct. Preserve the URLs from the run rather than replacing them with the normal development ports.
- These disposable preconditions apply to the fixed `control.ts` drives. Existing retained artifacts use the separate [retained recipe](./retained.md) with an independent saved read. It supports partial browser-control inspection or complete verification with a supplied authenticated context. That verifier has no disposable setup or mutation phase.
- Finish within the run's 15-minute lifetime. The helper reads the existing built panel; do not rebuild that shared output while verification instances are active.

## Driving conventions

- The harness is `control.ts`: fixed Playwright recipes plus JSON-RPC `tools/call` requests to the real public HTTP MCP endpoint. Run it from the repository root with `node --import tsx .agents/skills/verify-artifacts/scripts/control.ts`.
- Each feature command performs its own health check and records actions and outcomes. The selectors below document the user path executed by that recipe; the helper does not expose a generic browser-click command.
- Browser drives start at 1440x900. Mobile captures use 390x844. The `screens` drive captures every listed page at both widths.
- Use exact ARIA names for Spanish interface controls. The disposable artifact title is `Verification artifact`; its document headings are `Verification revision 1` and `Verification revision 2`.
- The HTML interaction button changes from `Try interaction` to `Interaction verified`. The attachment `notes.txt` contains `Revision 1 attachment.\n`, including its trailing newline, and is retained in revision 2.
- Authenticated setup creates a disposable identity and OAuth client. Artifact setup inside drives must use public MCP tools; direct store or database insertion is not evidence of user authoring.
- The signed-in panel opens in read mode at `/`: the `Lista de lectura` region lists artifact rows beside the reader pane, the status tabs and the top bar's project picker scope the list, and `Ver detalle` in the bar's `Acciones de TITLE` menu opens an artifact's detail. The shared helpers in `scripts/read-mode.ts` read the rows and drive the picker. `/read` answers 301 to `/` with the same query.
- Always call `cleanup --run` for a failed or successful run. Cleanup removes owned instances and runtime secrets while preserving the proof artifacts in that run directory.

## Proof and skip reporting

- Capture the action and resulting state: MCP request/results, browser steps, screenshots, accessible structure, downloads, and assertions as applicable. A final screenshot alone does not prove a mutation or interaction.
- Evidence lives below the printed run directory: `instance.json`, `doctor.json`, and a feature-named directory containing `actions.jsonl`, `result.json`, `*.aria.yml`, `*.png`, and the browser `trace.zip` when applicable. `cleanup.json` remains after teardown. The run is private because browser traces may contain local session evidence; passwords and tokens are omitted from action logs.
- Confirm writes from another user-facing read: `artifacts_read`, `artifacts_history`, the panel, or a downloaded archive. For historical export, compare actual bytes and manifest provenance.
- Report the feature ID, entry point, run path, browser version, and any skipped checks. Do not mark a mapped entry point verified because another entry point worked.
- Local HTTP MCP proof establishes the server's transport and tools. It does not establish a live Claude Code or Codex client connection, model-provider login, or tool invocation by those CLIs.
- Existing `tests/browser.proof.ts` covers account flows. `tests/artifact-browser.proof.ts` exercises real panel/publication routes but seeds authoring through the store. `tests/publication-network.proof.ts` exercises renderer fixtures and an active UDP collector; it does not cover authentication or persisted artifact routes. Run `pnpm test:browser` for these extended local proofs.
- `scripts/verify-artifact-clients.ts` and `scripts/verify-deployed-artifact.ts` form a separate live acceptance path. They require selected deployment origins, authenticated CLI registrations and model-provider access, create retained artifacts, and write private evidence. They are outside the disposable local helper; execute them only for an explicitly authorized live acceptance task.
- `scripts/verify-turso.ts` checks a remote database and migrates it. It is infrastructure verification, not a user-path recipe, and is outside this local harness.
- Pagination, OAuth consent cancellation, inert Markdown/text rendering, attachment variants, and complete containment probes remain separate coverage obligations unless their specific path was executed and captured.

## Features

- [Identity and sessions](./identity.md): `identity` covers panel login, canonical identity, panel logout, central SSO, and global revocation.
- [Authoring and publication selection](./authoring.md): `authoring` covers real MCP creation, retained updates, retries/conflicts, reads, and publication selection.
- [Standalone CLI over REST](./cli.md): `cli` drives the source `artifacts` CLI through whoami, create, edit, stale update, history, publish and export against the local REST resource.
- [Projects](./projects.md): `projects` creates artifacts through MCP, moves them with the source CLI and native panel forms, and checks the top bar's brand and trail, the read mode project picker and its counts against the CLI, project scopes, the detail's `Mover` control and title menu, empty states, and long names at desktop and 390px.
- [Slugs](./slugs.md): `slugs` creates a page with a project and slug through MCP, reads it by `{ project, slug }` through MCP and the source CLI over REST, checks `slug_conflict`, `not_found`, and the unfiled namespace, sees the slug in the read mode pane and the detail at desktop and 390px, renames and clears the slug with CLI `move`, and sees the panel's conflict alert for a move into a project that uses the same slug.
- [Links](./links.md): `links` creates two Markdown wiki pages with slugs through MCP, sees the page rendered in the panel preview with raw HTML inert, clicks a resolved link inside the preview to reach its target's detail, checks the external link's new-tab attributes, and sees `Enlaces` list only the missing target at desktop and 390px.
- [Search](./search.md): `search` creates and updates a Markdown page through MCP, searches its new text without accents through MCP `artifacts_search` and the source CLI over REST, and confirms that the removed text and operator input return no results.
- [Batch](./batch.md): `batch` applies a wiki ingest with the source CLI `batch --command FILE`, addresses a page created earlier in the batch by its slug, replays the receipt with `retry`, sees a stale batch fail at its index without committing, sees a colliding move fail with `slug_conflict` at its index, moves a page and updates it by its new slug, appends to the log with a batch `edit` by slug and reads the merged head through MCP, finds the batch text through MCP and CLI search, and sees the pages and the index's resolved links in the rendered panel preview at desktop and 390px.
- [Panel screen captures](./screens.md): `screens` seeds a repeatable workspace and captures the welcome, read mode, project read mode, detail, move dialog, move, and delete confirmation pages at 1440x900 and 390x844, with overflow, browser-error, and primary-action checks.
- [Panel browsing and preview](./preview.md): `preview` covers read mode's list, search and status filters, the reader pane, revision history, actual preview iframe interaction, and mobile layout.
- [Protected publication and attachments](./publication.md): `publication` covers login handoff, the stable URL after republication, actual document interaction, attachment bytes, and anonymous denial.
- [Shared publication viewers](./sharing.md): `sharing` creates a verified guest, shares, lists, and revokes through the MCP share tools, and checks guest admission, the guest page without owner details, owner-only MCP denials, revocation, and the `account` command for later lanes.
- [Panel theme](./theme.md): the dedicated `tests/panel-theme.browser.proof.ts` proves the dark and light toggle with and without JavaScript, the stored theme on first paint, and contrast in both themes.
- [Command palette](./palette.md): the dedicated `tests/panel-palette.browser.proof.ts` proves the `Ctrl+K` palette, its filtering and actions, and the panel keyboard shortcuts.
- [Permanent panel deletion](./deletion.md): the dedicated `tests/artifact-deletion.browser.proof.ts` proves confirmation, cancel, stale and uncertain commands, exact retry, the refreshed list and revoked artifact access with its own disposable local fixture.
- [Design canvases](./design.md): `design` drives four-board MCP creation and readback, panel page selection and native-size focus, protected publication, exact browser/MCP export, digest-preserving recreation, and complete retained verification.
- [Historical export](./export.md): `export` covers selecting an old revision and comparing its browser ZIP download with the same MCP export.
- [Exact retained artifact](./retained.md): `verify-retained.ts` and its callable library verify an existing selected revision, real policy, declarative content checks, mobile layout and complete attachment bytes without authoring or account mutation.
