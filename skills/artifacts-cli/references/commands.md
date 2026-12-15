# Command workflow

Check the installed `artifacts --help` before use. These examples use the canonical resource selected for the task. `ARTIFACT_ID` and `REVISION_ID` stand for IDs observed in actual command output.

## Inspect and install bundled skills

When installed help lists `skills`, use these commands without a server or login.

```sh
artifacts skills
artifacts skills get artifacts-cli --full
artifacts skills get --all --full
artifacts skills path artifacts-cli
artifacts skills install
artifacts skills install --agent claude --global
```

`skills` and `skills list` list names and descriptions. Plain `skills get artifacts-cli` returns the complete `SKILL.md`. `--full` includes references and templates with relative file paths. `skills path` without a name returns the catalog directory.

Installation defaults to `artifacts-cli` in `.agents/skills` under the current directory. `--agent claude` selects `.claude/skills`. `--global` selects the user's home directory. Existing agent directories do not affect the default. The discovery file instructs the agent to load the installed CLI's complete instructions with `artifacts skills get artifacts-cli --full`. Installation reports the absolute path, leaves identical files unchanged, and requires `--force` to replace differing files.

The published `0.1.0-beta.1` package predates skills commands. Do not assume support without checking help.

## Authenticate

```sh
artifacts login --server https://artifacts.example.test/mcp
artifacts whoami
```

Replace the example with the selected resource before executing it. Service commands select `--server RESOURCE` before `ARTIFACTS_SERVER`, then the connection saved by a successful identity-verified login. Ordinary overrides do not replace the saved connection. A later successful login replaces it with the verified REST resource. A failed login to another server preserves the previous connection and its credentials. Check installed help for saved-connection support.

`--state-dir DIR` or `ARTIFACTS_STATE_DIR` selects an isolated private state directory. For automation, `ARTIFACTS_ACCESS_TOKEN` supplies an already authorized bearer token. Do not echo it or put it in an argument.

Use `--no-browser` when the environment cannot open a browser automatically. Open the printed authorization URL and keep the CLI running for its loopback callback. A remote machine's loopback callback must be reachable by the browser used for login. Do not replace the callback with an arbitrary public listener.

`logout` clears local credentials and attempts refresh-token revocation. It keeps the saved connection, so a later `artifacts login` can reuse it. Copied access JWTs can remain valid until expiry. The existing account page's global session revocation stops access across CLI, REST, MCP, and panel. Local logout does not claim to perform that global action.

## Create a complete snapshot

Save this JSON as `snapshot.json`, replacing its content with the requested artifact.

```json
{
  "metadata": {
    "title": "Project note",
    "description": "A retained note",
    "custom": { "source": "requested content" }
  },
  "content": {
    "kind": "page",
    "text": "<header><h1>Project note</h1><p>What changed this week.</p></header><note tone=\"ok\"><p>The migration finished without errors.</p></note><p>Retained content.</p>"
  },
  "files": [
    {
      "path": "notes.txt",
      "mediaType": "text/plain",
      "encoding": "utf8",
      "data": "Retained attachment.\n"
    }
  ]
}
```

`metadata.description` and `files` are required even when empty. Content kind is `html`, `markdown`, `text`, `design`, or `page`. A page's `content.text` is an HTML body fragment in the page vocabulary: headings, paragraphs, lists, description lists, blockquotes, figures, sections, `header`, `aside`, links, inline text elements, and `<img src alt>` whose `src` names an image attachment by path, plus the platform's components: `<stats>` of `<stat value>` figures, `<pill tone>`, `<note tone>`, `<panel>`, `<details>`, `<rows>` of expandable `<details>` rows, `<table>`, whose cells that hold a figure stay on one line, `<footer>`, the layouts `<columns>`, `<sidebar>` and `<grid>`, which stack on narrow screens, `<chart type label unit>` with `<data value>` children for one series, or `<series name>` children that each hold `<data>` for two to six series, where a lone `<series>` fails since one series is written as `<data>`, which the server draws as a `bar`, `line`, `donut`, `area` (stacked from zero), `stacked` (stacked horizontal bars), or `scatter` SVG chart in the theme's series colors, with a legend for several series and every value as text for screen readers; `bar` and `donut` draw one series, and a `scatter` point is `<data x value>`, inline `<svg>` diagrams whose `fill` and `stroke` take only a colour token, `currentColor`, or `none`, and code blocks. A `<code>` with `filename`, `lines`, `highlight`, or `diff`, or with a `lang` that names a code language or is not a language tag, is a code block when it holds only text and stands among blocks: outside `<p>` and `<pre>`, with no text or inline element beside it except another such `<code>`. The server highlights a code block in the theme's colors in one of 30 languages, named in any letter case or by an alias such as `typescript`, `bash`, or `py`, with its file name, line numbers, marked lines such as `2,4-6`, and added and removed lines, and shows the code as plain text for a `lang` such as `cobol`. A `lang` that is a language tag such as `en` or `pt-BR` and names no code language keeps a `<code>` without `filename`, `lines`, `highlight`, or `diff` inline as the language of its text; `ts`, `sh`, and the other code names that are also language subtags mean code. Anywhere else a `<code>` is inline code, where `lang` is a language tag and `filename`, `lines`, `highlight`, and `diff` fail. Fenced code in Markdown is highlighted the same way. The structured components are `<card title eyebrow meta status tone href image>`, whose `image` names an attached image, `<steps>` of `<step title tone>`, `<timeline>` of `<event date title tone>`, `<callout tone title>`, whose `tone` is `info`, `ok`, `warn`, `bad`, or `tip` and picks its icon, `<tabs>` of `<tab label>`, which shows as stacked sections titled by their labels, `<meter value max tone size>`, a `<tree>` of indented text lines, `<compare>` of `<side label tone>`, and an empty `<toc></toc>`, which the server fills with links to the page's `<h2>` headings and gives each heading an id. Components share the attributes `tone` (`neutral`, `accent`, `ok`, `warn`, or `bad`, except that a `<note>` takes no `neutral` and a `<callout>` takes its own tones), `variant` (`subtle`, `solid`, or `outline`), `size` (`sm`, `md`, or `lg`), and `span` (`1` to `3` columns inside `<grid>` or `<columns>`). Each takes only the ones `pageComponents` lists for it, and saving rejects any other attribute or value by name. The `title` of a `<card>`, `<step>`, `<event>`, or `<callout>` is its visible heading. `pageComponents` in `@yargote/artifacts-contracts/page` lists each component with its attributes and allowed values. Components carry no author scripts. In Chrome 152 and newer the platform adds its own enhancement script: a reader can sort a table that has a `<thead>` row, filter one with six or more body rows, copy a code block, read a chart's value on hover or keyboard focus, switch `<tabs>` as tabs, and see the current section marked in the `<toc>`. Other browsers, the app and an export opened without scripts show the complete static page, with tabs as stacked sections. Every element takes `id`, `title`, and `lang`, plus its own attributes. Saving rejects `<style>`, `<script>`, the `style` attribute, event handlers, `data:` URIs, and any other element or attribute, with an `invalid_input` issue at `content.text` that names each one and its line and column. The platform renders a page with its own CSS, fonts, and attached images, so a design change reaches every page without a new revision. A page or Markdown snapshot takes an optional `content.theme` `{ name, accent?, shape? }` that sets its look. `name` is `catppuccin`, the default, or one of the alternative themes `editorial`, `technical`, `modern`, `bold`, and `elegant`, which an agent sets only when the user asks for one. Catppuccin's `accent` is `rosewater`, `flamingo`, `pink`, `mauve`, `red`, `maroon`, `peach`, `yellow`, `green`, `teal`, `sky`, `sapphire`, `blue`, or `lavender`, with `blue` by default. An alternative theme's `accent` is `blue`, `indigo`, `violet`, `magenta`, `copper`, `olive`, `teal`, `cyan`, or `ink`, by default `copper` for editorial, `ink` for technical, `teal` for modern, `indigo` for bold, and `magenta` for elegant. Every theme's `shape` is `hairline`, `bordered`, `filled`, `soft`, or `block`, by default `bordered` for catppuccin and bold, `soft` for editorial and elegant, `hairline` for technical, and `filled` for modern. An accent or shape the theme does not take fails with `invalid_input`, and the message lists only the values of the theme it names. `artifacts themes` prints each theme with its accents, shapes, and defaults. Catppuccin uses Latte in light and Mocha in dark, Inter and JetBrains Mono, and the panel's type scale and radii. Each alternative theme starts from a ground, a type pairing, and a shape of the legacy directions and sets its faces on the panel's type scale: editorial is warm with Fraunces and Literata, technical white with Geist Mono and Geist, modern tinted with Space Grotesk and Inter, bold opens on a deep band of its accent with Newsreader and Public Sans, and elegant is white with Instrument Serif and Inter. The platform derives the colors, fonts, and component shapes from the theme and guarantees WCAG AA in light and dark for every accent: 4.5:1 for text and 3:1 for interface marks. A create that omits the theme, or an update that turns another kind into a page or Markdown without one, stores `{ name: 'catppuccin' }`. Any other write that omits it keeps the head's, and a write with a theme replaces it. A write that sends `content.direction` fails with `invalid_input`, whose message asks for `theme { name, accent?, shape? }`, and writes nothing. `direction` `{ ground, accent, type, shape }` is the legacy read format: a page written before themes may have stored one, reads return it, and it keeps rendering the page's old look until a write sets a theme. A revision with neither renders with Catppuccin. `html`, `text`, and `design` carry their own look and reject a theme or a direction with an `invalid_input` issue. Binary files use `encoding: "base64"` and canonical padded base64. Paths are unique normalized relative paths. Do not use empty, dot, parent, absolute, backslash, percent, or colon path segments. A file cannot also be another file's directory.

```sh
artifacts create --snapshot snapshot.json
artifacts list --limit 25
artifacts read ARTIFACT_ID --out saved.json --quiet
```

`list` prints `{ "items": [...], "nextCursor": ... }` with items newest first by creation time, then by artifact ID. Pass the opaque `nextCursor` unchanged as `--cursor` for the next page; `null` means there are no more artifacts.

Keep the request ID printed for the mutation. Successful JSON goes to stdout; diagnostics and recovery instructions go to stderr. Exit zero indicates command success. A nonzero exit must be inspected before claiming completion.

For `read`, `--out FILE --quiet` saves the returned response without printing successful JSON. It requires a nonempty output path. It preserves the selected response mode, so add `--response full` for snapshot verification. Errors still go to stderr and exit nonzero. Without `--quiet`, `read --out FILE` also prints the response to stdout.

Check installed help for `--quiet` support before running these examples. Older versions, including `0.1.0-beta.1`, can suppress stdout with `artifacts read ARTIFACT_ID --out saved.json > /dev/null`. This redirection preserves stderr and the command's exit status. Use the same fallback for the revision reads below.

## Prepare a design canvas

Read the design skill's `references/canvas.md` through `artifacts skills get artifacts-design --full`. Keep the index in `my-canvas/canvas.json` and complete UTF-8 board documents in `my-canvas/boards/*.html`.

```sh
artifacts skills path artifacts-cli
node <returned-skill-directory>/scripts/prepare-retained.mjs ./my-canvas > snapshot.json
artifacts create --snapshot snapshot.json
```

The positional form accepts exactly one directory. It preserves the index text and board HTML, sorts snapshot files by path, validates the complete `design` snapshot with the installed contracts, and rejects missing or orphan boards. It uses the directory basename as the title and an empty description. Edit the emitted metadata before saving when needed. Keep the script under the path returned by `skills path` so its package dependencies resolve. All board data, embedded fonts, index text, and metadata share the 1 MiB budget.

The existing named-option form of `prepare-retained.mjs` builds a private retained-verification config from saved receipts and an independent read. It does not prepare a content snapshot. The two input forms cannot be combined.

## Organize projects

Check that installed help lists `projects` and `move` before using them.

```sh
artifacts create --snapshot snapshot.json --project "Client onboarding"
artifacts projects
artifacts list --project "client onboarding"
artifacts move ARTIFACT_ID --project Archive
artifacts move ARTIFACT_ID --no-project
```

A project name contains 1 to 80 characters after trimming and NFC normalization, without control characters. A name that matches an existing project regardless of letter case joins it and keeps its stored spelling. Every read and list item includes `project`, a name or null. `projects` prints `{ "items": [{ "name": "Client onboarding", "artifactCount": 1 }] }`, ordered by name without regard to letter case. A project exists only while it contains an artifact.

`move` takes at least one of `--project NAME`, `--no-project`, `--slug SLUG`, or `--no-slug`, and at most one from each pair. It prints `{ "artifactId": "...", "project": "Archive" }`, or `null` for the project after `--no-project`. An option left out keeps that value. It creates no revision and leaves the publication unchanged. Moving to the current project succeeds without change. A lost move response is recovered with `retry REQUEST_ID` like any other retained mutation.

## Name pages with slugs

Check that installed help lists `--slug` before using it.

```sh
artifacts create --snapshot snapshot.json --project "Mi wiki" --slug concepts/rag
artifacts read --project "mi wiki" --slug concepts/rag
artifacts read --slug index
artifacts move ARTIFACT_ID --slug concepts/retrieval
artifacts move ARTIFACT_ID --no-slug
```

A slug contains 1 to 160 characters of lowercase ASCII kebab-case segments separated by `/`, such as `concepts/rag` or `index`. It is never normalized, and a trailing `.md` is rejected with a hint to remove it. A slug is unique within the owner's project, matched by the project's stored spelling. Artifacts without a project share one unfiled namespace, which `read --slug` without `--project` reads. Every read and list item includes `slug`, a name or null.

`read` takes exactly one of an ID or `--slug`. `--project` applies only with `--slug`. A used slug fails `create` with `slug_conflict`, status 409, and the holder's `artifactId` in `details`. A locator with no artifact fails with `not_found`. `move ID --slug SLUG` renames a page in its project, and `move ID --no-slug` clears the slug. A move to another project keeps the slug unless `--slug` or `--no-slug` changes it. A move fails with `slug_conflict` and changes nothing when the target project already uses the target slug. A slug change creates no revision.

## Search pages

Check that installed help lists `search` before using it.

```sh
artifacts search envigado
artifacts search "tarde envigado" --project "mi wiki"
artifacts search envigado --limit 5 --cursor 5
```

`search QUERY` finds owned artifacts whose head revision contains every term. Markdown and text match by title, description, and content. HTML and pages match by title, description, and visible text, without tags, attributes, scripts, or styles. A design matches by title and description only. Quote a query with spaces. The query is plain text of 1 to 256 characters. Every whitespace-separated term must match, letter case and accents are ignored, and operators or punctuation in the query are treated as text, so input such as `"foo" OR NEAR(` never fails with a syntax error. Attachments, older revisions, and artifacts shared with the caller are not searched. `--project` matches regardless of letter case. `--limit` is 1 to 25 and defaults to 10. Items are `{ artifactId, project, slug, title, snippet, rank }`, ordered by `rank` and then `artifactId`. `rank` is the FTS5 `bm25` score, where lower is more relevant, and `snippet` is an excerpt with each match wrapped in `**`. Pass `nextCursor` as `--cursor` for the next page; `null` means there are no more results.

## Apply a batch

Check that installed help lists `batch` before using it.

```sh
artifacts batch --command ingest.json
```

The file holds `{ requestId, operations }`. Each operation is `{ op: 'create', snapshot, project?, slug? }`, `{ op: 'update', snapshot, expectedRevisionId? }` addressed by exactly one of `artifactId` or `slug`, with `project` only alongside `slug`, `{ op: 'edit', edits, metadata?, theme?, expectedRevisionId? }` with the same address and the fields of an `edit` file, or `{ op: 'move', project?, slug? }` addressed by exactly one of `artifactId` or `from: { project?, slug }`. The server applies an edit's replacements to the head at that point in the batch, including a page that an earlier operation created or updated. A move takes the `move` fields: it needs `project`, `slug`, or both, an absent field keeps its value, and `null` clears it. A slug may name a page created earlier in the same batch, and later operations address a moved page by its new slug. `expectedRevisionId` must equal the head at that point in the batch, and it may be omitted only for a page that an earlier operation in the batch created or updated, whose revision ID the caller cannot know. Operations run in order, and the first failure commits nothing: its error, such as `conflict` with `currentRevisionId`, `edit_mismatch` with `editIndex`, `slug_conflict`, or `not_found`, carries `index`, the 0-based position of the failing operation. Each snapshot, an edited one included, keeps the 1 MiB and 32-file limits, and the snapshots the batch writes have a 4 MiB ceiling of decoded content and metadata. The result is `{ results: [{ index, artifactId, revisionId }] }`, one entry per operation. A move creates no revision, so its `revisionId` is the head it left in place. The batch writes one receipt: the same `requestId` returns it, and a changed batch fails with `request_conflict`. Search reflects the batch when it commits. A batch never publishes. The CLI retains the command file before submission, so `artifacts retry REQUEST_ID` replays a lost batch exactly as it was written.

## Edit without losing retained data

`edit` is the normal way to revise an artifact. Read the head, copy the exact text to change into `edits.json`, and pass the observed revision. The server applies the replacements, so the command never sends the snapshot, its embedded fonts, or its attachments.

```json
{
	"edits": [{ "old": "<h2>Draft findings</h2>", "new": "<h2>Findings</h2>" }],
	"metadata": { "title": "Reviewed project note" }
}
```

```sh
artifacts read ARTIFACT_ID --out current.json --quiet
artifacts edit ARTIFACT_ID --edits edits.json --expected-revision REVISION_ID
artifacts edit --project "Mi wiki" --slug log --edits edits.json --expected-revision REVISION_ID
```

Each `old` must appear exactly once in the text at that point; add surrounding text to make it unique, or set `"all": true` to replace every occurrence. `new` must differ from `old`. Replacements see the lean text a default read prints, so `old` and `new` may include its `elided:sha256:<hex>:<bytes>` markers exactly as printed; a marker kept in the result keeps its bytes, and a changed or invented one fails with `unresolved_elision` and saves nothing. Replacements apply in order, each to the result of the ones before it. `metadata` changes `title`, `description`, or `custom` and keeps the fields it leaves out, and a metadata-only edit omits `edits`. `theme` `{ name, accent?, shape? }` replaces the look of a page or Markdown and keeps the text, and a theme-only edit omits `edits` too. An edit that sends `direction` fails with `invalid_input` and asks for `theme`. If a replacement fails, nothing is written and the command fails with `edit_mismatch`, `editIndex`, `reason` `not_found` or `ambiguous`, and `count`. Read again, fix that replacement, and run a new command, because the CLI retained the failed one.

To change the attachments or the content kind, or to rewrite most of the content, read the current head, preserve untouched data in `next-snapshot.json`, and use that observed revision. The default read is lean. Keep its `elided:sha256:<hex>:<bytes>` markers and its attachments without `data` exactly as printed, and the server restores their bytes from that revision. Send a complete `data:` URI or file `data` only for an image or file you add or replace. A changed or invented marker or digest fails with `unresolved_elision` and saves nothing.

```sh
artifacts update ARTIFACT_ID --snapshot next-snapshot.json --expected-revision REVISION_ID
```

A complete command file can preserve a caller-owned request ID, snapshot, and expected revision. Use `artifacts create --command create.json`, `artifacts update --command update.json`, `artifacts edit --command edit.json`, or `artifacts publish --command publish.json`. Do not add `response: "full"` to an existing command that omitted it. Optional response modes affect exact mutation identity.

Command files contain the command itself, without the CLI's retained-operation wrapper.

| Command | Required JSON fields |
| --- | --- |
| `create` | `requestId`, `snapshot` |
| `update` | `requestId`, `artifactId`, `expectedRevisionId`, `snapshot` |
| `publish` | `requestId`, `artifactId`, `revisionId`, `expectedPublicationVersion` |

`requestId` is a caller-chosen string of 8 to 128 characters. Create, update, and edit also accept optional `response` with value `lean`, `full`, or `compact`, and omitted means `lean`. Create also accepts an optional `project` name and an optional `slug`. This complete update example replaces a snapshot. Substitute the observed IDs and preserve all required content and attachments in its `snapshot`.

```json
{
  "requestId": "reviewed-update-001",
  "artifactId": "OBSERVED_ARTIFACT_ID",
  "expectedRevisionId": "OBSERVED_HEAD_REVISION_ID",
  "snapshot": {
    "metadata": { "title": "Reviewed project note", "description": "A retained note" },
    "content": { "kind": "text", "text": "Reviewed content." },
    "files": []
  }
}
```

Create uses the same `requestId` and complete `snapshot` fields without artifact or expected-revision IDs. A complete publication command has this shape. Replace zero with the observed publication version when already published.

```json
{
  "requestId": "reviewed-publish-001",
  "artifactId": "OBSERVED_ARTIFACT_ID",
  "revisionId": "SELECTED_REVISION_ID",
  "expectedPublicationVersion": 0
}
```

## Inspect history and publish

```sh
artifacts history ARTIFACT_ID --summary
artifacts read ARTIFACT_ID --revision REVISION_ID --out historical.json --quiet
artifacts publish ARTIFACT_ID --revision REVISION_ID --expected-version 0
```

The publication example applies only to an unpublished artifact. For an existing publication, replace zero with the `publication.version` observed in a current read.

History prints lean revisions by default, `--summary` prints sizes and digests only, and `--full` prints every byte. History returns `nextBeforeSequence`; pass it as `--before-sequence N` to continue. List returns `nextCursor`; pass it as `--cursor CURSOR`. Do not substitute an offset or assume that one page contains everything.

## Share publication access

Check installed help for these commands. They are available from `0.1.0-beta.6`.

```sh
artifacts share ARTIFACT_ID --email ana@example.com --request-id share-ana-001
artifacts shares ARTIFACT_ID
artifacts unshare ARTIFACT_ID SHARE_ID --request-id unshare-ana-001
artifacts retry share-ana-001
```

Share requires the owner's `artifacts:publish` scope, trims and lowercases the email, and prints a share with `shareId`, `artifactId`, `kind: "email"`, `value`, and `createdAt`. `shares` requires the same scope and prints `{ "items": [...] }` with current grants without retaining a mutation. Use an observed `shareId` to unshare. Unshare requires the same scope. Unshare and its successful retry exit zero with empty stdout.

The publication admits the owner and signed-in users whose verified email matches a current share. Guests see the published revision and attachments. History, export, editing, and project moves remain owner-only. Shares before first publication wait for publication. Add `--notify` to request one invitation email. Invited people can sign in with an email code when the server enables email.

Share and unshare retain complete normalized commands. `retry REQUEST_ID` replays the original operation. A historical share replay does not regrant revoked access, and an old unshare replay leaves a deliberate new share intact. Verify current grants with `shares ARTIFACT_ID` after a replay.

Share with `--notify` to request one email attempt. Access succeeds when mail is disabled or the owner has used the daily allowance. The JSON result adds `notification.status` as `requested` or `skipped`, with `disabled` or `rate_limited` as the skip reason. `requested` does not confirm delivery. A crash after commit can lose the message. An exact retry preserves the captured flag and never sends a second email. Use a new deliberate command to request another attempt for existing access. Each share gets at most one invitation every 24 hours; an earlier request is skipped as `rate_limited`.

Owners can reserve 100 invitations per UTC day. Revoke, deletion, and failed delivery do not refund reservations. New access is limited to 100 people per artifact and 1000 grants per owner. Existing access remains listable and revocable.

## Verify the exact saved revision

When the user asks for proof in the panel or the protected publication, follow [the retained revision recipe](verify-retained.md). Retain each successful write stdout in a private receipt file. The recipe extracts its IDs, performs a full independent explicit-revision read, and prepares the existing verifier config without authoring or account mutations. It includes an installed-browser path and identifies the additional capabilities for complete verification.

## Retry and export

```sh
artifacts retry REQUEST_ID
artifacts export ARTIFACT_ID --revision REVISION_ID --out artifact.zip
```

`retry` loads the saved complete operation. It does not prepare a new edit or change expected versions. Keep the record after an uncertain result. After a 429 `rate_limited` error, wait `details.retryAfter` seconds and retry the same request ID. A 413 `storage_quota` error means the owner's 256 MiB of retained revisions is full, so retrying cannot succeed. The server checks current authority before replaying an original receipt.

`read --out` and `export --out` create files exclusively. Use a new destination if one already exists. Do not delete an existing output merely to rerun an example.

The archive contains `artifact.json`, `content.html`, `content.md`, `content.txt`, `content.json`, or `content.page.html`, and attachments under `files/`. A page also has `index.html`, the page rendered as the publication serves it to Chrome, enhancement script included, and the manifest names its `rendered.designVersion`. Inspect the manifest's artifact and revision IDs, content, and required attachment bytes. Exporting the same retained revision through REST, MCP, or the panel must yield identical ZIP bytes.
