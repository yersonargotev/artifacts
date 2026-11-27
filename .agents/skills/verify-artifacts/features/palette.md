# Command palette

Feature ID `panel-palette` uses the dedicated real Chrome proof rather than a `control.ts drive` command.

```sh
pnpm build
node --import tsx tests/panel-palette.browser.proof.ts
```

`Ctrl+K`, or `Cmd+K` on macOS, opens the dialog `Paleta de comandos`. The same chord or `Escape` closes it and returns focus to the opener. The input `Buscar en la paleta` filters the page's own artifacts, the workspace projects, and the actions `Ir a Proyectos`, the theme toggle, and `Conectar herramientas`. Pages other than read mode add `Abrir Modo lectura`, with no key, which opens read mode for the page's scope. Project items open that project in read mode. Matching ignores case and accents and marks the matched text. A non-empty query always ends with `Buscar «QUERY» en todos tus artefactos`, which opens read mode's GET search at `/?q=QUERY`.

The proof starts its own disposable fixture, authors through HTTP MCP, and checks the options, arrow-key highlight with `aria-activedescendant`, focus trapping, filtering, the full-search fallback, and each action. It also checks the panel keys: `t` toggles the theme, and `p` opens the publish confirmation only for an artifact with pending changes. Read mode's `j`, `k`, `g`, and `f` keys are covered by the [read mode proof](./preview.md#read-mode-proof). Keys typed in a field, or while a menu or confirmation is open, do not fire.

Evidence stays under `.test-artifacts/panel-palette-*/`. Set `PANEL_PALETTE_EVIDENCE` to write it elsewhere. Source lives in `apps/dashboard/src/components/palette/`. This proof is included in `pnpm test:browser`.
