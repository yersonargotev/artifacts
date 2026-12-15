# Design a Document

A Document is `html` or `design` content that carries its own look, so each revision renders the same forever. This file owns how a Document looks and behaves. The calling skill owns the snapshot, size limit, and save workflow. Follow the user's visual direction first. When revising content only, keep the Document's established style. Give Documents that the user treats as one set the same direction.

The document renders in a sandbox that blocks every network request. Fonts, images, and icons load only as `data:` URIs. External stylesheets, Google Fonts links, and CDN scripts silently fail. Inline all CSS and JavaScript.

For multiple boards, read [canvas authoring](canvas.md) before writing the index or HTML. It defines the board files, pages, geometry, shared font budget, and complete snapshot workflow.

## Choose the composition

Compose as the design skill's "Compose the page" section describes. A Document adds two compositions a page cannot carry:

| Purpose | Composition |
| --- | --- |
| Inventory with live filters | A summary, a filter bar with a live count, then one expandable row per record. With the starter's `.rows`, set `--cols` to match the summary cells. Rows stack to one column below 720 px. |
| Calculate or simulate | Labeled inputs beside the result they change, with units and a realistic starting example. |

## Choose the look

Decide the look before writing CSS. Use the house look: the starter's values, Inter, and JetBrains Mono. They are the platform's default page theme, so the Document looks like the rest of the product. Build a direction only when the user asks for another look, or when the Document belongs to a set that already has one, which it keeps.

A direction takes one entry from each list below, chosen to fit the subject and what the user asked for. Pick another entry when one contradicts a rule in this file, for example an accent that collides with a status color the page uses.

- **Ground**: white page with surfaces set apart by rules; cool gray page; warm paper page; page tinted with the accent hue at low chroma; neutral page under a full-width header band in a deep shade of the accent.
- **Accent**: blue; indigo; violet; magenta; teal; cyan; copper; olive; ink, with no hue, where the accent is the strongest text color.
- **Type**: Bricolage Grotesque display on Public Sans; Newsreader display on Public Sans; Newsreader throughout with controls in Public Sans; JetBrains Mono display on Public Sans; Public Sans throughout with contrast from weight and size; Bricolage Grotesque display on Newsreader; `Charter,"Iowan Old Style",Georgia,serif` display on `system-ui,"Segoe UI",sans-serif`; `ui-rounded,"SF Pro Rounded","Segoe UI",system-ui,sans-serif` display on `system-ui,"Segoe UI",sans-serif`; `Rockwell,"Roboto Slab",Georgia,serif` display on Public Sans; `"Avenir Next",Montserrat,"Segoe UI",system-ui,sans-serif` display on `Charter,"Iowan Old Style",Georgia,serif`.
- **Shape**: square corners and hairline rules with no filled surfaces; 4 px radius and bordered surfaces; 10 px radius and filled surfaces without borders; 18 px radius, soft shadows, and generous padding; square corners, 2 px rules, and solid blocks of the text color.

Keep all four parts and set the exact values yourself: the token colors for both themes, the type scale, the spacing, and the density. The layout is not part of the direction. It follows the composition. State the direction in one sentence to the user when you deliver the artifact.

## Keep the role tokens

[The starter](../templates/starter.html) shows the token roles, the light and dark theme blocks, and how each shared component uses the roles: contextual text and labels, lede, summary strip, pills, expandable rows, panel, note, table, filter bar, and footer. Its values are the house look. Keep the role names. Copy only the components the document uses, and add components the starter lacks. For a direction, set your own values for color, font, radius, and width, and restyle the components to it.

## Typography

The house look sets `--f-display` and `--f-body` to Inter and `--f-mono` to JetBrains Mono. A direction assigns `--f-display` and `--f-body`, and sets `--f-mono` to JetBrains Mono or a system monospace stack. When the user names a face, it comes from one of three sources:

- **Bundled faces.** Inter is the house look's sans, with italics. Bricolage Grotesque is a display grotesque. Public Sans is a neutral sans. Newsreader is a reading serif with italics. JetBrains Mono is a monospace. The embedding script handles these.
- **System stacks.** They cost no bytes and render differently on each platform, so end each stack with a generic family. Examples: `Charter,"Iowan Old Style",Georgia,serif`, `"Avenir Next","Segoe UI",system-ui,sans-serif`, `ui-rounded,"SF Pro Rounded",system-ui,sans-serif`, and `Rockwell,"Roboto Slab",Georgia,serif`.
- **Another face.** Embed its `woff2` yourself in a `@font-face` rule with a `data:` URI. Use a face only when its license allows embedding, and subset it to the characters the document needs. An unembedded face silently falls back.

Use at most three families. The house look's scale is the starter's. A direction sets its own scale for its reading density. Keep body text at 14 px or more with a line height near 1.5, and labels at 12 px or more. Keep `text-wrap: balance` on headings and `font-variant-numeric: tabular-nums` wherever digits align.

After the HTML file is complete, embed the bundled fonts it names:

```sh
node <skill-directory>/scripts/embed-fonts.mjs page.html
```

For the CLI, `<skill-directory>` is the output of `artifacts skills path artifacts-design`. The script rewrites the file in place and is safe to rerun after edits. It selects bundled families from CSS `font-family` and `font` declarations in style elements and inline styles, including referenced custom properties. Comments, content text, and JavaScript strings do not select fonts. It adds italic faces for CSS `font-style: italic`, italic `font` shorthand, or real `<em>`, `<i>`, and `<cite>` elements. It leaves your own `@font-face` rules in place. It refuses to write a document above 1 MiB. The house look's Inter and JetBrains Mono add about 90 KB, and Inter's italic about 50 KB more. Three bundled families add about 135 KB. Newsreader adds about 80 to 165 KB. Without Node, keep the fallback stacks and report that the fonts were not embedded.

## Color

The house look takes the starter's colors as they are. [Catppuccin roles](catppuccin.md) describes each role and its house value. A direction builds its own palette on the same role tokens.

- Follow the reader's theme. The panel sets `data-theme` on the root to its own theme, and elsewhere the system theme applies, so keep the starter's two dark blocks: the `prefers-color-scheme` block that skips `[data-theme="light"]` and the `[data-theme="dark"]` block. Define each color once as a token on bare `:root` and redefine only the tokens in both dark blocks. Never write a literal color in a component rule.
- When the direction or the user calls for a single theme, set its values on bare `:root`, set the matching `color-scheme`, and drop the media blocks.
- Compute the contrast of every pair you ship, in each theme. `--fg`, `--muted`, and each `*-ink` token reach 4.5:1 on `--page`, `--surface`, and their own `*-soft` background. `--control` reaches 3:1. Fix a failing token before saving.
- Keep `body` on `var(--page)`. Use `--surface` for the objects you set apart, and `--sunken` for table headers and hover.
- Use one accent hue for links, focus, the selected state, and one primary action. Status colors carry meaning only. Keep ok, warn, and bad distinguishable from the accent and from each other.
- Show state with a soft background and ink text, or with a mark beside a label. Do not fill badges with saturated color. Map every state to neutral, accent, ok, warn, or bad. Do not add a hue for an extra state; distinguish it with its label.

## Layout

Choose the skeleton that fits the content: one reading column, a sidebar with an index, a full-width table or chart, a grid of scenes, or a single screen with no scroll. The starter's centered `.wrap` column is one option.

- Keep side gutters of `max(16px, env(safe-area-inset-*))`. Space siblings with grid or flex `gap`.
- Use borders and fills by role. Running text and headings sit on the page. Set apart only the objects that need it.
- Use an eyebrow only for source or scope information the heading does not already give. A label names a field, and numbering appears only for real sequences.
- Encode attention in form. A row that needs action gets a mark or a muted closed state, not only a different word.
- Put wide code and diagrams in their own `overflow-x: auto` container. Use a `<table>` only for short records that stay readable when scrolled; use expandable rows for records with long text. The document itself never scrolls sideways at 375 px.
- Draw diagrams in inline SVG with token colors and labels inside the view box. For icons, use inline Tabler outline SVGs with `currentColor`.
- Respect `prefers-reduced-motion`. Use motion only to explain a change of state.

## Copy

Give the `<title>` a specific name of two to four words, or the name the user already uses for the document. Write labels from the reader's side, in the user's language. State units next to numbers. Put the source and date of the data in the footer.

## Check the rendered document

Run the local helper after embedding fonts and before saving:

```sh
node <skill-directory>/scripts/verify-local.mjs page.html --evidence ./page-evidence
```

For the CLI, resolve `<skill-directory>` with `artifacts skills path artifacts-design`. Read [local checks](local-checks.md) for existing runtime requirements, optional declarative control expectations, browser selection, and report fields. The helper never installs a dependency, changes the HTML, saves, publishes, or requires service credentials. Its report proves **renderizado local** and leaves visual review required. It does not verify the retained revision or authenticated publication.

Run the [interface checks](interface-checks.md) before saving. They distinguish required checks from visual judgment. Render the finished document at 375 px and 1280 px in both light and dark when browser tools are available. Fix observed failures and repeat the affected checks. Report checks you could not run.
