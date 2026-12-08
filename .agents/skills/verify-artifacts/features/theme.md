# Panel theme

Feature ID `panel-theme` uses the dedicated real Chrome proof rather than a `control.ts drive` command.

```sh
pnpm build
node --import tsx tests/panel-theme.browser.proof.ts
```

The panel renders dark by default. The top bar's button `Cambiar a tema claro` switches to light, and `Cambiar a tema oscuro` switches back. At 1180px and below the same toggle sits in the `Mi cuenta` panel. The `t` key and the palette action of the same name submit the same toggle. With JavaScript the theme flips in place, so the page keeps its scroll and selection. Without JavaScript the button posts the form to `/theme`, which stores the `panel_theme` cookie and redirects to the same local path. The server reads that cookie and renders the theme in the first byte of markup, including the `theme-color` meta tag.

The proof launches its own `control.ts` instance with `--allow-guests`, authors through HTTP MCP, and cleans up the instance. It checks the toggle with and without JavaScript, the stored cookie, and the first paint after reload. `/theme` returns only to same-origin paths, rejects other themes, extra fields, and cross-origin posts, and an unknown cookie renders dark. The proof measures the top bar in both themes at 1440, 1024, and 390px, before and after scrolling, and writes `bar.json`. The bar is fixed at the top, spans the viewport, and is 56px tall, or 52px at 390px. It sits on `--bg`, which equals `theme-color`. Its title stays visible and cuts a long title with an ellipsis. At 1440px it shows the search field, the theme toggle, `Conectar herramientas`, and `Mi cuenta`. At 1024 and 390px it shows a search icon and `Mi cuenta`, whose panel holds the theme toggle and the tools help. The proof also measures the text contrast of every page, hover, and focus state in both themes, including the open panels, the bar's reading controls, and the ⋯ menu, and writes `contrast.json`. Only a guest reads what the owner shared, so the proof also measures a guest's read mode with one shared artifact. The sandboxed preview keeps its own document background in either theme.

Evidence stays under `.test-artifacts/verify-artifacts/panel-theme-*/panel-theme/`. Set `PANEL_THEME_EVIDENCE` to write it elsewhere. Source lives in `apps/dashboard/src/theme.ts`, `apps/dashboard/src/pages/theme.ts`, and `apps/dashboard/src/components/shell/ThemeToggle.astro`. This proof is included in `pnpm test:browser`.
