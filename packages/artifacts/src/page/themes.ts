import type { HighlightThemeToken } from '@tanstack/highlight/theme';
import { catppuccin, fonts, radii, spacing } from '@artifacts/palette';
import { catppuccinAccents, type Direction, type pageThemes, type shapes } from '@yargote/artifacts-contracts';
import type { fontFaces } from './fonts.ts';

type Entry = typeof pageThemes[number];
type Family = typeof fontFaces[number]['family'];
type Flavor = typeof catppuccin[keyof typeof catppuccin];

/** Where a theme takes its colors in one appearance. The palette keeps each as it is, or moves it only as far as contrast needs. */
export type ThemeColors<Accent extends string> = {
  page: string; surface: string; sunken: string; line: string; lineStrong: string;
  text: string; muted: string; onAccent: string; accents: Record<Accent, string>; ok: string; warn: string; bad: string;
};
export type SyntaxColors = Record<Exclude<HighlightThemeToken, 'token'>, string>;
/**
 * A theme's light and dark color sources, its fonts, the radius and padding of each of its shapes, and its syntax colors, which a theme without its own takes from its palette.
 * A theme that names a ground takes the colors a legacy direction derives from that ground and its accent.
 */
export type ThemeLook<T extends Entry> = {
  colors: Record<'light' | 'dark', ThemeColors<T['accents'][number]>> | { ground: Direction['ground'] };
  syntax?: Record<'light' | 'dark', SyntaxColors>;
  type: { display: Family; body: Family; mono: Family; weight: number; tracking: string; scale: number };
  shapes: Record<T['shapes'][number], { radius: number; pad: number }>;
};

const flavor = (colors: Flavor, surface: string, sunken: string, onAccent: string): ThemeColors<typeof catppuccinAccents[number]> => ({
  page: colors.base, surface, sunken, line: colors.surface0, lineStrong: colors.overlay0, text: colors.text, muted: colors.subtext0, onAccent,
  accents: Object.fromEntries(catppuccinAccents.map((accent) => [accent, colors[accent]])) as Record<typeof catppuccinAccents[number], string>,
  ok: colors.green, warn: colors.yellow, bad: colors.red,
});

// The syntax mapping of the Catppuccin style guide, https://github.com/catppuccin/catppuccin/blob/main/docs/style-guide.md; a heading takes the first rainbow color.
const flavorSyntax = (colors: Flavor): SyntaxColors => ({
  keyword: colors.mauve, string: colors.green, 'code-inline': colors.green, inserted: colors.green, comment: colors.overlay2, meta: colors.yellow,
  number: colors.peach, literal: colors.peach, operator: colors.sky, function: colors.blue, command: colors.blue, property: colors.blue, tag: colors.blue, link: colors.blue,
  type: colors.yellow, attr: colors.yellow, selector: colors.yellow, variable: colors.text, heading: colors.red, deleted: colors.red,
});

type Pairing = { display: Family; body: Family; mono: Family; weight: number; tracking: string; scale: number; size: number };

/** The type pairings of the legacy directions. weight and tracking set the headings, scale multiplies their size, and size is the body text in px. */
export const pairings: Record<Direction['type'], Pairing> = {
  grotesque: { display: 'Bricolage Grotesque', body: 'Public Sans', mono: 'JetBrains Mono', weight: 700, tracking: '-.01em', scale: 1, size: 15 },
  editorial: { display: 'Newsreader', body: 'Public Sans', mono: 'JetBrains Mono', weight: 600, tracking: '-.01em', scale: 1.1, size: 15 },
  book: { display: 'Newsreader', body: 'Newsreader', mono: 'JetBrains Mono', weight: 600, tracking: '0em', scale: 1.1, size: 17 },
  technical: { display: 'Geist Mono', body: 'Geist', mono: 'Geist Mono', weight: 600, tracking: '-.03em', scale: 0.92, size: 15 },
  modern: { display: 'Space Grotesk', body: 'Inter', mono: 'JetBrains Mono', weight: 600, tracking: '-.025em', scale: 1.04, size: 15 },
  literary: { display: 'Fraunces', body: 'Literata', mono: 'JetBrains Mono', weight: 600, tracking: '-.01em', scale: 1.06, size: 16 },
  elegant: { display: 'Instrument Serif', body: 'Inter', mono: 'JetBrains Mono', weight: 400, tracking: '0em', scale: 1.25, size: 15 },
  plain: { display: 'Public Sans', body: 'Public Sans', mono: 'JetBrains Mono', weight: 800, tracking: '-.02em', scale: 1, size: 15 },
};

/** The radius and padding of each shape of the legacy directions. */
export const directionShapes: Record<typeof shapes[number], { radius: number; pad: number }> = { hairline: { radius: 0, pad: 16 }, bordered: { radius: 6, pad: 16 }, filled: { radius: 10, pad: 18 }, soft: { radius: 18, pad: 22 }, block: { radius: 0, pad: 16 } };

// An alternative theme starts from a ground and a type pairing of the directions, and sets that pairing's faces on the panel's type scale, with headings scaled as the pairing scales them.
const fromDirection = (ground: Direction['ground'], pairing: Direction['type']) => {
  const { display, body, mono, weight, tracking, scale } = pairings[pairing];
  return { colors: { ground }, type: { display, body, mono, weight, tracking, scale }, shapes: directionShapes };
};

/** One row per theme of the contract, so a new theme is a new row. */
export const themeLooks: { [T in Entry as T['name']]: ThemeLook<T> } = {
  catppuccin: {
    colors: {
      light: flavor(catppuccin.latte, '#ffffff', catppuccin.latte.mantle, '#ffffff'),
      dark: flavor(catppuccin.mocha, catppuccin.mocha.mantle, catppuccin.mocha.crust, catppuccin.mocha.crust),
    },
    syntax: { light: flavorSyntax(catppuccin.latte), dark: flavorSyntax(catppuccin.mocha) },
    type: { display: fonts.sans, body: fonts.sans, mono: fonts.mono, weight: 600, tracking: '-.01em', scale: 1 },
    shapes: {
      hairline: { radius: 0, pad: spacing[4] },
      bordered: { radius: radii.md, pad: spacing[4] },
      filled: { radius: radii.md, pad: spacing[4] },
      soft: { radius: radii.lg, pad: spacing[5] },
      block: { radius: 0, pad: spacing[4] },
    },
  },
  editorial: fromDirection('warm', 'literary'),
  technical: fromDirection('white', 'technical'),
  modern: fromDirection('tinted', 'modern'),
  bold: fromDirection('band', 'editorial'),
  elegant: fromDirection('white', 'elegant'),
};

/** The ground of a theme that takes its colors from a legacy direction's ground. */
export const themeGround = (name: Entry['name']) => {
  const { colors } = themeLooks[name];
  return 'ground' in colors ? colors.ground : undefined;
};
