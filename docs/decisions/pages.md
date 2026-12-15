# Pages: platform-rendered artifacts with directions

Status: accepted, 2026-12-13. Spec [#317](https://github.com/yersonargotev/artifacts/issues/317), tickets [#318](https://github.com/yersonargotev/artifacts/issues/318), [#319](https://github.com/yersonargotev/artifacts/issues/319), [#320](https://github.com/yersonargotev/artifacts/issues/320), [#321](https://github.com/yersonargotev/artifacts/issues/321), [#322](https://github.com/yersonargotev/artifacts/issues/322), [#323](https://github.com/yersonargotev/artifacts/issues/323).

Partly superseded on 2026-12-14 by [Page themes](page-themes.md). A page now takes a named theme, Catppuccin by default, instead of a dealt direction, and that decision accepts the closed catalog of named themes rejected below. Stored directions still render as before. The rest of this decision stands.

## Problem

On 2026-12-13 the owner's artifacts were measured: 122 of 126 were HTML Documents. The median document was 202 KB. 171 KB of that was one of two identical embedded font sets, and 13.5 KB was CSS, often byte-identical across documents. Visible text was about 5.5 KB. Reading the median document cost about 77,000 tokens, of which about 68,000 were fonts. An MCP update resent the whole snapshot, fonts included, because the server accepted only complete snapshots. And because every document carried its own look, a better design never reached existing artifacts.

The owner wants to keep the variety and quality of today's artifacts, at far lower token cost, and wants design improvements to reach every page.

## Decision

Artifacts gain a new content kind, `page`, and **page** becomes the default for new artifacts. Markdown also counts as a page. `html` and `design` stay **Documents**, the escape hatch for bespoke or interactive work. Existing Documents are not migrated in bulk; an owner converts one on request with a new revision.

- **Content.** A page is semantic HTML built from a fixed vocabulary of platform components: the starter's components, layout sections, server-rendered SVG charts, and inline SVG coloured only by tokens. Saving rejects `<style>`, `<script>`, the `style` attribute, `data:` URIs, and any element or attribute outside the allowlist, and names what it rejected. Images reference attachments by path.
- **Rendering.** The platform expands the components into plain HTML and CSS and inlines the design's CSS, the direction's values, the fonts and the referenced images when it serves the page. The panel, the publication and the export share one renderer. A page always renders with the current design. Its revisions are therefore not visually immutable, unlike Documents. The export carries the source and the baked page and records the design version it used.
- **Direction.** A page's look is its direction: a ground, an accent, a type pairing and a shape, stored in the revision. When `create` omits it, the server deals one, each axis uniformly. A write that omits it keeps the head's, and a revision written before directions renders with a fixed default direction instead of a backfilled one. The platform derives the light and dark palettes from it and guarantees the contrast ratios, so authors no longer write or check colours. Markdown pages take a direction but no components, so they stay plain Markdown that can sync with Git. The font catalog grows from 4 to about 10–12 OFL families, which costs the author nothing because fonts never travel through the agent.
- **Cheap reads.** Reads default to `lean` in MCP, REST and the CLI: every `data:` URI above 1 KB becomes a marker that carries its SHA-256 and size, and attachments come back as metadata and SHA-256 without bytes. An update that sends a marker, or an attachment with a SHA-256 and no bytes, keeps the bytes of the previous revision and fails when the hash does not match. `response: "full"` returns everything. This changes the public contract and ships in a new beta.
- **Server-side edit.** `artifacts_edit`, also accepted inside `artifacts_batch`, takes `expectedRevisionId` and exact-match replacements `{ old, new, all? }` with the semantics of Claude Code's Edit tool: each `old` must match once unless `all` is set, and one failed replacement writes nothing. It applies to every content kind and replaces the CLI's client-side edit.
- **Quality.** The platform owns the visual checks for pages: a development-only specimen page renders every component in several directions, in light and dark, and the browser proofs screenshot it. Authors of pages no longer run `verify-local`. Documents keep the current checks.

The program ships in this order, each part working end to end: lean reads, server-side edit, the `page` kind with its renderer and components, directions with the font catalog, and the skills. The mobile app only gains the label for the new kind and shows pages through the publication.

## Considered options

- **A shared stylesheet that HTML documents link to.** Rejected. Every frame is an opaque origin under `default-src 'none'` with `font-src data:`, and non-Chrome browsers render HTML inert with `<link>` disabled. Linking would need CSP, Connection-Allowlist, CORS and routing changes on two origins, and would still fail in Safari, iOS and the app's WebView. Rendering on the server needs none of that.
- **Web components with a platform script.** Rejected for the same inert-rendering reason: a page would be empty outside Chrome.
- **Markdown with directives, or a JSON block tree, as the page format.** Rejected. Markdown limits composition, which is what makes artifacts look good. Models write JSON blocks worse than HTML and they are larger. Semantic HTML keeps free composition, and search already extracts its text.
- **A closed catalog of named themes.** Rejected. It gives less variety than dealt directions. Letting authors add their own CSS was also rejected, because it brings back the token cost and freezes the design into each page again.
- **Pinning a page to the design version it was written with.** Rejected. The point of pages is that a redesign reaches them. The export records the version instead.
