# Artifacts

Create an artifact from Claude Code, Codex, the standalone CLI, or direct HTTP, retain every revision in Turso, and open its published revision at a stable authenticated URL. The Astro panel lists artifacts, displays revision history, previews selected revisions, and exports their original bytes.

`main` is the canonical branch and GitHub default. It contains the application implementation. Create short-lived feature branches from `main`, integrate completed work there, and remove those branches after integration. Worker deployments use the explicit commands in [deployment instructions](docs/deployment.md).

## Configured service addresses

| Service | URL |
| --- | --- |
| Panel | https://artifacts.sparkydevs.com |
| REST | https://artifacts-api.sparkydevs.com/v1 |
| MCP | https://artifacts-api.sparkydevs.com/mcp |
| Authorization | https://artifacts-auth.sparkydevs.com |
| Publication | https://artifacts-view.yersonargotev.workers.dev |

These are the checked-in deployment targets. When upgrading a previous deployment, complete the [migration procedure](docs/deployment.md#migrate-to-sparkydevscom-hostnames) before changing existing connections.

The publication Worker is separate from the panel. It receives no database or authoring credentials. For every document and attachment request, the authenticated internal service checks the live central session and authorizes the owner or a viewer whose verified email matches a current share. Anonymous document requests redirect to login; anonymous attachments return 401. Revoked access returns 403. Backend failures return 503 without content. The mobile app opens a revision in its WebView through a single-use preview grant from REST, which the publication Worker redeems for a preview cookie; the framed content keeps the publication's sandbox, policy, and connection allowlist.

## Connect a client

After the hostname migration, register the HTTP MCP endpoint and complete its OAuth browser login. Existing local registrations can remain under another name.

```sh
codex mcp add artifacts-cloud --url https://artifacts-api.sparkydevs.com/mcp
codex mcp login artifacts-cloud --scopes openid,profile,offline_access,artifacts:read,artifacts:write,artifacts:publish

claude mcp add --scope user --transport http artifacts-cloud https://artifacts-api.sparkydevs.com/mcp
claude mcp login artifacts-cloud
```

The Artifacts account authenticates the MCP connection. Each CLI also needs its own working model-provider login.

## Use the standalone CLI or REST client

The CLI uses the API origin as its OAuth resource and calls REST under `${API_URL}/v1`. MCP uses `${API_URL}/mcp` as its separate OAuth resource. Both adapters share the artifact store and bearer verification, but their access tokens have distinct audiences.
For login, you can also pass the MCP URL with `artifacts login --server "$MCP_URL"`. When the MCP server advertises its REST resource, login prints that REST URL. Current source saves the verified REST connection for later processes. `--server` and `ARTIFACTS_SERVER` override the saved connection.

Use Node 24 or later. The public beta uses three MIT packages under `@yargote`; the application repository remains private. Install the CLI and its dependencies from npm:

```sh
npm install --global @yargote/artifacts-cli@0.1.0-beta.13
artifacts --version
export ARTIFACTS_SERVER='https://artifacts-api.sparkydevs.com'
artifacts login
artifacts whoami
```

The three packages share version `0.1.0-beta.13`. The [CLI installation and first-use guide](apps/cli/README.md) includes pnpm global, pinned `npx`, pinned `pnpm dlx`, artifact creation, and recovery. `@beta` follows prereleases. `latest` points to npm's empty `0.0.0-stage` reservation. Use an exact version or `@beta`.

The CLI has no implicit hosted default. Select the exact resource for your deployment. Local services also include REST. `pnpm dev:rest` is a REST-only listener and does not start MCP. It reads explicit environment variables. REST also serves the panel's reading list, with the page, status counts, and project tallies that Modo lectura shows, at `GET /v1/library`, and the typed client exposes it as `library()`. The [REST reference](packages/rest/README.md) lists configuration, direct HTTP examples, and errors.

The [CLI reference](apps/cli/README.md) documents every command, private credentials, exact retries, and export. Packages built from the current source include the complete [artifacts-cli skill](skills/artifacts-cli/SKILL.md). `artifacts skills` lists bundled skills. `artifacts skills get artifacts-cli --full` prints its instructions and references offline. The CLI also bundles `artifacts-design`; full output lists its font files by size instead of printing their bytes. `artifacts skills install --global` installs a discovery skill under `~/.agents/skills` that loads those instructions through the installed CLI. Add `--agent claude` to use `~/.claude/skills`. The published `0.1.0-beta.1` package predates these commands. Check installed help before using them. The skill has no hosted default and does not require an MCP connection.

Publication sharing is available from `0.1.0-beta.6`. Check installed help before use.

```sh
artifacts share ARTIFACT_ID --email ana@example.com
artifacts shares ARTIFACT_ID
artifacts unshare ARTIFACT_ID SHARE_ID
artifacts retry REQUEST_ID
```

Share prints the grant as JSON. Shares lists current grants. Unshare and its successful retry exit zero with empty stdout. A user with a matching verified email can view the published revision and attachments. Shares created before first publication wait for publication. Invited people can sign in with an email code when the server enables email. Retry confirms the original operation. Use `shares` to verify current access.

Share with `--notify` to request one email attempt. Access succeeds when mail is disabled or the owner has used the daily allowance. The JSON result adds `notification.status` as `requested` or `skipped`, with `disabled` or `rate_limited` as the skip reason. `requested` does not confirm delivery. A crash after commit can lose the message. An exact retry preserves the captured flag and never sends a second email. Use a new deliberate command to request another attempt for existing access. Each share gets at most one invitation every 24 hours; an earlier request is skipped as `rate_limited`.

Owners can reserve 100 invitations per UTC day. Revoke, deletion, and failed delivery do not refund reservations. New access is limited to 100 people per artifact and 1000 grants per owner. Existing access remains listable and revocable.

Library consumers install `@yargote/artifacts-client@0.1.0-beta.13` and, when needed directly, `@yargote/artifacts-contracts@0.1.0-beta.13`. The [client reference](packages/client/README.md) shows typed Fetch calls. Client-only installation has no database dependency. `pnpm build:packages` still produces the seven-package local distribution for workspace and server consumers. Its generated `dist/packages/manifest.json` identifies exact tarballs. The default portable graph retains its known native statement-retention defect. `pnpm build:packages:native` adds a target-qualified private server distribution in `dist/packages-native-fixed`; its DB tarball bundles the corrected native graph for ordinary `npm install --ignore-scripts`. See the [native guide](native/libsql/README.md) for build requirements and unverified targets. Only CLI, client, and contracts are public. The [contracts reference](packages/contracts/README.md) describes the preserved exports. The [npm release guide](docs/npm-release.md) describes inspection, publication, and registry verification.

## Install the Artifacts skill

The canonical skill is [skills/artifacts](skills/artifacts/SKILL.md). It includes
the MCP contract and Codex connection metadata. Design lives in
[skills/artifacts-design](skills/artifacts-design/SKILL.md), which both the MCP
and CLI skills load. It teaches pages, the default kind, with their components
and themes. For HTML Documents it bundles OFL fonts and a script that embeds
them, because the artifact sandbox accepts only `data:` fonts. Update these files with the
service contract. The skills under `.agents/skills` support
development of this repository.

Review any existing local edits before replacing an installed copy. For a
personal Codex installation, copy the complete directory from this checkout:

```sh
mkdir -p ~/.agents/skills
cp -R skills/artifacts skills/artifacts-design ~/.agents/skills/
```

Installed copies are not the source for future changes.

The skill defaults to the hosted `artifacts-cloud` connection listed above.
Installing the skill does not register the MCP server or complete OAuth login.
Complete [Connect a client](#connect-a-client) before using it. To use another
deployment, register its MCP endpoint under a distinct connection name and name
that connection in your request. The bundled Codex dependency metadata describes
the default hosted connection.

Distribution through
[packy-catalog](https://github.com/yersonargotev/packy-catalog) is pending. Packy
requires a publicly accessible upstream commit, and this application repository
is private. Keep the canonical source here and use the personal installation
above until a verifiable distribution source is available.

## Call the MCP tools

Ask a client to call `artifacts_create` with a complete snapshot and a unique `requestId`. The snapshot contains:

```json
{
  "metadata": { "title": "Example", "description": "My first artifact" },
  "content": { "kind": "html", "text": "<h1>Hello</h1>" },
  "files": []
}
```

Use `artifacts_read`, `artifacts_list`, and `artifacts_history` to retrieve artifacts. `artifacts_edit` is the normal way to revise one: it applies exact replacements `{ old, new, all? }`, optional metadata changes and an optional theme to the head on the server, with `expectedRevisionId`, so a client never resends embedded fonts or attachments. Each `old` must match exactly once unless `all` is set, and one failed replacement writes nothing and fails with `edit_mismatch`, its `editIndex`, and whether it matched nothing or several times. The CLI uses `edit ID --edits FILE --expected-revision REV`, and REST uses `POST /v1/edit`. Replacements see the text that a lean read shows, so they can carry its markers. `artifacts_update` saves a complete snapshot with `expectedRevisionId`, for changes to attachments or the content kind; it can be the lean snapshot that `artifacts_read` returns by default, described in [Review and publish a saved revision](#review-and-publish-a-saved-revision). `artifacts_publish` selects a retained `revisionId` with `expectedPublicationVersion`, using zero for the first publication. Its returned URL stays unchanged when you publish another revision. `artifacts_export` returns a deterministic ZIP for an explicit retained revision. `whoami` still returns the canonical account and session.

`artifacts_share` grants publication access to an exact email, `artifacts_shares_list` lists current grants, and `artifacts_unshare` revokes an observed share. Only the owner manages shares under `artifacts:publish`. Email values are trimmed and lowercased. Guests need a matching verified email and receive only the published revision and attachments. A guest gets only the read scopes, so only the owner creates, edits, publishes, and shares.

Pass an optional `project` name to `artifacts_create` to group artifacts. A name that matches an existing project regardless of letter case joins it. `artifacts_list` accepts the same `project` filter, `projects_list` returns each project with its artifact count, and `artifacts_move` changes or clears the project without creating a revision. Read mode's project picker lists the projects, and `Mover a proyecto` in an artifact's menu moves it to a project or removes it from one.
Pass an optional `slug` such as `concepts/rag` to `artifacts_create` to name a page within its project, then read it with `artifacts_read` and `{ project, slug }` instead of its ID. The CLI uses `create --slug SLUG` and `read --project NAME --slug SLUG`, and REST uses `GET /v1/lookup`. The panel shows the slug in read mode and under Información.
Use `artifacts_search` with a plain-text `query` to find owned pages at their head revision without listing and reading each one. Markdown and text match by title, description, and content. HTML and pages match by title, description, and visible text, without tags, attributes, scripts, or styles. A design matches by title and description only. Every term must match, and letter case and accents are ignored, so `busqueda` finds `Búsqueda`. Each result carries the page's `project`, `slug`, a highlighted `snippet`, and a `rank`. The CLI uses `search QUERY [--project NAME]`, and REST uses `GET /v1/search`. Attachments, older revisions, and shared artifacts are not searched.

Use `artifacts_batch` to apply an ingest, such as several new pages plus the index and log updates, as one all-or-nothing command with one receipt. It takes a `requestId` and 1 to 25 `create`, `update`, `edit`, and `move` operations. An update or an edit addresses its page by `artifactId` or by `{ project, slug }`, including a slug created earlier in the batch, and an edit applies its replacements to the head at that point in the batch. A move renames or relocates a page like `artifacts_move`, and later operations address it by its new slug. A failure commits nothing and names the 0-based `index` of the failing operation. The batch never publishes. The CLI uses `batch --command FILE`, and REST uses `POST /v1/batch`.

Matching mutation retries use the same `requestId` and arguments. Changed arguments under that ID fail. Concurrent updates and publication changes reject stale expected versions. [The store contract](packages/artifacts/README.md) describes the schemas, limits, pagination, permissions, and archive format.

Snapshots support self-contained HTML, Markdown, text, design canvases, and pages, plus downloadable attachments. The initial limit is 1 MiB decoded total and 32 files per revision. Custom metadata nests at most 64 levels of arrays and objects. Each owner can retain 256 MiB across all revisions. Each user can make 120 REST and MCP requests a minute, at most 30 of them writes. Relative executable assets and multi-file websites are outside this increment. A published Markdown page opens rendered and offers a `Código` view of its source. Text displays as inert text. A page's `content.text` is an HTML body fragment in the page vocabulary: headings, paragraphs, lists, description lists, blockquotes, figures, sections, `header`, `aside`, links, inline text elements, and `<img src alt>` whose `src` names an image attachment by path, plus the platform's components: `<stats>` of `<stat value>` figures, `<pill tone>`, `<note tone>`, `<panel>`, `<details>`, `<rows>` of expandable `<details>` rows, `<table>`, whose cells that hold a figure stay on one line, `<footer>`, the layouts `<columns>`, `<sidebar>` and `<grid>`, which stack on narrow screens, `<chart type label unit>` with `<data value>` children for one series, or `<series name>` children that each hold `<data>` for two to six series, where a lone `<series>` fails since one series is written as `<data>`, which the server draws as a `bar`, `line`, `donut`, `area` (stacked from zero), `stacked` (stacked horizontal bars), or `scatter` SVG chart in the theme's series colors, with a legend for several series and every value as text for screen readers; `bar` and `donut` draw one series, and a `scatter` point is `<data x value>`, inline `<svg>` diagrams whose `fill` and `stroke` take only a colour token, `currentColor`, or `none`, and code blocks. A `<code>` with `filename`, `lines`, `highlight`, or `diff`, or with a `lang` that names a code language or is not a language tag, is a code block when it holds only text and stands among blocks: outside `<p>` and `<pre>`, with no text or inline element beside it except another such `<code>`. The server highlights a code block in the theme's colors in one of 30 languages, named in any letter case or by an alias such as `typescript`, `bash`, or `py`, with its file name, line numbers, marked lines such as `2,4-6`, and added and removed lines, and shows the code as plain text for a `lang` such as `cobol`. A `lang` that is a language tag such as `en` or `pt-BR` and names no code language keeps a `<code>` without `filename`, `lines`, `highlight`, or `diff` inline as the language of its text; `ts`, `sh`, and the other code names that are also language subtags mean code. Anywhere else a `<code>` is inline code, where `lang` is a language tag and `filename`, `lines`, `highlight`, and `diff` fail. Fenced code in Markdown is highlighted the same way. The structured components are `<card title eyebrow meta status tone href image>`, whose `image` names an attached image, `<steps>` of `<step title tone>`, `<timeline>` of `<event date title tone>`, `<callout tone title>`, whose `tone` is `info`, `ok`, `warn`, `bad`, or `tip` and picks its icon, `<tabs>` of `<tab label>`, which shows as stacked sections titled by their labels, `<meter value max tone size>`, a `<tree>` of indented text lines, `<compare>` of `<side label tone>`, and an empty `<toc></toc>`, which the server fills with links to the page's `<h2>` headings and gives each heading an id. Components share the attributes `tone` (`neutral`, `accent`, `ok`, `warn`, or `bad`, except that a `<note>` takes no `neutral` and a `<callout>` takes its own tones), `variant` (`subtle`, `solid`, or `outline`), `size` (`sm`, `md`, or `lg`), and `span` (`1` to `3` columns inside `<grid>` or `<columns>`). Each takes only the ones `pageComponents` lists for it, and saving rejects any other attribute or value by name. The `title` of a `<card>`, `<step>`, `<event>`, or `<callout>` is its visible heading. `pageComponents` in `@yargote/artifacts-contracts/page` lists each component with its attributes and allowed values. Components carry no author scripts. In Chrome 152 and newer the platform adds its own enhancement script: a reader can sort a table that has a `<thead>` row, filter one with six or more body rows, copy a code block, read a chart's value on hover or keyboard focus, switch `<tabs>` as tabs, and see the current section marked in the `<toc>`. Other browsers, the app and an export opened without scripts show the complete static page, with tabs as stacked sections. Every element takes `id`, `title`, and `lang`, plus its own attributes. Saving rejects `<style>`, `<script>`, the `style` attribute, event handlers, `data:` URIs, and any other element or attribute, with an `invalid_input` issue at `content.text` that names each one and its line and column. The platform renders a page with its own CSS, fonts, and attached images, so a design change reaches every page without a new revision. A page or Markdown snapshot takes an optional `content.theme` `{ name, accent?, shape? }` that sets its look. `name` is `catppuccin`, the default, or one of the alternative themes `editorial`, `technical`, `modern`, `bold`, and `elegant`, which an agent sets only when the user asks for one. Catppuccin's `accent` is `rosewater`, `flamingo`, `pink`, `mauve`, `red`, `maroon`, `peach`, `yellow`, `green`, `teal`, `sky`, `sapphire`, `blue`, or `lavender`, with `blue` by default. An alternative theme's `accent` is `blue`, `indigo`, `violet`, `magenta`, `copper`, `olive`, `teal`, `cyan`, or `ink`, by default `copper` for editorial, `ink` for technical, `teal` for modern, `indigo` for bold, and `magenta` for elegant. Every theme's `shape` is `hairline`, `bordered`, `filled`, `soft`, or `block`, by default `bordered` for catppuccin and bold, `soft` for editorial and elegant, `hairline` for technical, and `filled` for modern. An accent or shape the theme does not take fails with `invalid_input`, and the message lists only the values of the theme it names. `pageThemes` in `@yargote/artifacts-contracts` lists each theme with its accents, shapes, and defaults, the MCP tool descriptions list the same, and `artifacts themes` prints it. Catppuccin uses Latte in light and Mocha in dark, Inter and JetBrains Mono, and the panel's type scale and radii. Each alternative theme starts from a ground, a type pairing, and a shape of the legacy directions and sets its faces on the panel's type scale: editorial is warm with Fraunces and Literata, technical white with Geist Mono and Geist, modern tinted with Space Grotesk and Inter, bold opens on a deep band of its accent with Newsreader and Public Sans, and elegant is white with Instrument Serif and Inter. The platform derives the colors, fonts, and component shapes from the theme and guarantees WCAG AA in light and dark for every accent: 4.5:1 for text and 3:1 for interface marks. A create that omits the theme, or an update that turns another kind into a page or Markdown without one, stores `{ name: 'catppuccin' }`. Any other write that omits it keeps the head's, and a write with a theme replaces it. A write that sends `content.direction` fails with `invalid_input`, whose message asks for `theme { name, accent?, shape? }`, and writes nothing. `direction` `{ ground, accent, type, shape }` is the legacy read format: a page written before themes may have stored one, reads return it, and it keeps rendering the page's old look until a write sets a theme. A revision with neither renders with Catppuccin. `html`, `text`, and `design` carry their own look and reject a theme or a direction with an `invalid_input` issue. The panel and the publication frame it like rendered Markdown, and its export adds `index.html`, the page as the publication serves it to Chrome, enhancement script included, with the `designVersion` that rendered it.

Interactive HTML runs in an opaque sandbox with no parent access, cookies, storage, forms, popups, or top navigation. Chrome 152 and newer receives the enforced connection allowlist; current acceptance uses Chrome 154. Other browsers render the HTML without scripts and say so outside the frame. This compatibility fallback preserves authentication, downloads, and export. [Chrome's documentation](https://developer.chrome.com/blog/connection-allowlist-announcement) explains why CSP alone does not cover WebRTC and all navigation channels.

## Run locally

Use Node 24 or newer and pnpm 12.8.1. The [native preparation guide](native/libsql/README.md) lists the required Rust, clang, and Python tools for macOS arm64 and Linux x64 with glibc.

```sh
node scripts/prepare-native.mjs
pnpm install --frozen-lockfile
pnpm configure
pnpm db:migrate
pnpm identity:bootstrap
pnpm dev
```

`configure` creates an ignored mode-0600 `.env` and preserves an existing file. Read the owner credentials in your editor. Bootstrap preserves existing identities and configured client secrets, and moves an existing panel client's redirect URI to `DASHBOARD_URL`. For an existing `.env`, add `API_URL=http://127.0.0.1:4101` and rerun `pnpm identity:bootstrap` before restarting the services. Set local `ARTIFACTS_SERVER` to that API origin and sign in again. Without `API_URL`, the previous REST routes under `/mcp/v1` remain in use.

Local hosts are authorization `http://localhost:4100`, API `http://127.0.0.1:4101` with REST at `/v1` and MCP at `/mcp`, panel `http://127.0.0.1:4321`, and publication `http://[::1]:4102`. Keep these distinct cookie hosts. `pnpm dev` supervises all four services. Each also has a `dev:<service>` command; use `dev:dashboard` for the panel.

This workspace's existing account has been migrated to Turso. A fresh clone configured with `pnpm configure` starts with a local database. For a remote database, set `DATABASE_URL` and `DATABASE_AUTH_TOKEN` in the private environment file.

Panel logout closes only the panel session. **Cerrar todas las sesiones** opens the authorization app's confirmation form and revokes browser and CLI access together.

## Migrate an existing identity

Stop source writers and back up the source database and environment file. Apply the same committed schema to source and target, then run:

```sh
pnpm identity:migrate --source-env .env --target-env .env.turso
```

The migration uses a consistent source snapshot and one destination transaction. It preserves all application tables and typed values, checks exact rows and foreign keys, rejects incompatible or conflicting target state, and can replay before destination writers start. It does not change either environment file. Change the database configuration only after verification.

Preserve `BETTER_AUTH_SECRET` with the copied signing keys. A public issuer change requires fresh CLI and MCP OAuth with the same canonical owner. A callback change needs only a bootstrap rerun, which moves the existing panel client to the new `DASHBOARD_URL` callback and keeps its ID and secret. The bootstrap supports an explicitly selected private file:

```sh
ARTIFACTS_ENV_FILE=.env.deploy pnpm identity:bootstrap
```

## Verify

```sh
pnpm check
pnpm lint
pnpm test
pnpm test:browser
pnpm test:rest-cli:browser
pnpm test:packages
pnpm test:cli-skills
pnpm build:workers
```

The tests use disposable identities and databases. `test:rest-cli` exercises real REST and CLI subprocesses. `test:rest-cli:browser` proves native login, retained revisions, panel publication conflicts, historical ZIP equality, and revocation in Chrome. `test:packages` compiles and installs tarballs into temporary external consumers. Run Node panel and Worker builds sequentially. `dev:rest-cli:fixture` starts a disposable combined service, authorization server, publication viewer, and a copy of the built Node panel. It prints the path to a private connection manifest for independent CLI checks and removes that temporary state on shutdown. Run `pnpm build` before starting the fixture. `test:browser` builds the Node panel and runs actual Chrome proofs for identity, artifact publication, revision history, historical ZIP bytes, anonymous and revoked access, native forms, sandbox isolation, HTTP and UDP containment, and mobile layout. It never revokes the normal account.

The live acceptance runners retain private ignored evidence and require authenticated CLI registrations. The browser runner also requires the selected deployment origins and owner credentials. They create a real artifact and retain its revisions.

```sh
node --env-file=.env.deploy --import tsx scripts/verify-artifact-clients.ts create
node --env-file=.env.deploy --import tsx scripts/verify-deployed-artifact.ts first
node --env-file=.env.deploy --import tsx scripts/verify-artifact-clients.ts modify
node --env-file=.env.deploy --import tsx scripts/verify-deployed-artifact.ts final
```

Use a fresh `ARTIFACTS_PROOF_RUN` and `ARTIFACTS_PROOF_DIR` for another end-to-end acceptance run. The final browser proof checks the stable URL, both revisions, exact panel/CLI archive equality, anonymous denial, and revocation of a separate test browser session while preserving the original client session.

See [deployment instructions](docs/deployment.md).

## Review and publish a saved revision

**Modo lectura** is the panel's home page at `/`. It shows the reading list beside the selected artifact's preview, so you can move between artifacts without leaving the page. The status tabs with their counts and the project picker in the top bar narrow the list, the search in the top bar searches it, and in Todos los proyectos the rows group by project. The URL keeps the project, status filter, search, and sort, and names the selected artifact as `?artifact=<id>` so the link can be shared. A bookmark or an artifact link to `/read` answers 301 to `/` with the same query. Without a session, `/` shows the welcome page, and signing in returns you to the URL you asked for.

Click a row, use Anterior and Siguiente, or press `j` and `k` to change the preview. At the edge of a page they continue on the next or previous page. With JavaScript, `g` opens the project picker, `f` opens the preview in fullscreen, `p` asks to publish a pending selection, and `t` switches the appearance between light and dark. The top bar shows the artifact's position in the list, Detalle and Pantalla completa, Compartir, and Publicar rev. N when it has pending changes; the artifact's title opens its menu with every action. ⌘K (Ctrl K off macOS), or Buscar artefactos at the top of the list, opens a command palette that filters the page's artifacts, your projects, and panel actions, and always offers a search of all your artifacts. An artifact's title menu on its detail page opens it in Modo lectura.

Open an artifact in the panel to see the selected, latest, and published revisions. The list identifies unpublished changes. Each selected revision has an attachment inventory and an escaped comparison of content, metadata, and changed files. History navigation keeps the selected revision and comparison.

Choose **Publicar revisión** to publish the revision you reviewed. The form pins its revision, observed publication version, and request ID. A conflict requires another deliberate review. An uncertain result offers the same command for retry. The resulting page independently reads the publication and reports a concurrent replacement. Publishing a revision requires the owner's Artifacts login, and viewers can access the published revision when their verified email matches a current share.

For client edits, use `artifacts_edit`, which preserves every field and attachment byte you do not replace. Reads, history, and create, update, and edit receipts are lean by default in MCP, REST, and the CLI: each `data:` URI longer than 1024 bytes becomes `elided:sha256:<hex>:<bytes>`, and each attachment outside the design boards becomes its path, media type, encoding, SHA-256, and size. An update can send that lean snapshot back, and the server restores the elided bytes from the previous revision, so a text edit keeps every image and attachment. A marker or file that matches nothing fails with `unresolved_elision` and saves nothing. `response: "full"` returns the stored bytes. Compact responses and summarized history omit content and attachment payloads. A full read or export verifies the retained bytes. The [store README](packages/artifacts/README.md#response-modes) defines the rules.

To verify an existing saved revision in its actual panel and optional protected publication, use an independently fetched `artifacts_read` with `response: "full"`, a preauthenticated private browser state, and declarative content expectations:

```sh
pnpm verify:retained-artifact --config /absolute/private/verification.json --storage-state /absolute/private/browser-state.json
```

The [retained verification recipe](.agents/skills/verify-artifacts/features/retained.md) defines the config and evidence. The verifier checks the actual sandbox, exact preview response and ZIP, publication identity, attachment bytes, interactions, console errors, and mobile overflow. It does not create or publish artifacts or revoke sessions. Current deployments without identity markers use exact legacy evidence. Partial markers fail.

`pnpm test:browser` includes the retained verifier's browser contracts and a real local Astro proof. `pnpm test:retained-browser` runs that subset. Unit tests do not require Chrome. Deployed verification remains separate from local feature proof.
