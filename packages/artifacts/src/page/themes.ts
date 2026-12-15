import type { HighlightThemeToken } from '@tanstack/highlight/theme';
import { catppuccin, fonts, radii, spacing } from '@artifacts/palette';
import { catppuccinAccents, type pageThemes } from '@yargote/artifacts-contracts';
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
/** A theme's light and dark color sources, its fonts, the radius and padding of each of its shapes, and its syntax colors, which a theme without its own takes from its palette. */
export type ThemeLook<T extends Entry> = {
  colors: Record<'light' | 'dark', ThemeColors<T['accents'][number]>>;
  syntax?: Record<'light' | 'dark', SyntaxColors>;
  type: { display: Family; body: Family; mono: Family; weight: number; tracking: string };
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

/** One row per theme of the contract, so a new theme is a new row. */
export const themeLooks: { [T in Entry as T['name']]: ThemeLook<T> } = {
  catppuccin: {
    colors: {
      light: flavor(catppuccin.latte, '#ffffff', catppuccin.latte.mantle, '#ffffff'),
      dark: flavor(catppuccin.mocha, catppuccin.mocha.mantle, catppuccin.mocha.crust, catppuccin.mocha.crust),
    },
    syntax: { light: flavorSyntax(catppuccin.latte), dark: flavorSyntax(catppuccin.mocha) },
    type: { display: fonts.sans, body: fonts.sans, mono: fonts.mono, weight: 600, tracking: '-.01em' },
    shapes: {
      hairline: { radius: 0, pad: spacing[4] },
      bordered: { radius: radii.md, pad: spacing[4] },
      filled: { radius: radii.md, pad: spacing[4] },
      soft: { radius: radii.lg, pad: spacing[5] },
      block: { radius: 0, pad: spacing[4] },
    },
  },
};
