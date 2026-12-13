# House palette

The starter's values are the Artifacts house look. The light theme maps the official [Catppuccin palette](https://github.com/catppuccin/palette/blob/main/palette.json) Latte to semantic tokens. The dark theme is Grafito, the neutral graphite of the Artifacts panel. Blue is the accent in both. A palette you build for another direction keeps the same token roles and contrast ratios with its own values. When the user asks for Catppuccin by name, take the dark values from Mocha in the official palette.

| Token | Role | Latte (light) | Grafito (dark) |
| --- | --- | --- | --- |
| `--page` | Page background | Base `#eff1f5` | `#18181b` |
| `--surface` | Strip, table, or panel | White `#ffffff` | `#1f1f23` |
| `--sunken` | Table header, hover, code | Mantle `#e6e9ef` | `#0f0f11` |
| `--line` | Hairline divider | Surface 0 `#ccd0da` | `#2e2e34` |
| `--control` | Input and button boundary | Overlay 1 `#8c8fa1` | `#70707a` |
| `--fg` | Main text | Text `#4c4f69` | `#ececef` |
| `--muted` | Secondary text and labels | Subtext 1 `#5c5f77` | `#a9a9b3` |
| `--accent` | Focus, selection, primary fill | Blue `#1e66f5` | Blue `#8ab4f8` |
| `--accent-ink` | Links and accent text | `#1957d0` | Blue `#8ab4f8` |
| `--ok` / `--ok-ink` | Success mark / text | Green `#40a02b` / `#307820` | Green `#8fd19e` |
| `--warn` / `--warn-ink` | Warning mark / text | Yellow `#df8e1d` / `#915c13` | Yellow `#e8c97a` |
| `--bad` / `--bad-ink` | Error mark / text | Red `#d20f39` / `#b20d30` | Red `#f28b9b` |

The Latte ink values darken the palette color so pill text reaches 4.5:1 on its soft background. Each `*-soft` token mixes 14 % of its color into `--surface`, so it adapts to both themes without a second definition.

Every text token reaches 4.5:1 on `--page` and `--surface` in both themes. `--control` reaches 3:1 for input boundaries. `--line` is decorative and must not be the only boundary of a control. Grafito tells a surface apart by its border rather than by a shadow.

## Chart series

Use these in order after Blue. Give each series a direct label or marker as well as a color.

| Series | Latte | Grafito |
| --- | --- | --- |
| 1 | Blue `#1e66f5` | Blue `#8ab4f8` |
| 2 | Peach `#fe640b` | Peach `#dba27e` |
| 3 | Teal `#179299` | Teal `#84c5ba` |
| 4 | Mauve `#8839ef` | Pink `#d3a4c8` |
| 5 | Yellow `#df8e1d` | Yellow `#e8c97a` |

In the house palette, Mauve and Pink are data colors only, never the accent.

The Catppuccin palette's license notice is retained in [third-party notices](../THIRD-PARTY-NOTICES.md).
