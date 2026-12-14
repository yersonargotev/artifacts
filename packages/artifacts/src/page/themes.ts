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
/** A theme's light and dark color sources, its fonts, and the radius and padding of each of its shapes. */
export type ThemeLook<T extends Entry> = {
  colors: Record<'light' | 'dark', ThemeColors<T['accents'][number]>>;
  type: { display: Family; body: Family; mono: Family; weight: number; tracking: string };
  shapes: Record<T['shapes'][number], { radius: number; pad: number }>;
};

const flavor = (colors: Flavor, surface: string, sunken: string, onAccent: string): ThemeColors<typeof catppuccinAccents[number]> => ({
  page: colors.base, surface, sunken, line: colors.surface0, lineStrong: colors.overlay0, text: colors.text, muted: colors.subtext0, onAccent,
  accents: Object.fromEntries(catppuccinAccents.map((accent) => [accent, colors[accent]])) as Record<typeof catppuccinAccents[number], string>,
  ok: colors.green, warn: colors.yellow, bad: colors.red,
});

/** One row per theme of the contract, so a new theme is a new row. */
export const themeLooks: { [T in Entry as T['name']]: ThemeLook<T> } = {
  catppuccin: {
    colors: {
      light: flavor(catppuccin.latte, '#ffffff', catppuccin.latte.mantle, '#ffffff'),
      dark: flavor(catppuccin.mocha, catppuccin.mocha.mantle, catppuccin.mocha.crust, catppuccin.mocha.crust),
    },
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
