# Artifacts CLI reference

The `artifacts` Node CLI reads and writes retained artifacts through REST. It prints JSON results to stdout and diagnostics to stderr. Offline skills commands print plain text. Node 24 or later is required. Its private credential database uses Node's experimental built-in SQLite API.

The `@yargote/artifacts-cli` package exposes the `artifacts` binary as compiled ESM JavaScript. Its client and contracts dependencies install automatically. Repository development uses `pnpm artifacts` with the same command syntax.

## Install the beta

Use Node 24 or later. The beta targets macOS and Linux. Windows has not been verified.

Choose one persistent installation:

```sh
npm install --global @yargote/artifacts-cli@0.1.0-beta.14
# Or, with pnpm and an existing global bin directory on PATH:
pnpm add --global @yargote/artifacts-cli@0.1.0-beta.14
artifacts --version
```

If pnpm reports that no global bin directory exists, run `pnpm setup` and reopen your shell before installation.

For one-off execution, pin the same version:

```sh
npx --yes @yargote/artifacts-cli@0.1.0-beta.14 --help
pnpm dlx @yargote/artifacts-cli@0.1.0-beta.14 --help
```

`@beta` follows future prereleases. Exact versions remain reproducible. No stable `latest` release is part of this beta. An organization's pnpm minimum release age or trust policy can delay a new release. Follow that policy rather than disabling it globally.

## Complete first use

Check `artifacts --help` for saved-connection support. With an older package that requires a server on every command, keep `ARTIFACTS_SERVER` set to the selected REST resource.

An existing Artifacts account is required. Select the REST OAuth resource, which is the API origin without `/mcp`. When upgrading an older deployment, complete the [hostname migration](../../docs/deployment.md#migrate-to-sparkydevscom-hostnames) before using the address below.

```sh
artifacts login --server 'https://artifacts-api.sparkydevs.com'
artifacts whoami
```

Login opens browser authorization. After you approve access and the CLI verifies your identity, it saves the resolved REST resource in private state. A new terminal can run `artifacts whoami` without a server option or environment variable. It prints JSON with your user ID and scopes.

Use `artifacts login --no-browser` to open the printed authorization URL yourself on the same machine. This manual flow saves the connection only after identity verification succeeds.

Create `snapshot.json`:

```json
{
	"metadata": { "title": "My first CLI artifact", "description": "Created through REST" },
	"content": { "kind": "text", "text": "Hello from the Artifacts CLI." },
	"files": []
}
```

```sh
artifacts create --snapshot snapshot.json
artifacts list --limit 5
```

The create result contains `artifactId` and `headRevisionId`. Use those values to read, publish, and export the exact revision:

```sh
artifacts read ARTIFACT_ID
artifacts publish ARTIFACT_ID --revision REVISION_ID --expected-version 0
artifacts export ARTIFACT_ID --revision REVISION_ID --out artifact.zip
artifacts logout
```

A publication URL requires sign-in. It opens for the owner and for a user whose verified email equals an email share of the artifact. That user sees only the published revision and its attachments. A retained request ID appears on stderr before each mutation. If the response is lost, run `artifacts retry REQUEST_ID` with the same server and state directory. Keep that state directory when upgrading, reinstalling, or switching between global and one-off execution.

## Upgrade or uninstall

Install another exact version with the same package manager to change the executable version. Credentials and retained operation files live outside the package installation and remain available.

```sh
npm uninstall --global @yargote/artifacts-cli
# Or:
pnpm remove --global @yargote/artifacts-cli
```

Run `artifacts logout` before uninstalling if you want to clear credentials. Uninstalling does not delete retained operations.

## Server and local state

Skills, help, and version commands work without a server or login. Skills commands do not read credentials or create private state. They accept and ignore global `--server` and `--state-dir` values, including their environment defaults.

`--server RESOURCE` overrides `ARTIFACTS_SERVER`, which overrides the connection saved by the last successful login in the selected state directory.

An ordinary command override applies to that command and does not replace the saved connection. A later successful login replaces it with the verified canonical REST resource. A failed login to another server preserves the previous selection and its credentials.

Login also accepts an MCP resource that advertises its REST resource. Use the configured `API_URL` origin to call REST under `/v1`.

Without an override or saved connection, run `artifacts login --server RESOURCE` first. The CLI has no production default and does not rewrite the supplied URL. Existing installations keep their exact-resource credentials, but must complete a successful login to save a connection.

Older deployments without `API_URL` still use their complete MCP resource and routes under `/mcp/v1`.

A hostname change requires a new `artifacts login --server RESOURCE`. Credentials and retained operations remain bound to their exact original resource. Do not move an old operation file to the new resource or redirect its bearer requests.

`--state-dir DIR` overrides `ARTIFACTS_STATE_DIR`. The default is `~/.local/state/artifacts`. The state directory must be private and owned by the current user. Each state directory has its own saved connection and credential profiles. Credentials and the saved connection share one private database, separate from operation files. Profiles bind credentials to the exact resource. Retained operation paths hash the resource and request ID, so request IDs cannot select filesystem paths.

HTTPS is required except for HTTP on the literal loopback addresses `127.0.0.1` and `[::1]`. The name `localhost` is rejected because it can resolve to another host; use `http://127.0.0.1` instead. This rule covers the server URL, an advertised `artifacts_rest_resource`, and the OAuth endpoints. Server URLs cannot contain credentials, a query, or a fragment.

## Authentication

`artifacts login --server RESOURCE` verifies protected-resource metadata. If a resource advertises `artifacts_rest_resource`, the relation may name the same resource or one distinct REST resource. Login verifies metadata for a distinct resource and prints its REST URL to stderr. The distinct resource may omit the relation or name itself, but cannot name another resource. After identity verification, login saves that REST URL for later commands. An existing `ARTIFACTS_SERVER` still overrides it. Unset the variable to use the saved connection. Login anonymously checks `<resource>/v1/identity` before registering a public native OAuth client and opening browser authorization with PKCE. This check confirms REST compatibility. Login verifies your identity again with the received token before atomically saving credentials and the connection.

Errors identify the phase, method, endpoint, and HTTP status when a response exists. Network failures have no HTTP status. If the compatibility check fails, confirm the configured REST URL with your service administrator. A valid MCP metadata document alone does not establish REST compatibility.

`--no-browser` runs the same checks and prints the authorization URL for manual navigation. The loopback callback listener starts before browser navigation. Login requests read, write, and publication scopes. Client registration is reused for the profile.

`artifacts whoami` returns the verified user, session, OAuth client, and scopes.

`artifacts logout` clears local credentials and attempts to revoke the refresh token. It preserves the saved connection, so `artifacts login` can reuse the server without another URL. Its JSON contains `signedOut: true` and `remoteRevocation` with `confirmed`, `unconfirmed`, or `not-needed`. Issued access JWTs can remain valid until expiry or central-session revocation.

`ARTIFACTS_ACCESS_TOKEN` supplies an access token for automation. It does not require local login. Tokens are never command arguments or retained operation fields.

The private `credentials.sqlite` file stores credentials. The separate `credentials-lock.sqlite` file contains no credentials and holds a SQLite write lock to serialize refresh and logout across processes. A committed uncertainty marker in the data file survives process death, while SQLite releases the lock. Login and logout generations prevent a late browser callback from restoring signed-out credentials. An uncertain refresh requires login.

## Command syntax

`artifacts --help` prints this command reference. `artifacts --version` prints the installed package version without requiring a server or login.

```text
artifacts login [--no-browser]
artifacts logout
artifacts whoami
artifacts create --snapshot FILE [--project NAME] [--slug SLUG] [--request-id ID]
                 [--response lean|full|compact]
artifacts create --command FILE
artifacts list [--limit N] [--cursor CURSOR] [--project NAME]
artifacts projects
artifacts themes
artifacts search QUERY [--project NAME] [--limit N] [--cursor CURSOR]
artifacts batch --command FILE
artifacts read ID [--revision REV] [--response lean|full|compact] [--out FILE [--quiet]]
artifacts read --slug SLUG [--project NAME] [--revision REV] [--response lean|full|compact]
               [--out FILE [--quiet]]
artifacts update ID --snapshot FILE --expected-revision REV [--request-id ID]
                 [--response lean|full|compact]
artifacts update [ID] --command FILE
artifacts edit ID --edits FILE --expected-revision REV [--request-id ID]
               [--response lean|full|compact]
artifacts edit --slug SLUG [--project NAME] --edits FILE --expected-revision REV
               [--request-id ID] [--response lean|full|compact]
artifacts edit [ID] --command FILE
artifacts history ID [--limit N] [--before-sequence N] [--summary | --full]
artifacts publish ID --revision REV --expected-version N [--request-id ID]
artifacts publish [ID] --command FILE
artifacts export ID --revision REV --out FILE
artifacts move ID [--project NAME | --no-project] [--slug SLUG | --no-slug] [--request-id ID]
artifacts share ID --email EMAIL [--notify] [--request-id ID]
artifacts shares ID
artifacts unshare ID SHARE_ID [--request-id ID]
artifacts retry REQUEST_ID
artifacts skills [list]
artifacts skills get NAME [--full]
artifacts skills get --all [--full]
artifacts skills path [NAME]
artifacts skills install [NAME] [--agent claude] [--global] [--force]
```

Global `--server RESOURCE` and `--state-dir DIR` options can appear before or after the command. Options cannot be repeated. Unknown options and options for another command fail before submission.

## Bundled skills

Check `artifacts --help` for `skills` support. The published `0.1.0-beta.1` package predates this command group. These commands describe the current source and packages built from it.

`artifacts skills` and `artifacts skills list` print each bundled skill's name and description, separated by a tab. The catalog contains `artifacts-cli` and `artifacts-design`, which owns the design of pages and HTML Documents: the page components and themes, and for Documents the bundled fonts and the font embedding script. Their complete source directories are bundled with the CLI, so the instructions match the installed version and work offline.

`artifacts skills get artifacts-cli` prints the complete `SKILL.md` without headers or changes to its bytes. `--full` includes every bundled reference and template. Binary files such as fonts appear as a marker with their size, for example `=== artifacts-design/fonts/public-sans.woff2 (binary, 26636 bytes) ===`; read them from `artifacts skills path artifacts-design`. Each file starts with a catalog-relative marker such as `=== artifacts-cli/references/commands.md ===`. `artifacts skills get --all` prints every `SKILL.md` with these markers. Add `--full` to include every skill's support files.

`artifacts skills path` prints the absolute bundled catalog directory. Add a skill name to print that skill's directory. These paths belong to the CLI package and do not depend on the current directory.

Install a discovery skill for an agent with one of these commands.

| Command | Destination |
| --- | --- |
| `artifacts skills install` | `./.agents/skills/artifacts-cli/SKILL.md` |
| `artifacts skills install --agent claude` | `./.claude/skills/artifacts-cli/SKILL.md` |
| `artifacts skills install --global` | `~/.agents/skills/artifacts-cli/SKILL.md` |
| `artifacts skills install --agent claude --global` | `~/.claude/skills/artifacts-cli/SKILL.md` |

The optional name defaults to `artifacts-cli`. The default destination always uses `.agents`, even if `.claude` already exists. Only explicit `--agent claude` selects `.claude`. Local paths resolve from the current directory. Global paths resolve from the user's home directory.

The command prints the absolute destination. It leaves identical files unchanged, including their modification time. A differing file requires `--force`. Forced installation replaces only `SKILL.md` and preserves neighboring files. A directory or symbolic link at `SKILL.md` is rejected.

The discovery file instructs the agent to run `artifacts skills get artifacts-cli --full` and follow the returned instructions. It contains no copied workflow or fixed package path. After a CLI upgrade, the same discovery command loads that installed version's skill.

## Themes

`artifacts themes` prints the page themes as JSON, `{ "themes": [...] }`. Each entry holds the theme's `name`, the `accents` and `shapes` it takes, and its default `accent` and `shape`. The list comes from the installed contracts package, so the command works offline without a server or login. A page or Markdown snapshot names a theme in `content.theme`, described in [Artifact input and output](#artifact-input-and-output).

## Artifact input and output

Create and update snapshot files contain a domain snapshot. An update snapshot can also be the lean snapshot of a read, described below. `content.kind` is `html`, `markdown`, `text`, `design`, or `page`. A page's `content.text` is an HTML body fragment in the page vocabulary: headings, paragraphs, lists, description lists, blockquotes, figures, sections, `header`, `aside`, links, inline text elements, and `<img src alt>` whose `src` names an image attachment by path, plus the platform's components: `<stats>` of `<stat value>` figures, `<pill tone>`, `<note tone>`, `<panel>`, `<details>`, `<rows>` of expandable `<details>` rows, `<table>`, whose cells that hold a figure stay on one line, `<footer>`, the layouts `<columns>`, `<sidebar>` and `<grid>`, which stack on narrow screens, `<chart type label unit>` with `<data value>` children for one series, or `<series name>` children that each hold `<data>` for two to six series, where a lone `<series>` fails since one series is written as `<data>`, which the server draws as a `bar`, `line`, `donut`, `area` (stacked from zero), `stacked` (stacked horizontal bars), or `scatter` SVG chart in the theme's series colors, with a legend for several series and every value as text for screen readers; `bar` and `donut` draw one series, and a `scatter` point is `<data x value>`, inline `<svg>` diagrams whose `fill` and `stroke` take only a colour token, `currentColor`, or `none`, and code blocks. A `<code>` with `filename`, `lines`, `highlight`, or `diff`, or with a `lang` that names a code language or is not a language tag, is a code block when it holds only text and stands among blocks: outside `<p>` and `<pre>`, with no text or inline element beside it except another such `<code>`. The server highlights a code block in the theme's colors in one of 30 languages, named in any letter case or by an alias such as `typescript`, `bash`, or `py`, with its file name, line numbers, marked lines such as `2,4-6`, and added and removed lines, and shows the code as plain text for a `lang` such as `cobol`. A `lang` that is a language tag such as `en` or `pt-BR` and names no code language keeps a `<code>` without `filename`, `lines`, `highlight`, or `diff` inline as the language of its text; `ts`, `sh`, and the other code names that are also language subtags mean code. Anywhere else a `<code>` is inline code, where `lang` is a language tag and `filename`, `lines`, `highlight`, and `diff` fail. Fenced code in Markdown is highlighted the same way. The structured components are `<card title eyebrow meta status tone href image>`, whose `image` names an attached image, `<steps>` of `<step title tone>`, `<timeline>` of `<event date title tone>`, `<callout tone title>`, whose `tone` is `info`, `ok`, `warn`, `bad`, or `tip` and picks its icon, `<tabs>` of `<tab label>`, which shows as stacked sections titled by their labels, `<meter value max tone size>`, a `<tree>` of indented text lines, `<compare>` of `<side label tone>`, and an empty `<toc></toc>`, which the server fills with links to the page's `<h2>` headings and gives each heading an id. Components share the attributes `tone` (`neutral`, `accent`, `ok`, `warn`, or `bad`, except that a `<note>` takes no `neutral` and a `<callout>` takes its own tones), `variant` (`subtle`, `solid`, or `outline`), `size` (`sm`, `md`, or `lg`), and `span` (`1` to `3` columns inside `<grid>` or `<columns>`). Each takes only the ones `pageComponents` lists for it, and saving rejects any other attribute or value by name. The `title` of a `<card>`, `<step>`, `<event>`, or `<callout>` is its visible heading. `pageComponents` in `@yargote/artifacts-contracts/page` lists each component with its attributes and allowed values. Components carry no author scripts. In Chrome 152 and newer the platform adds its own enhancement script: a reader can sort a table that has a `<thead>` row, filter one with six or more body rows, copy a code block, read a chart's value on hover or keyboard focus, switch `<tabs>` as tabs, and see the current section marked in the `<toc>`. Other browsers, the app and an export opened without scripts show the complete static page, with tabs as stacked sections. Every element takes `id`, `title`, and `lang`, plus its own attributes. Saving rejects `<style>`, `<script>`, the `style` attribute, event handlers, `data:` URIs, and any other element or attribute, with an `invalid_input` issue at `content.text` that names each one and its line and column. The platform renders a page with its own CSS, fonts, and attached images, so a design change reaches every page without a new revision. A page or Markdown snapshot takes an optional `content.theme` `{ name, accent?, shape? }` that sets its look. `name` is `catppuccin`, the default, or one of the alternative themes `editorial`, `technical`, `modern`, `bold`, and `elegant`, which an agent sets only when the user asks for one. Catppuccin's `accent` is `rosewater`, `flamingo`, `pink`, `mauve`, `red`, `maroon`, `peach`, `yellow`, `green`, `teal`, `sky`, `sapphire`, `blue`, or `lavender`, with `blue` by default. An alternative theme's `accent` is `blue`, `indigo`, `violet`, `magenta`, `copper`, `olive`, `teal`, `cyan`, or `ink`, by default `copper` for editorial, `ink` for technical, `teal` for modern, `indigo` for bold, and `magenta` for elegant. Every theme's `shape` is `hairline`, `bordered`, `filled`, `soft`, or `block`, by default `bordered` for catppuccin and bold, `soft` for editorial and elegant, `hairline` for technical, and `filled` for modern. An accent or shape the theme does not take fails with `invalid_input`, and the message lists only the values of the theme it names. `artifacts themes` prints each theme with its accents, shapes, and defaults. Catppuccin uses Latte in light and Mocha in dark, Inter and JetBrains Mono, and the panel's type scale and radii. Each alternative theme starts from a ground, a type pairing, and a shape of the legacy directions and sets its faces on the panel's type scale: editorial is warm with Fraunces and Literata, technical white with Geist Mono and Geist, modern tinted with Space Grotesk and Inter, bold opens on a deep band of its accent with Newsreader and Public Sans, and elegant is white with Instrument Serif and Inter. The platform derives the colors, fonts, and component shapes from the theme and guarantees WCAG AA in light and dark for every accent: 4.5:1 for text and 3:1 for interface marks. A create that omits the theme, or an update that turns another kind into a page or Markdown without one, stores `{ name: 'catppuccin' }`. Any other write that omits it keeps the head's, and a write with a theme replaces it. A write that sends `content.direction` fails with `invalid_input`, whose message asks for `theme { name, accent?, shape? }`, and writes nothing. `direction` `{ ground, accent, type, shape }` is the legacy read format: a page written before themes may have stored one, reads return it, and it keeps rendering the page's old look until a write sets a theme. A revision with neither renders with Catppuccin. `html`, `text`, and `design` carry their own look and reject a theme or a direction with an `invalid_input` issue.

```json
{
	"metadata": { "title": "Example", "description": "A retained document", "custom": { "team": "design" } },
	"content": { "kind": "html", "text": "<h1>Example</h1>" },
	"files": [{ "path": "data.txt", "mediaType": "text/plain", "encoding": "utf8", "data": "retained attachment" }]
}
```

`read --out FILE` saves the returned artifact JSON and also prints it to stdout. Add `--quiet` to suppress successful stdout while saving the same bytes for the selected response mode. `--quiet` is available only for `read` and requires a nonempty `--out FILE`. Errors still go to stderr and exit with code `1`.

Check installed help for `--quiet` support. Version `0.1.0-beta.1` predates this option. With that version, `artifacts read ARTIFACT_ID --out saved.json > /dev/null` suppresses stdout while preserving stderr and the exit status.

`read --response full` contains the complete snapshot under `revision.snapshot`. `export --out FILE` saves the exact ZIP and prints its filename, local path, media type, SHA-256, and byte count. A page's ZIP also holds `index.html`, the page rendered as the publication serves it to Chrome, enhancement script included, and its `artifact.json` names that `rendered.designVersion`. Output files use exclusive creation and never overwrite an existing path.

History defaults to lean revisions. `--full` returns complete revisions and `--summary` returns revision metadata and attachment summaries. The two options cannot be combined. `--before-sequence` continues a page. `list` prints artifacts newest first by creation time, then by artifact ID, and `list --cursor` continues the list from the previous `nextCursor`, an opaque string to pass back unchanged.

## Lean responses

Create, read, update, and history print lean revisions by default. Each `data:` URI longer than 1024 bytes in the content, or in the HTML of a design board, becomes `elided:sha256:<hex>:<bytes>`, where `<hex>` is the SHA-256 of the exact URI text and `<bytes>` its UTF-8 length. Each attachment outside the design boards becomes `{ "path", "mediaType", "encoding", "sha256", "size" }` without `data`, where `sha256` and `size` describe the decoded bytes. `--response full` and `history --full` print the stored bytes. `--response compact` prints sizes and digests only.

`update` and `edit` accept a lean snapshot. The server restores each marker and elided file from the previous revision before it saves, so changing only the text keeps every image and attachment byte for byte. A marker or file that matches nothing in that revision fails with `unresolved_elision` and saves nothing. `create` has no previous revision, so a lean create fails the same way. A `batch` update is restored from the head before that operation.

## Projects

A project groups artifacts by name. `create --snapshot FILE --project NAME` files the new artifact under that project. A name that matches an existing project regardless of letter case reuses its stored spelling, so `--project alpha` joins `Alpha`. Names are trimmed and NFC-normalized, contain 1 to 80 characters, and cannot contain control characters. A complete create command file can include the same optional `project` field.

```sh
artifacts create --snapshot snapshot.json --project Alpha
artifacts list --project alpha
artifacts projects
artifacts move ARTIFACT_ID --project Beta
artifacts move ARTIFACT_ID --no-project
```

Every artifact read and list item includes `project`, a name or null. `projects` prints `{ "items": [{ "name": "Alpha", "artifactCount": 1 }] }`, ordered by name without regard to letter case. A project exists only while it contains an artifact.

`move ID` requires at least one of `--project NAME`, `--no-project`, `--slug SLUG`, or `--no-slug`, and accepts at most one from each pair. An option left out keeps that value. It prints `{ "artifactId": "...", "project": "Beta" }` with the stored spelling, or `null` after `--no-project`. Move never creates a revision or changes the publication. Moving to the current project succeeds without change. Move is a retained mutation like the others, so `retry` recovers a lost response.

Version `0.1.0-beta.4` and earlier parse artifact responses strictly and fail with `invalid_response` against a server that returns `project`. Upgrade the CLI together with the server.

## Slugs

A slug names a page within its project, so `read` can find it without its ID. `create --slug SLUG` sets it. A slug contains 1 to 160 characters of lowercase ASCII kebab-case segments separated by `/`, such as `concepts/rag` or `index`. It is never normalized, and a trailing `.md` is rejected with a hint to remove it. A complete create command file can include the same optional `slug` field.

```sh
artifacts create --snapshot snapshot.json --project Mi-Wiki --slug concepts/rag
artifacts read --project mi-wiki --slug concepts/rag
artifacts read --slug index
artifacts move ARTIFACT_ID --slug concepts/retrieval
artifacts move ARTIFACT_ID --no-slug
```

A slug is unique within the owner's project, matched by the project's stored spelling. Artifacts without a project share one unfiled namespace, which `read --slug` reads without `--project`. `read` takes exactly one of an ID or `--slug`, and `--project` applies only with `--slug`. A used slug fails `create` with `slug_conflict`, status 409, and the holder's `artifactId`. A locator with no artifact fails with `not_found`. Every artifact read and list item includes `slug`, a name or null. Version `0.1.0-beta.7` and earlier reject responses that include `slug` with `invalid_response`.

`move ID --slug SLUG` renames a page in its project, and `move ID --no-slug` clears the slug. A move to another project keeps the slug. A move fails with `slug_conflict`, status 409, and the holder's `artifactId` when the target project already uses the target slug, and then changes nothing. A slug change creates no revision. Verify the new slug with `read`. The move result is unchanged, so published CLI versions keep working against this server.

## Search pages

`search QUERY` finds owned artifacts whose head revision contains every term of `QUERY`. Markdown and text match by title, description, and content. HTML and pages match by title, description, and visible text, without tags, attributes, scripts, or styles. A design matches by title and description only. Quote a query that contains spaces.

```sh
artifacts search envigado
artifacts search "tarde envigado" --project mi-wiki
artifacts search envigado --limit 5 --cursor 5
```

The query is plain text of 1 to 256 characters. Every whitespace-separated term must match, letter case and accents are ignored, and operators or punctuation in the query are treated as text, so input such as `"foo" OR NEAR(` never fails with a syntax error. Attachments, older revisions, and artifacts shared with the caller are not searched. `--project NAME` limits results to one project, matched regardless of letter case. `--limit` is 1 to 25 and defaults to 10. The command prints `{ "items": [...], "nextCursor": "10" }`; pass `nextCursor` as `--cursor` for the next page, and `null` means there are no more results. Items are `{ artifactId, project, slug, title, snippet, rank }`, ordered by `rank` and then `artifactId`. `rank` is the FTS5 `bm25` score, where lower is more relevant, and `snippet` is an excerpt with each match wrapped in `**`. Search requires `artifacts:read`.

## Apply a batch

`batch --command FILE` applies 1 to 25 create, update, and move operations as one all-or-nothing command. The file holds the complete command with its `requestId`, and the CLI retains it before submission like the other `--command` mutations, so `artifacts retry REQUEST_ID` replays a lost batch.

```json
{
  "requestId": "ingest-2026-11-07",
  "operations": [
    { "op": "create", "project": "mi-wiki", "slug": "concepts/rag", "snapshot": { "metadata": { "title": "RAG", "description": "" }, "content": { "kind": "markdown", "text": "# RAG" }, "files": [] } },
    { "op": "update", "project": "mi-wiki", "slug": "index", "expectedRevisionId": "REV", "snapshot": { "metadata": { "title": "Index", "description": "" }, "content": { "kind": "markdown", "text": "- [RAG](concepts/rag.md)" }, "files": [] } }
  ]
}
```

Each operation is `{ op: 'create', snapshot, project?, slug? }`, `{ op: 'update', snapshot, expectedRevisionId? }` addressed by exactly one of `artifactId` or `slug`, with `project` only alongside `slug`, `{ op: 'edit', edits, metadata?, theme?, expectedRevisionId? }` with the same address and the fields of an edit, or `{ op: 'move', project?, slug? }` addressed by exactly one of `artifactId` or `from: { project?, slug }`. A move takes the `move` fields: it needs `project`, `slug`, or both, an absent field keeps its value, and `null` clears it. A slug may name a page created earlier in the same batch, and later operations address a moved page by its new slug. `expectedRevisionId` must equal the head at that point in the batch, and it may be omitted only for a page that an earlier operation in the batch created or updated, whose revision ID the caller cannot know. An edit applies its replacements on the server to the head at that point in the batch, including a page that an earlier operation created or updated. Operations run in order, and the first failure commits nothing: its error, such as `conflict` with `currentRevisionId`, `edit_mismatch` with `editIndex`, `slug_conflict`, or `not_found`, carries `index`, the 0-based position of the failing operation. Each snapshot, an edited one included, keeps the 1 MiB and 32-file limits, and the snapshots the batch writes have a 4 MiB ceiling of decoded content and metadata. The result is `{ results: [{ index, artifactId, revisionId }] }`, one entry per operation. A move creates no revision, so its `revisionId` is the head it left in place. The batch writes one receipt: the same `requestId` returns it, and a changed batch fails with `request_conflict`. Search reflects the batch when it commits. A batch never publishes. Batch requires `artifacts:write`.

## Share publication access

These commands are available from `0.1.0-beta.6`. Check installed help for support.

```sh
artifacts share ARTIFACT_ID --email ana@example.com --request-id share-ana-001
artifacts shares ARTIFACT_ID
artifacts unshare ARTIFACT_ID SHARE_ID --request-id unshare-ana-001
artifacts retry share-ana-001
```

`share` trims and lowercases the email and prints one share as JSON with `shareId`, `artifactId`, `kind: "email"`, `value`, and `createdAt`. `shares` prints `{ "items": [...] }` with current grants and retains no operation. Take `SHARE_ID` from that output. `unshare` and a successful retry of an unshare exit zero with empty stdout. All three commands require the owner's `artifacts:publish` scope.

A signed-in user whose verified email matches a share can view the published revision and its attachments. History, export, edits, and project moves remain owner-only. Shares created before first publication remain stored, but the URL opens only after publication. Add `--notify` to request one invitation email. Invited people can sign in with an email code when the server enables email.

Share and unshare retain the complete normalized command before submission. Recover an uncertain result with `retry REQUEST_ID`. A replay confirms the original operation, so a historical share replay does not restore a revoked grant. An old unshare replay leaves a deliberate new share intact. Run `shares ARTIFACT_ID` to verify current grants.

Share with `--notify` to request one email attempt. Access succeeds when mail is disabled or the owner has used the daily allowance. The JSON result adds `notification.status` as `requested` or `skipped`, with `disabled` or `rate_limited` as the skip reason. `requested` does not confirm delivery. A crash after commit can lose the message. An exact retry preserves the captured flag and never sends a second email. Use a new deliberate command to request another attempt for existing access. Each share gets at most one invitation every 24 hours; an earlier request is skipped as `rate_limited`.

Owners can reserve 100 invitations per UTC day. Revoke, deletion, and failed delivery do not refund reservations. New access is limited to 100 people per artifact and 1000 grants per owner. Existing access remains listable and revocable.

## Complete commands and edits

`--command FILE` accepts a complete create, update, edit, or publish command. It cannot be combined with other mutation options. For update, edit, and publish, an optional positional artifact ID must equal the command's `artifactId`. Every field, including the omission of `response`, is retained.

A complete update command has this shape.

```json
{
	"requestId": "reviewed-update-001",
	"artifactId": "artifact-id",
	"expectedRevisionId": "reviewed-revision-id",
	"snapshot": {
		"metadata": { "title": "Reviewed title", "description": "Complete replacement" },
		"content": { "kind": "text", "text": "Reviewed text" },
		"files": []
	}
}
```

`edit` is the normal way to revise an artifact. It sends exact replacements, and the server applies them to the head named by `--expected-revision`, so the CLI never sends or rewrites the snapshot, its embedded fonts, or its attachments. Address the artifact by ID, or by `--slug` with an optional `--project`. The `--edits` file holds `edits` and optional `metadata` and `theme`:

```json
{
	"edits": [
		{ "old": "<h1>Draft</h1>", "new": "<h1>Final</h1>" },
		{ "old": "2025", "new": "2026", "all": true }
	],
	"metadata": { "title": "Changed title" }
}
```

Each `old` is nonempty and must appear exactly once in the text at that point, or at least once with `"all": true`, which replaces every occurrence. `new` must differ from `old`. Matching is literal, case-sensitive, and whitespace-sensitive, and the replacements apply in order, each to the result of the ones before it. They see the lean text that a default `read` prints, so `old` and `new` may include its `elided:sha256:<hex>:<bytes>` markers exactly as printed: a kept marker keeps its bytes, and one that matches no `data:` URI in the head fails with `unresolved_elision`, status 422, and writes nothing. The result is lean unless `--response` says otherwise. `metadata` changes `title`, `description`, or `custom` and keeps the fields it leaves out. Optional `theme` `{ name, accent?, shape? }` replaces the look of a page or Markdown, drops any stored direction, and writes a revision with the same text; `html`, `text`, and `design` reject it. Sending `direction` fails with `invalid_input` that asks for `theme`, and writes nothing. Give at least one edit, a metadata change, or a theme. If a replacement fails, nothing is written and the command fails with `edit_mismatch`, status 409, and `details` with `editIndex`, `reason` `not_found` or `ambiguous`, and `count`. A stale `--expected-revision` fails with `conflict` and `currentRevisionId`. Use `update` to change the attachments or the content kind. The CLI retains the edit command, not a prepared snapshot, so `retry` sends the same replacements. Versions `0.1.0-beta.12` and earlier prepared `edit --changes` on the client and do not accept `--edits`.

Publish always selects an immutable revision. `--expected-version 0` expects no existing publication. Later publication commands require the current publication version.

## Recovery

Each invocation resolves one access token for its reads, owner check, and submission. A concurrent login cannot change the command owner between these requests. Every mutation verifies the owner and retains an exclusive private operation file before submission. Missing request IDs default to random UUIDs. The operation stores its exact command, owner, and resource. It contains no credentials. Existing operation files require explicit `retry` and are never replaced by another preparation.

`retry REQUEST_ID` verifies the current resource and owner, then sends the unchanged command once. Retry does not read a new head, change expected versions, add a response projection, or rebase a conflict. Its diagnostic identifies replay of the original operation and warns that replay does not establish current state. A fresh `read` or `shares` returns current state.

If a response is lost after commit, retry recovers the original receipt. If a conflict occurs, the retained operation remains available for inspection. A new read and a deliberate new command with a new request ID are required to incorporate another writer's changes.

Commands exit with code `1` on failure and print a JSON error to stderr. Server errors preserve their HTTP status, code, and conflict details. A 429 `rate_limited` error changed nothing. After `details.retryAfter` seconds, `retry REQUEST_ID` sends the same command. A 413 `storage_quota` error reports the owner's `used`, `requested`, and `limit` bytes of retained revisions. Successful JSON stdout contains no progress messages or credentials.

## License and support

This package is MIT licensed. The client and contracts packages have their own MIT licenses. This does not license the private Artifacts application repository. Contact your Artifacts service administrator with `artifacts --version`, Node and package-manager versions, and a redacted error. Never include credentials or the contents of `credentials.sqlite`.
