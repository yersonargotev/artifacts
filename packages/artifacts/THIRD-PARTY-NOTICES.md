# Third-party notices

## Page fonts

`src/page/fonts.ts` embeds Latin subsets of eleven font families, which pages and rendered Markdown inline when they are served. Each is licensed under the SIL Open Font License, Version 1.1, without a Reserved Font Name, as checked in its upstream repository on 2026-12-13. The copyright lines and the complete license text are in [fonts/OFL.txt](fonts/OFL.txt). `pnpm page:fonts` generates the module from the files in [fonts](fonts) and from the four Document families that the `artifacts-design` skill bundles in [skills/artifacts-design/fonts](../../skills/artifacts-design/fonts), whose sources are in [its notices](../../skills/artifacts-design/THIRD-PARTY-NOTICES.md).

| Family | Files | Upstream repository | Source of the files |
| --- | --- | --- | --- |
| Inter | `inter.woff2`, `inter-italic.woff2` | [rsms/inter](https://github.com/rsms/inter) | google/fonts, weights 400 to 700 at optical size 14 |
| Space Grotesk | `space-grotesk.woff2` | [floriankarsten/space-grotesk](https://github.com/floriankarsten/space-grotesk) | google/fonts, weights 400 to 700 |
| Fraunces | `fraunces.woff2` | [undercasetype/Fraunces](https://github.com/undercasetype/Fraunces) | google/fonts, weights 400 to 700 at optical size 48, SOFT 50, WONK 0 |
| Instrument Serif | `instrument-serif.woff2` | [Instrument/instrument-serif](https://github.com/Instrument/instrument-serif) | google/fonts, regular |
| Literata | `literata.woff2`, `literata-italic.woff2` | [googlefonts/literata](https://github.com/googlefonts/literata) | google/fonts, weights 400 to 700 at optical size 12 |
| Geist | `geist.woff2`, `geist-italic.woff2` | [vercel/geist-font](https://github.com/vercel/geist-font) | google/fonts, weights 400 to 700 |
| Geist Mono | `geist-mono.woff2` | [vercel/geist-font](https://github.com/vercel/geist-font) | google/fonts, weights 400 to 700 |
| Bricolage Grotesque, Public Sans, JetBrains Mono, Newsreader | in [skills/artifacts-design/fonts](../../skills/artifacts-design/fonts) | listed in the skill's notices | Google Fonts, served on 2026-10-17 |

The files marked google/fonts come from the TTFs in [google/fonts](https://github.com/google/fonts) at commit `97b86ff6f36da243cc5de16185f9e82eebec2970`. fontTools 4.69.1 `varLib.instancer` limited their axes as listed, and `pyftsubset` kept the Google Fonts Latin range (U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD) and the `tnum`, `lnum`, `pnum`, and `case` features, dropped hinting, and wrote WOFF2.
