# Catppuccin roles

The starter maps the official [Catppuccin palette](https://github.com/catppuccin/palette/blob/main/palette.json) to semantic tokens. Latte serves the light theme and Mocha the dark theme. Blue is the accent. This palette is the Artifacts house look, and its values are the ones the platform's `catppuccin` page theme renders with, so a Document in the house look matches a page. A palette you build for another look keeps the same token roles and contrast ratios with its own values.

Each value is a Catppuccin color moved only as far as contrast needs. A color that already reaches its ratio keeps its Catppuccin value. One that does not is darkened in Latte or lightened in Mocha until it does, keeping its hue.

| Token | Role | Latte (light) | Mocha (dark) |
| --- | --- | --- | --- |
| `--page` | Page background | Base `#eff1f5` | Base `#1e1e2e` |
| `--surface` | Strip, table, or panel | White `#ffffff` | Mantle `#181825` |
| `--sunken` | Table header, hover, code | Mantle `#e6e9ef` | Crust `#11111b` |
| `--line` | Hairline divider | Surface 0 `#ccd0da` | Surface 0 `#313244` |
| `--control` | Input and button boundary | Overlay 0, darkened `#818594` | Overlay 0 `#6c7086` |
| `--fg` | Main text | Text `#4c4f69` | Text `#cdd6f4` |
| `--muted` | Secondary text and labels | Subtext 0, darkened `#5a5c72` | Subtext 0, lightened `#acb3ce` |
| `--accent` | Focus, selection, primary fill | Blue `#1e66f5` | Blue `#89b4fa` |
| `--accent-ink` | Links and accent text | Blue, darkened `#0854e2` | Blue `#89b4fa` |
| `--on-accent` | Text on an accent fill | White `#ffffff` | Crust `#11111b` |
| `--ok` | Success mark | Green, darkened `#379821` | Green `#a6e3a1` |
| `--ok-ink` | Success text | Green, darkened `#1d7400` | Green `#a6e3a1` |
| `--warn` | Warning mark | Yellow, darkened `#bd7500` | Yellow `#f9e2af` |
| `--warn-ink` | Warning text | Yellow, darkened `#915800` | Yellow `#f9e2af` |
| `--bad` | Error mark | Red `#d20f39` | Red `#f38ba8` |
| `--bad-ink` | Error text | Red, darkened `#bd0030` | Red `#f38ba8` |
| `--accent-soft` | Accent pill or selected background | Blue at 15 % over Base `#d0dcf5` | Blue at 20 % over Base `#333c57` |
| `--ok-soft` | Success background | Green at 15 % over Base `#d5e5d7` | Green at 20 % over Base `#394545` |
| `--warn-soft` | Warning background | Yellow at 15 % over Base `#ede2d5` | Yellow at 20 % over Base `#4a4548` |
| `--bad-soft` | Error background | Red at 15 % over Base `#ebcfd9` | Red at 20 % over Base `#493446` |
| `--neutral-soft` | Neutral pill background | Text at 10 % opacity `#4c4f691a` | Text at 10 % opacity `#cdd6f41a` |

`--neutral-soft` is translucent, so it shows on whatever box it sits.

`--fg`, `--muted`, and each `*-ink` token reach 4.5:1 on `--page`, `--surface`, and `--sunken` in both themes, and each ink also on its own `*-soft` background. `--on-accent` reaches 4.5:1 on `--accent-ink`. `--accent`, `--ok`, `--warn`, `--bad`, and `--control` reach 3:1 on the three backgrounds. `--line` is decorative and must not be the only boundary of a control.

## Chart series

Use these in order. Give each series a direct label or marker as well as a color. Each is a Catppuccin color fitted to 3:1 on the backgrounds. The order skips a color too close to one already taken, so Latte and Mocha differ in the fourth and sixth series.

| Series | Latte | Mocha |
| --- | --- | --- |
| 1 | Blue `#1e66f5` | Blue `#89b4fa` |
| 2 | Peach, darkened `#e55700` | Peach `#fab387` |
| 3 | Teal `#179299` | Teal `#94e2d5` |
| 4 | Mauve `#8839ef` | Yellow `#f9e2af` |
| 5 | Pink, darkened `#cd5bb0` | Pink `#f5c2e7` |
| 6 | Green, darkened `#379821` | Red `#f38ba8` |

The palette's license notice is retained in [third-party notices](../THIRD-PARTY-NOTICES.md).
