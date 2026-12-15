# Panel theme

`tests/panel-theme.browser.proof.ts` proves the theme toggle and contrast, and the Tema picker; `pnpm test:browser` runs it.

The Tema picker part:

- Opens from the detail menu in light and dark at 1440 and 390, measures every text node of the dialog and of the `/artifacts/ID/theme` page at rest, hovered and focused, and saves `theme-picker-{light,dark}-{1440,390}.png` and `theme-page-{light,dark}-{1440,390}.png` in the evidence folder.
- With JavaScript, chooses a theme, then an accent, then a shape from the detail menu on a page, and from the read mode title menu on a Markdown, which it opens with a click and where it presses Enter on Tema and on each option. Each choice must add one revision, read back through `artifacts_read`, whose metadata, text and files equal the previous one and whose `content.theme` is the new one, and the preview must re-render with that theme's `--page`, `--accent` and `--radius`. Choosing the current value closes the dialog and writes nothing.
- Without JavaScript, posts a theme from the server page and checks the same revision, then moves the head through MCP and checks that a choice on the old head answers 409 and writes nothing.
