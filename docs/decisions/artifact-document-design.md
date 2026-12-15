# Artifact document design

Generated artifact documents looked weaker than comparable Claude artifacts. A side-by-side review on 2026-10-17 found three causes.

- The CLI skill had no design guidance. Only the MCP skill carried the visual references, so CLI-authored artifacts used ad hoc styles.
- Documents used only the system font stack. The sandbox policy allows `font-src data:` and nothing else, so a Google Fonts link silently falls back.
- The default palette was dark only. Badges used saturated pastel fills, and the accent drifted from blue to mauve.

## Decision

The `artifacts-design` skill owns document design for both the MCP and CLI skills. The CLI bundles it next to `artifacts-cli`.

The skill bundles Latin subsets of OFL families. Documents use Inter, Bricolage Grotesque, Public Sans, JetBrains Mono, and Newsreader; pages use the whole catalog through their type pairing. `scripts/embed-fonts.mjs` rewrites a page in place with `data:` font faces for the families it names. It is idempotent and refuses output above the 1 MiB revision limit. A typical page gains about 135 KB. The sandbox policy is unchanged. Documents still make no network requests.

The starter template follows the panel theme through `data-theme` on its root, and the viewer's system theme where no panel theme is set. Latte is the light theme and Mocha is the dark theme, with Blue as the only accent. On 2026-12-13 Grafito, the panel's neutral graphite, briefly replaced Mocha in the starter, and the owner restored Mocha the same day. The panel keeps Grafito, so a house-look artifact read in the dark panel keeps Mocha's own look. Status uses soft fills with darkened ink colors that reach 4.5:1 in Latte. The application shell keeps the decision in [Catppuccin blue application design](catppuccin-blue.md).

`artifacts skills get --full` labels binary files with their size instead of printing their bytes, so loading the design skill does not put font data into an agent's context.

## Visual direction per artifact

On 2026-11-13 the owner reported that generated artifacts looked flat and too alike. On 2026-12-13 they clarified that they wanted a better, less flat design with more variety, not a different look for its own sake. The skill told the author to copy the starter's style block, so each document shipped Latte and Mocha with Blue, the same three faces, and one centered column.

The skill now fixes the contract and frees the look. The contract is the sandbox rules, the token roles, both themes, the contrast ratios, the 375 px width, and the rendered checks. `scripts/deal-directions.mjs` deals two random directions, each with a ground, an accent, a type pairing, and a shape. The author chooses the direction that fits the subject and sets the exact values. A first version left the choice to prose alone. Three trial artifacts on unrelated subjects then all used a cream page near `#f5eee3`, and two used Newsreader with a terracotta accent, so the choice needs a random source. The starter remains a reference for the roles and components. Its values are the house look, which the author ships only on request. Artifacts in one set and content-only revisions keep their existing direction.

The bundled fonts are unchanged. An author can also use a system stack or embed another licensed `woff2` by hand.

## Superseded for pages

On 2026-12-13 [Pages](pages.md) moved the look of new artifacts to the platform. This decision still governs Documents (`html` and `design`), which carry their own look.

On 2026-12-14 ([#323](https://github.com/yersonargotev/artifacts/issues/323)) `scripts/deal-directions.mjs` was removed with the move to pages, whose directions the server deals. A Document now takes its direction from the axes in [the Document guide](../../skills/artifacts-design/references/documents.md) at the index of its title's letter count. The title is a pseudo-random source that needs no script, so unrelated Documents still land on different directions.

## House look by default

On 2026-12-14 [Page themes](page-themes.md) made Catppuccin the default look. A Document now uses the house look unless the user asks for another look or it belongs to a set that already has one, and only then builds a direction from the four axes. The title letter count no longer deals a direction. The house look takes the colors, Inter and JetBrains Mono, type scale, and radius of the `catppuccin` page theme, so a Document looks like a page. Inter moved into the skill's bundled fonts, and `tests/design-skill.test.ts` fails when the starter or the Catppuccin reference drift from the renderer.
