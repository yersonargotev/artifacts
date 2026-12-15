---
name: artifacts-design
description: Design a retained Artifact's look and composition. Pages are composed from platform components under a theme; HTML documents, interactive tools and design canvases carry their own look. Use before writing or restyling a page, HTML or design boards for the artifacts or artifacts-cli skills.
---

# Design artifacts

The calling skill owns the snapshot, the size limit, and the save. This skill owns the composition and the look. Follow the look the user asks for first. When revising content only, keep the artifact's kind and its look.

## Choose the kind

Write a **page** (`content.kind: "page"`) unless the work needs something only a Document gives. A page is an HTML body fragment composed from the components below. The platform renders it with its own CSS, fonts, light and dark appearances, and guaranteed contrast, so you write no CSS, embed no fonts, check no colors, and run no local browser check. A later platform redesign reaches every page.

Write a **Document** only for one of these:

- An interactive tool that needs scripts, such as a calculator, a simulator, a live filter, or a game. A page runs no scripts.
- A look or layout the user asks for that components and a theme cannot give.
- Several boards in one design canvas: `design`.
- A revision of an existing `html` or `design` Document. Convert it to a page only when the user asks.

For a Document, read [Documents](references/documents.md) and follow it instead of the rest of this file.

Write Markdown when the user asks for Markdown or the content syncs with Git. It takes a theme but no components.

## Compose the page

Before writing, identify the reader's task, the facts and assets available, and what the reader should understand or do first. Use supplied facts. Label illustrative inputs and assumptions, and leave unavailable evidence absent. Open in a complete state with the user's real data, never a shell or placeholder text.

Choose the element that carries the answer, give it the most space, and put its supporting text beside it. If the same composition would fit an unrelated topic unchanged, use the subject's actual relationships or quantities to make the structure more specific.

| Purpose | Composition |
| --- | --- |
| Report or guide | A `<header>`, the conclusion first in `<stats>` or a `<note>`, then one `<section>` with an `<h2>` per topic. Put evidence beside its claim with `<sidebar>` or `<columns>`. |
| Inventory, ledger, or status | `<stats>` with the counts, then `<rows>` with one `<details>` per record. The `<summary>` holds the identifier, the title, and a `<pill>` for the state; the rest of the record goes below it. |
| Compare options | A `<table>` with one row per option and aligned criteria, and the tradeoff stated in words. |
| Explore data | A `<chart>` sized to carry the page, or a `<grid>` of `<panel>` cards with one chart each, and the figures in a `<table>`. |
| Explain a concept | A sequence of `<figure>` elements with an `<svg>` diagram or an attached image and a short `<figcaption>`; read [visual explanations](references/visual-explanations.md). |

Give the page a specific `metadata.title` of two to four words, or the name the user already uses. Write labels from the reader's side, in the user's language. State units next to numbers. Put the source and date of the data in a closing `<footer>`.

## Write the page

`content.text` is only what goes inside `<body>`. Every element also takes `id`, `title`, and `lang`; no element takes `class` or `style`. Besides the components, a page takes this HTML:

- Text: `h1`, `h2`, `h3`, `h4`, `h5`, `h6`, `p`, `ul`, `ol`, `li`, `dl`, `dt`, `dd`, `blockquote`, `pre`, `hr`, `br`.
- Structure: `section`, `article`, `header`, `aside`, `div`, `figure`, `figcaption`, `summary`, and the table parts `caption`, `thead`, `tbody`, `tfoot`, `tr`, `th` (`scope`, `colspan`, `rowspan`), and `td` (`colspan`, `rowspan`).
- Inline: `a` (`href` to an `http`, `https` or `mailto` URL, or a `#fragment`), `strong`, `em`, `b`, `i`, `u`, `s`, `mark`, `small`, `code`, `kbd`, `abbr`, `cite`, `q`, `del`, `ins`, `sub`, `sup`, `span`, and `time` (`datetime`).
- `img` with `src` and `alt`, and optional `width` and `height` in whole pixels. `src` is the path of an image attachment in the snapshot's `files`.

Open the page with a `<header>`: an optional first `<p>` for source or scope sits above the `<h1>` as an eyebrow, and a `<p>` after the `<h1>` is the lede.

```html
<header><p>Weekly report · Operations</p><h1>Warehouse inventory</h1><p>Stock is on track except for two suppliers.</p></header>
```

### Components

Each example below is a complete, valid page. `pageComponents` in `@yargote/artifacts-contracts/page` lists the same components with their attributes.

`<stats>` holds only `<stat>` figures, which wrap on narrow screens. `value` is the figure as the reader sees it; the text is its label.

```html
<stats><stat value="34">Records</stat><stat value="4">Need attention</stat><stat value="98.6 %">Tests passing</stat></stats>
```

`<pill>` is a short inline status label, in text, a table cell, or a row summary. `tone` is `neutral` (the default), `accent`, `ok`, `warn`, or `bad`. Map every state to one of them and tell the rest apart by label.

```html
<p>Release <pill tone="ok">Approved</pill> <pill tone="warn">Pending</pill> <pill>Draft</pill></p>
```

`<note>` sets apart one consequential statement with a colored rule. `tone` is `accent` (the default), `ok`, `warn`, or `bad`. Keep ordinary paragraphs out of it.

```html
<note tone="warn"><p><strong>Blocked.</strong> The budget still needs approval.</p></note>
```

`<panel>` is a raised surface that groups related content, such as one card of a `<grid>`.

```html
<panel><h3>Owner</h3><p>Platform team</p></panel>
```

`<details>` expands without scripts: its first child is the `<summary>` that stays visible. Alone it is a card; `open` starts it expanded.

```html
<details><summary>How the total is computed</summary><p>The sum of every paid line, before taxes.</p></details>
```

`<rows>` holds only `<details>`, one expandable row per record on one surface.

```html
<rows>
<details><summary><b>#2088</b> Parallel search <pill tone="ok">Build passing</pill></summary><dl><dt>Next step</dt><dd>Team review.</dd></dl></details>
<details><summary><b>#2086</b> Workspace setup <pill>Closed</pill></summary><p>Closed without merging.</p></details>
</rows>
```

`<table>` sits on its own surface and scrolls sideways when wider than the screen. A cell that holds only a figure stays on one line with aligned digits.

```html
<table><caption>Trip expenses</caption><thead><tr><th scope="col">Day</th><th scope="col">Item</th><th scope="col">Total</th></tr></thead><tbody><tr><td>Saturday</td><td>Transport</td><td>120 000 COP</td></tr><tr><td>Sunday</td><td>Boat</td><td>85 000 COP</td></tr></tbody></table>
```

`<code>` without attributes is inline code in text. With `filename`, `lines`, `highlight`, or `diff`, or a `lang` that names a code language or is not a language tag, it is a code block, which the platform highlights in the theme's colors, when it holds only text and stands among blocks: outside `<p>` and `<pre>`, with no text or inline element beside it except another code block. Put it straight in a `<section>`, `<li>`, or another block. Inside `<pre>` or beside text it stays plain inline code. `lang` names the language, such as `ts`, `tsx`, `js`, `json`, `html`, `css`, `python`, `go`, `php`, `cpp`, `sql`, `shell`, `yaml`, `toml`, `markdown`, `dockerfile`, or `diff`; `pageCodeLanguages` lists all 30, an alias such as `typescript`, `bash`, `sh`, or `py` works too. A human language tag such as `en` keeps the `<code>` inline unless `filename`, `lines`, `highlight`, or `diff` make it a block, and any other value, such as `cobol`, shows plain text. `filename` heads the block, `lines` numbers the lines, and `highlight` marks lines such as `3` or `2,4-6`. Inside the code, write `<` as `&lt;` and `&` as `&amp;`.

```html
<code lang="ts" filename="src/total.ts" lines highlight="2">export function total(items: number[]): number {
  return items.reduce((sum, item) => sum + item, 0);
}</code>
```

`diff` reads the first character of each line: `+` marks an added line, `-` a removed one, and a space an unchanged one. The block draws the marker beside the line.

```html
<code lang="python" diff> def remaining(budget, costs):
-    return budget - sum(costs)
+    return budget - sum(cost for cost in costs if cost &gt; 0)</code>
```

`<footer>` closes the page or a section with sources, dates, and credits in small muted text.

```html
<footer><p>Source: warehouse system export, 13 December 2026.</p></footer>
```

`<columns>` sets each child side by side in equal columns. Two or three children read best.

```html
<columns><div><h3>Before</h3><p>Manual counts every Friday.</p></div><div><h3>After</h3><p>Scanner counts at every delivery.</p></div></columns>
```

`<sidebar>` sets main content beside a narrower `<aside>` child, at the end, or at the start when the aside comes first.

```html
<sidebar><div><h2>Findings</h2><p>Two suppliers deliver late every week.</p></div><aside><panel><dl><dt>Updated</dt><dd><time datetime="2026-12-13">13 December 2026</time></dd></dl></panel></aside></sidebar>
```

`<grid>` places its children as cells, as many per row as fit at 240 px or more.

```html
<grid><panel><h3>North</h3><p>12 open orders</p></panel><panel><h3>South</h3><p>7 open orders</p></panel><panel><h3>West</h3><p>3 open orders</p></panel></grid>
```

The layouts stack into one column on narrow screens.

`<chart>` is drawn by the platform as SVG in the theme's colors, with every value as text for screen readers. It holds only `<data>`. `type` is `bar` (one horizontal bar per value), `line` (the values joined in order), or `donut` (each value as a share of the total). `label` names the chart and `unit` follows each value. A `<data>` element's text is its label and its `value` is a plain number with a dot for decimals and no grouping: `120000`, `-3`, `98.6`.

```html
<chart type="bar" label="Spend per day" unit="COP"><data value="120000">Saturday</data><data value="85000">Sunday</data><data value="42000">Monday</data></chart>
```

```html
<chart type="line" label="Visits per month"><data value="1200">Jan</data><data value="1350">Feb</data><data value="1620">Mar</data><data value="1900">Apr</data></chart>
```

```html
<chart type="donut" label="Budget split" unit="%"><data value="55">Transport</data><data value="30">Food</data><data value="15">Lodging</data></chart>
```

`<svg>` draws a diagram in the theme's colors, in light and dark. It needs `viewBox` and `aria-label`, and takes `width` and `height` for its widest size. Inside, use `g`, `path`, `rect`, `circle`, `ellipse`, `line`, `polyline`, `polygon`, `text`, `title`, and `desc`. `fill` and `stroke` take only a color token (`fg`, `muted`, `accent`, `ok`, `warn`, `bad`, `line`, `surface`, `sunken`, `page`), `currentColor`, or `none`. Keep labels inside the view box.

```html
<figure><svg viewBox="0 0 320 80" width="320" height="80" aria-label="Source goes to validation, then to render">
<g stroke="line" fill="surface"><rect x="2" y="20" width="90" height="40" rx="8"></rect><rect x="228" y="20" width="90" height="40" rx="8"></rect></g>
<line x1="96" y1="40" x2="224" y2="40" stroke="accent" stroke-width="2"></line>
<g fill="fg" font-size="14" text-anchor="middle"><text x="47" y="45">Source</text><text x="273" y="45">Render</text></g>
</svg><figcaption>Saving validates the source; the server renders it.</figcaption></figure>
```

An image is an attachment named by its path:

```html
<figure><img src="photo.jpg" alt="The loading dock at 7 a.m." width="1200" height="800"><figcaption>The dock before the first delivery.</figcaption></figure>
```

## Choose the theme

A page's look is its theme, `content.theme` `{ name, accent?, shape? }`. Leave it out: the server stores the default, Catppuccin, with Latte in light, Mocha in dark, and a blue accent, so the page matches the product. Set a theme only when the user asks for another look, or when the page belongs to a set whose other pages carry one: copy theirs. The MCP tool descriptions and `artifacts themes` list every theme with its accents and shapes.

| Field | Values |
| --- | --- |
| `name` | `catppuccin`, the default. |
| `accent` | `rosewater`, `flamingo`, `pink`, `mauve`, `red`, `maroon`, `peach`, `yellow`, `green`, `teal`, `sky`, `sapphire`, `blue`, or `lavender`. The default is blue. |
| `shape` | `hairline` square corners and hairline rules without fills; `bordered` small radius and bordered surfaces, the default; `filled` medium radius and filled surfaces without borders; `soft` large radius, soft shadows, and generous padding; `block` square corners and 2 px rules in the text color. |

Saving rejects an accent or a shape the theme does not take, and the error lists the valid values. To change the look later, send only `theme` in an edit; the text stays.

A read of a page written before themes may show `content.direction` `{ ground, accent, type, shape }`. That is a legacy look: the server keeps it while edits leave the theme out, and every write rejects `direction`. To give such a page another look, send a `theme`.

## Fix a rejected page

Saving validates the page and changes nothing when it fails. The error is `invalid_input` at `content.text` and lists up to 20 issues, each with its line and column. Fix every listed issue and save again with a new `requestId`.

| You wrote | Saving says | Fix |
| --- | --- | --- |
| `<style>h1{color:red}</style>` | `a page takes its look from the platform` | Delete it. The theme sets the look. |
| `<p style="color:red">Late</p>` | `a page takes its look from the platform` | Delete the attribute. Use a `<pill>` or `<note>` tone for state. |
| `<div class="card"><p>Owner</p></div>` | `Attribute class of <div>` | Use the component the class imitated, such as `<panel>`. |
| `<script>start()</script>` | `a page runs no scripts` | Delete it, and event attributes such as `onclick`. Interaction needs a Document. |
| `<!doctype html><html><body><h1>Report</h1></body></html>` | `is not allowed: a page is body content` | Send only what goes inside `<body>`. The title goes in `metadata.title`. |
| `<img src="data:image/png;base64,iVBORw0KGgo=" alt="Map">` | `a page embeds no bytes` | Attach the image as a file and set `src` to its path. |
| `<img src="map.png" alt="Map">` | `which is not an attached file` | Add `map.png` to `files` with an `image/*` media type, or fix the path. |
| `<stat value="3">Open</stat>` | `belongs inside <stats>` | Wrap it, as `<data>` goes in `<chart>` and `<li>` in a list. |
| `<stats>Total: <stat value="3">Open</stat></stats>` | `cannot be inside <stats>, which holds only <stat>` | Move text and other elements out of `<stats>`, `<rows>`, `<chart>`, lists, and tables. |
| `<p>See <panel>this</panel></p>` | `which holds only text and inline elements` | Close the paragraph before a block. |
| `<pre><code lang="ts" lines>let total = 0;</code></pre>` | `because this <code> is inline` | Drop the `<pre>` and keep the code out of text. A `<code>` whose `lang` names a code language draws its own block. |
| `<code lang="ts" highlight="5-3">let total = 0;</code>` | `which ends before it starts` | Write each range from its first line to its last, counting from 1. |
| `<code lang="ts" highlight="4">let total = 0;</code>` | `but the code has 1 line` | Mark only lines the block holds. |
| `<chart type="bar" label="Spend"><data value="98,6">Total</data></chart>` | `must be a plain number` | Write `98.6` or `120000`, with no grouping. `120.000` is read as 120. |
| `<chart type="pie" label="Spend"><data value="1">All</data></chart>` | `must be bar, line or donut` | Use `donut` for shares. |
| `<chart type="bar"><data value="1">All</data></chart>` | `is missing its label attribute` | Name what the chart shows in `label`. |
| `<svg viewBox="0 0 10 10" aria-label="Dot"><circle r="4" fill="#e11d48"></circle></svg>` | `must be fg, muted, accent` | Paint with a color token, `currentColor`, or `none`. |
| `<p><pill tone="success">Done</pill></p>` | `must be neutral, accent, ok, warn or bad` | Map the state to one of the tones. |
| `<nav><a href="#a">Summary</a></nav>` | `is not allowed in a page` | Use the allowed HTML above. `<main>`, `<nav>`, forms, `<iframe>` and `<canvas>` are not in it. |
| `<a href="report.html">Report</a>` | `must be an http, https or mailto URL, or a #fragment` | Link an absolute URL or an `id` in the page. |

## Check the saved page

A successful save proves the page is valid. When browser tools are available and the page carries a chart, a diagram, or a dense layout, open the saved revision in the panel at 375 px and 1280 px in light and dark, and fix what reads badly. The platform owns contrast, fonts, and component styles, so there are no local checks to run.

The license notices for bundled fonts and adapted guidance are in [third-party notices](THIRD-PARTY-NOTICES.md).
