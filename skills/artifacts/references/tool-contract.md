# Artifacts MCP contract

The connected tool schemas are authoritative. This reference reflects the current Artifacts snapshot contract.

## Snapshot

Create and update save a complete snapshot. Edit changes part of the head on the server. Publication selects an existing revision. Unknown fields are rejected.

```json
{
  "metadata": {
    "title": "Example artifact",
    "description": "A retained page"
  },
  "content": {
    "kind": "page",
    "text": "<header><h1>Example artifact</h1><p>A retained page.</p></header><stats><stat value=\"3\">Open items</stat></stats><p>The attached notes hold the raw counts.</p>"
  },
  "files": [
    {
      "path": "notes.txt",
      "mediaType": "text/plain",
      "encoding": "utf8",
      "data": "Original attachment bytes."
    }
  ]
}
```

`metadata.title` is required and contains 1 to 256 characters. `metadata.description` is required and accepts up to 8192 characters. `metadata.custom` is optional JSON nested at most 64 levels of arrays and objects. A deeper value fails input validation.

`content.kind` is `html`, `markdown`, `text`, `design`, or `page`. `content.text` is well-formed Unicode. `files` is required and accepts zero to 32 entries.

Every file requires `path`, `mediaType`, `encoding`, and `data`. Paths are unique NFC-normalized relative paths. Empty segments, traversal, backslashes, colons, percent signs, and control characters are rejected. A file path cannot be a parent of another file path. Media types use MIME syntax without parameters. `encoding` is `utf8` or `base64`. Binary data uses canonical padded base64.

The decoded total is at most 1,048,576 bytes. The total includes serialized metadata, UTF-8 content, UTF-8 paths and media types, and decoded attachment data.

For `design`, `content.text` is a JSON canvas index with `v: 1`, `boards`, and `order`. Optional `pages` and `notes` group the boards and annotate the canvas. Each indexed board names a matching `text/html` file with `utf8` encoding. All boards share the same 32-file and 1 MiB revision limits. Read `artifacts-design/references/canvas.md` from the design skill for the complete index shape and authoring rules before creating a design. The tool receives the complete snapshot, not a directory path.

For `page`, `content.text` is an HTML body fragment in the page vocabulary: headings, paragraphs, lists, description lists, blockquotes, figures, sections, `header`, `aside`, links, inline text elements, and `<img src alt>` whose `src` names an image attachment by path, plus the platform's components: `<stats>` of `<stat value>` figures, `<pill tone>`, `<note tone>`, `<panel>`, `<details>`, `<rows>` of expandable `<details>` rows, `<table>`, whose cells that hold a figure stay on one line, `<footer>`, the layouts `<columns>`, `<sidebar>` and `<grid>`, which stack on narrow screens, `<chart type label unit>` with `<data value>` children, which the server draws as a `bar`, `line`, or `donut` SVG chart with its values as text for screen readers, inline `<svg>` diagrams whose `fill` and `stroke` take only a colour token, `currentColor`, or `none`, and code blocks. A `<code>` with `filename`, `lines`, `highlight`, or `diff`, or with a `lang` that names a code language or is not a language tag, is a code block when it holds only text and stands among blocks: outside `<p>` and `<pre>`, with no text or inline element beside it except another such `<code>`. The server highlights a code block in the theme's colors in one of 30 languages, named in any letter case or by an alias such as `typescript`, `bash`, or `py`, with its file name, line numbers, marked lines such as `2,4-6`, and added and removed lines, and shows the code as plain text for a `lang` such as `cobol`. A `lang` that is a language tag such as `en` or `pt-BR` and names no code language keeps a `<code>` without `filename`, `lines`, `highlight`, or `diff` inline as the language of its text; `ts`, `sh`, and the other code names that are also language subtags mean code. Anywhere else a `<code>` is inline code, where `lang` is a language tag and `filename`, `lines`, `highlight`, and `diff` fail. Fenced code in Markdown is highlighted the same way. The structured components are `<card title eyebrow meta status tone href image>`, whose `image` names an attached image, `<steps>` of `<step title tone>`, `<timeline>` of `<event date title tone>`, `<callout tone title>`, whose `tone` is `info`, `ok`, `warn`, `bad`, or `tip` and picks its icon, `<tabs>` of `<tab label>`, which shows as stacked sections titled by their labels, `<meter value max tone size>`, a `<tree>` of indented text lines, `<compare>` of `<side label tone>`, and an empty `<toc></toc>`, which the server fills with links to the page's `<h2>` headings and gives each heading an id. Components share the attributes `tone` (`neutral`, `accent`, `ok`, `warn`, or `bad`, except that a `<note>` takes no `neutral` and a `<callout>` takes its own tones), `variant` (`subtle`, `solid`, or `outline`), `size` (`sm`, `md`, or `lg`), and `span` (`1` to `3` columns inside `<grid>` or `<columns>`). Each takes only the ones `pageComponents` lists for it, and saving rejects any other attribute or value by name. The `title` of a `<card>`, `<step>`, `<event>`, or `<callout>` is its visible heading. `pageComponents` in `@yargote/artifacts-contracts/page` lists each component with its attributes and allowed values. Components run no scripts, so nothing filters or counts live. Every element takes `id`, `title`, and `lang`, plus its own attributes. Saving rejects `<style>`, `<script>`, the `style` attribute, event handlers, `data:` URIs, and any other element or attribute, with an `invalid_input` issue at `content.text` that names each one and its line and column. The platform renders a page with its own CSS, fonts, and attached images and no scripts, so a design change reaches every page without a new revision.

A page or Markdown snapshot takes an optional `content.theme` `{ name, accent?, shape? }` that sets its look. `name` is `catppuccin`, the only theme so far. Its `accent` is `rosewater`, `flamingo`, `pink`, `mauve`, `red`, `maroon`, `peach`, `yellow`, `green`, `teal`, `sky`, `sapphire`, `blue`, or `lavender`, with `blue` by default, and its `shape` is `hairline`, `bordered`, `filled`, `soft`, or `block`, with `bordered` by default. An accent or shape the theme does not take fails with `invalid_input`, and the message lists the valid values. The descriptions of `artifacts_create`, `artifacts_update`, `artifacts_edit`, and `artifacts_batch` list each theme with its accents and shapes. Catppuccin uses Latte in light and Mocha in dark, Inter and JetBrains Mono, and the panel's type scale and radii. The platform derives the colors, fonts, and component shapes from the theme and guarantees WCAG AA in light and dark for every accent: 4.5:1 for text and 3:1 for interface marks. A create that omits the theme, or an update that turns another kind into a page or Markdown without one, stores `{ name: 'catppuccin' }`. Any other write that omits it keeps the head's, and a write with a theme replaces it. A write that sends `content.direction` fails with `invalid_input`, whose message asks for `theme { name, accent?, shape? }`, and writes nothing. `direction` `{ ground, accent, type, shape }` is the legacy read format: a page written before themes may have stored one, reads return it, and it keeps rendering the page's old look until a write sets a theme. A revision with neither renders with Catppuccin. `html`, `text`, and `design` carry their own look and reject a theme or a direction with an `invalid_input` issue.

## Tool inputs and results

The names below omit host-specific prefixes. Mutation `requestId` values contain 8 to 128 characters. A UUID is suitable.

| Tool | Input | Successful result |
| --- | --- | --- |
| `whoami` | `{}` | Verified account, central session, OAuth client, and scopes |
| `artifacts_create` | `requestId`, complete `snapshot`, optional `project`, optional `slug`, optional `response` | Artifact with `artifactId`, `headRevisionId`, `project`, `slug`, `publication`, and lean `revision` |
| `artifacts_read` | Exactly one of `artifactId` or `slug` with optional `project`, optional `revisionId`, optional `response` | Artifact and selected lean revision |
| `artifacts_edit` | `requestId`, exactly one of `artifactId` or `slug` with optional `project`, `expectedRevisionId`, `edits` of `{ old, new, all? }`, optional `metadata`, optional `theme`, optional `response` | Artifact and new lean revision |
| `artifacts_update` | `requestId`, `artifactId`, `expectedRevisionId`, complete or lean `snapshot`, optional `response` | Artifact and new lean revision |
| `artifacts_publish` | `requestId`, `artifactId`, `revisionId`, `expectedPublicationVersion` | `artifactId`, `revisionId`, `version`, and `url` |
| `artifacts_list` | Optional `limit`, optional `cursor`, optional `project` | `items` and `nextCursor` |
| `artifacts_move` | `requestId`, `artifactId`, and at least one of `project` (name or null) and `slug` (slug or null) | `artifactId` and stored `project` |
| `artifacts_search` | `query`, optional `project`, optional `limit`, optional `cursor` | `items` with `artifactId`, `project`, `slug`, `title`, `snippet`, and `rank`, and `nextCursor` |
| `artifacts_batch` | `requestId`, 1 to 25 `operations` of `create`, `update`, `edit`, or `move` | `results` with `index`, `artifactId`, and `revisionId` per operation |
| `projects_list` | `{}` | `items` with `name` and `artifactCount` |
| `artifacts_history` | `artifactId`, optional `limit`, optional `beforeSequence`, optional `response` | Lean `items` and `nextBeforeSequence` |
| `artifacts_export` | `artifactId`, `revisionId` | `filename`, `mediaType`, `base64`, and `sha256` |
| `artifacts_share` | `requestId`, `artifactId`, `email` | Share with `shareId`, `artifactId`, `kind`, `value`, and `createdAt` |
| `artifacts_unshare` | `requestId`, `artifactId`, `shareId` | `artifactId` and `shareId` |
| `artifacts_shares_list` | `artifactId` | `items` with every share of the artifact |

`project` is the artifact's project name or null. Every list item also includes it. A project name contains 1 to 80 characters after trimming and NFC normalization, without control characters. Create and move reuse an existing project whose name matches regardless of letter case and return its stored spelling. Otherwise they create the project. The `artifacts_list` filter matches the same way. A move with `project: null` removes the artifact from its project. A move never creates a revision or changes the publication, and moving to the current project succeeds without change. `projects_list` returns only projects that contain artifacts, ordered by name without regard to letter case, without pagination.

`slug` is the artifact's page name within its project, or null. Every list item also includes it. A slug contains 1 to 160 characters of lowercase ASCII kebab-case segments separated by `/`, such as `concepts/rag` or `index`. It is never normalized, and a trailing `.md` is rejected with a hint to remove it. A slug is unique within the owner's project, matched by the project's stored spelling, and artifacts without a project share one unfiled namespace. Creating a used slug fails with `slug_conflict` and the `artifactId` that holds it. A move keeps the slug and fails with `slug_conflict` when the destination project already uses it. `artifacts_read` with `{ project, slug }` resolves only among the caller's owned artifacts; an omitted `project` reads the unfiled namespace, and a locator with no artifact fails with `not_found`. The slug lives outside the snapshot, so it never changes a digest, export, or publication, and viewers of a shared publication never see it.

`artifacts_search` searches the caller's owned artifacts at their head revision. Markdown and text match by title, description, and content. HTML and pages match by title, description, and visible text, without tags, attributes, scripts, or styles. A design matches by title and description only. The `query` is plain text of 1 to 256 characters. Every whitespace-separated term must match, letter case and accents are ignored, and operators or punctuation in the query are treated as text, so input such as `"foo" OR NEAR(` never fails with a syntax error. Attachments, older revisions, and artifacts shared with the caller are not searched. Optional `project` matches regardless of letter case. `limit` is 1 to 25 and defaults to 10. Items are `{ artifactId, project, slug, title, snippet, rank }`, ordered by `rank` and then `artifactId`. `rank` is the FTS5 `bm25` score, where lower is more relevant, and `snippet` is an excerpt with each match wrapped in `**`. Pass `nextCursor` as `cursor` for the next page; `null` means there are no more results. It requires `artifacts:read`.

`artifacts_edit` is the normal way to revise an artifact. It changes part of the head on the server, so the caller never sends the snapshot and never resends embedded fonts or attachments. Address the artifact by exactly one of `artifactId` or `slug`, with `project` only alongside `slug`, and pass the observed head as `expectedRevisionId`. `edits` is an ordered list of up to 100 exact replacements `{ old, new, all? }` on `content.text`, with the semantics of Claude Code's Edit tool. `old` is nonempty and must appear exactly once in the text at that point, or at least once when `all` is `true`, which replaces every occurrence. `new` must differ from `old` and is inserted literally. Matching is case-sensitive and whitespace-sensitive, and each replacement sees the result of the ones before it. Optional `metadata` changes `title`, `description`, or `custom`, and a field left out keeps its value. Optional `theme` `{ name, accent?, shape? }` replaces the look of a page or Markdown, drops any stored direction, and writes a revision with the same text; `html`, `text`, and `design` reject it. Sending `direction` fails with `invalid_input` that asks for `theme`, and writes nothing. Give at least one edit, a metadata change, or a theme. An edit never changes `files` or `content.kind`; use `artifacts_update` for those. If any replacement fails, nothing is written and the error is `edit_mismatch` with `editIndex`, the 0-based position of the failing replacement, `reason` `not_found` or `ambiguous`, and `count`, the number of matches. A head other than `expectedRevisionId` fails with `conflict` and `currentRevisionId` before any replacement runs. The edited snapshot keeps the 1 MiB limit, and a result past it fails with `invalid_input`. The new revision has the same receipt, history, and search indexing as an update. Optional `response: "compact"` omits content, custom metadata, and file data from the result.

`artifacts_batch` applies its operations as one all-or-nothing command. Each operation is `{ op: 'create', snapshot, project?, slug? }`, `{ op: 'update', snapshot, expectedRevisionId? }` addressed by exactly one of `artifactId` or `slug`, with `project` only alongside `slug`, `{ op: 'edit', edits, metadata?, theme?, expectedRevisionId? }` with the same address and the `artifacts_edit` fields, or `{ op: 'move', project?, slug? }` addressed by exactly one of `artifactId` or `from: { project?, slug }`. A move takes the `move` fields: it needs `project`, `slug`, or both, an absent field keeps its value, and `null` clears it. A slug may name a page created earlier in the same batch, and later operations address a moved page by its new slug. `expectedRevisionId` must equal the head at that point in the batch, and it may be omitted only for a page that an earlier operation in the batch created or updated, whose revision ID the caller cannot know. An edit applies to the head at that point in the batch, including a page that an earlier operation created or updated. Operations run in order, and the first failure commits nothing: its error, such as `conflict` with `currentRevisionId`, `edit_mismatch` with `editIndex`, `slug_conflict`, or `not_found`, carries `index`, the 0-based position of the failing operation. Each snapshot, an edited one included, keeps the 1 MiB and 32-file limits, and the snapshots the batch writes have a 4 MiB ceiling of decoded content and metadata. The result is `{ results: [{ index, artifactId, revisionId }] }`, one entry per operation. A move creates no revision, so its `revisionId` is the head it left in place. The batch writes one receipt: the same `requestId` returns it, and a changed batch fails with `request_conflict`. Search reflects the batch when it commits. A batch never publishes.

`revision.id` identifies the saved revision. Other revision fields include `parentRevisionId`, `sequence`, `sha256`, and `snapshot`. `headRevisionId` identifies the draft head. `publication` is null or contains `revisionId`, `version`, and `url`.

Lists default to 25 items and allow at most 100 per page. History defaults to 5 revisions and allows at most 10 per page.

Create, update, edit, move, and batch require `artifacts:write`. Publication, share, unshare, and the share list require `artifacts:publish`. Reads, lists, projects, history, and export require `artifacts:read`. Ownership and live session checks apply to every operation.

Mutations return their original result for a retry with the same owner-scoped `requestId` and exact arguments. Reuse with different arguments fails. Stale expected revision or publication versions fail with `conflict`, and an edit whose replacement does not match fails with `edit_mismatch`.

A create, update, edit, or batch that would take the owner's revisions past 256 MiB fails with `storage_quota`, `used`, `requested`, and `limit`, and commits nothing. Each user has 120 artifact tool calls a minute across MCP and REST, at most 30 of them writes. A call past either limit fails with `rate_limited`, `kind`, `limit`, `windowSeconds`, and `retryAfter` in seconds, and changes nothing.

Export returns a ZIP, not a download URL. It contains `artifact.json`, a content document (`content.json` for `design`, `content.page.html` for `page`), and sorted `files/<path>` entries. A page also has `index.html`, the page rendered as the publication serves it, and `artifact.json` names its `rendered.designVersion`. Its SHA-256 covers the decoded archive bytes.

## Lean responses

`response` on create, read, update, and edit is `lean`, `full`, or `compact`, and on history `lean`, `full`, or `summary`. Omitted means `lean`. A lean revision is the snapshot with two replacements:

- Each `data:` URI longer than 1024 bytes in `content.text`, or in the HTML of a design board, becomes `elided:sha256:<hex>:<bytes>`. `<hex>` is the lowercase SHA-256 of the exact URI text and `<bytes>` is its UTF-8 length.
- Each file that is not a design board becomes `{ "path", "mediaType", "encoding", "sha256", "size" }` without `data`. `sha256` and `size` describe the decoded bytes.

Send a lean snapshot back to `artifacts_update` or a batch `update` unchanged except for what the user asked to change. The server takes each marker's URI and each elided file's bytes from the previous revision before it saves, so the new revision keeps them byte for byte. Keep each marker whole: a marker or file that matches nothing in the previous revision fails with `unresolved_elision`, names the `path` and the `marker` or `sha256`, and saves nothing. To add or replace an image or a file, send its complete `data:` URI or file `data`. `artifacts_create` has no previous revision and needs a complete snapshot. `response: "full"` returns the stored bytes. `compact` and `summary` return sizes and digests without content.

## Shares

A share lets one person view the published revision and its attachments. The person signs in with an account whose email is verified and equals the share `value`. `kind` is always `email`. `artifacts_share` trims `email` and stores it in lowercase as `value`. An invalid address, or one longer than 254 characters after trimming, fails input validation and writes nothing. Sharing an address that already has a share returns the existing share with its original `shareId` and `createdAt`. `createdAt` is an ISO 8601 timestamp.

`artifacts_unshare` removes the share with that `shareId` from that artifact. A new `requestId` for a share that is already removed fails with `not_found`. `artifacts_shares_list` returns `{ "items": [...] }` ordered by `value`, without pagination.

A non-owner gets `not_found` from all three tools, including a person the artifact is shared with. A token without `artifacts:publish` gets `forbidden` with `requiredScope: "artifacts:publish"`.
