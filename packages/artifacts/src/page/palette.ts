import type { Direction, Theme } from '@yargote/artifacts-contracts';
import { pageChartSeriesLimit } from '@yargote/artifacts-contracts/page';
import { themeLooks, type ThemeColors } from './themes.ts';

export type PageTheme = 'light' | 'dark';
export type Palette = Readonly<Record<typeof paletteTokens[number] | typeof solidTokens[number], string>>;
type Oklch = { l: number; c: number; h: number };
type Ground = { page: Oklch; surface: Oklch; sunken: Oklch; line: Oklch; band?: Oklch };

export const paletteTokens = ['page', 'surface', 'sunken', 'line', 'line-strong', 'fg', 'muted', 'accent', 'accent-ink', 'accent-soft', 'on-accent', 'ok', 'ok-ink', 'ok-soft', 'warn', 'warn-ink', 'warn-soft', 'bad', 'bad-ink', 'bad-soft', 'neutral-soft', 'band', 'on-band', 'on-band-muted'] as const;

/** The fill of a solid component in each tone and the text on it. In light they are the tone's ink under the page color, which the tokens above already give, so only dark sets them. */
export const solidTokens = ['accent-solid', 'ok-solid', 'warn-solid', 'bad-solid', 'neutral-solid', 'on-solid'] as const;

const accentHues: Record<Direction['accent'], number> = { blue: 258, indigo: 278, violet: 302, magenta: 348, copper: 48, olive: 112, teal: 188, cyan: 218, ink: 258 };
const statusHues = { ok: 148, warn: 72, bad: 26 } as const;
const color = (l: number, c: number, h: number): Oklch => ({ l, c, h });

// Each ground gives the backgrounds and the hue that tints the text. A tint of hue `h` follows the accent, so an ink accent leaves it gray.
const grounds: Record<Direction['ground'], (h: number, tint: number) => Record<PageTheme, Ground & { hue: number }>> = {
  white: (h, tint) => ({
    light: { hue: h, page: color(1, 0, 0), surface: color(1, 0, 0), sunken: color(0.966, 0.004 * tint, h), line: color(0.9, 0.006 * tint, h) },
    dark: { hue: h, page: color(0.175, 0, 0), surface: color(0.215, 0, 0), sunken: color(0.15, 0, 0), line: color(0.31, 0, 0) },
  }),
  cool: () => ({
    light: { hue: 255, page: color(0.972, 0.008, 255), surface: color(0.997, 0.002, 255), sunken: color(0.945, 0.012, 255), line: color(0.89, 0.014, 255) },
    dark: { hue: 262, page: color(0.19, 0.018, 262), surface: color(0.23, 0.02, 262), sunken: color(0.16, 0.016, 262), line: color(0.32, 0.022, 262) },
  }),
  warm: () => ({
    light: { hue: 80, page: color(0.972, 0.014, 85), surface: color(0.99, 0.008, 85), sunken: color(0.945, 0.018, 85), line: color(0.885, 0.022, 80) },
    dark: { hue: 70, page: color(0.19, 0.012, 70), surface: color(0.23, 0.014, 70), sunken: color(0.16, 0.01, 70), line: color(0.32, 0.016, 70) },
  }),
  tinted: (h, tint) => ({
    light: { hue: h, page: color(0.962, 0.024 * tint, h), surface: color(0.988, 0.01 * tint, h), sunken: color(0.932, 0.032 * tint, h), line: color(0.875, 0.038 * tint, h) },
    dark: { hue: h, page: color(0.19, 0.03 * tint, h), surface: color(0.235, 0.035 * tint, h), sunken: color(0.16, 0.025 * tint, h), line: color(0.33, 0.04 * tint, h) },
  }),
  band: (h, tint) => ({
    light: { hue: h, page: color(0.985, 0.004 * tint, h), surface: color(1, 0, 0), sunken: color(0.955, 0.008 * tint, h), line: color(0.9, 0.01 * tint, h), band: color(0.34, 0.12 * tint, h) },
    dark: { hue: h, page: color(0.17, 0.004 * tint, h), surface: color(0.21, 0.006 * tint, h), sunken: color(0.145, 0.004 * tint, h), line: color(0.3, 0.008 * tint, h), band: color(0.3, 0.07 * tint, h) },
  }),
};

const radians = Math.PI / 180;

function linearRgb({ l, c, h }: Oklch): [number, number, number] {
  const a = c * Math.cos(h * radians);
  const b = c * Math.sin(h * radians);
  const long = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const medium = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const short = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * long - 3.3077115913 * medium + 0.2309699292 * short,
    -1.2684380046 * long + 2.6097574011 * medium - 0.3413193965 * short,
    -0.0041960863 * long - 0.7034186147 * medium + 1.707614701 * short,
  ];
}

const inGamut = (rgb: number[]) => rgb.every((value) => value >= -1e-4 && value <= 1 + 1e-4);

// A color outside sRGB loses chroma until it fits, which keeps its lightness and hue.
function hex(oklch: Oklch): string {
  let chroma = oklch.c;
  if (!inGamut(linearRgb(oklch))) {
    let low = 0;
    for (let step = 0; step < 16; step++) {
      const middle = (low + chroma) / 2;
      if (inGamut(linearRgb({ ...oklch, c: middle }))) low = middle;
      else chroma = middle;
    }
    chroma = low;
  }
  return `#${linearRgb({ ...oklch, c: chroma }).map((value) => {
    const linear = Math.min(1, Math.max(0, value));
    const encoded = linear <= 0.0031308 ? 12.92 * linear : 1.055 * linear ** (1 / 2.4) - 0.055;
    return Math.round(encoded * 255).toString(16).padStart(2, '0');
  }).join('')}`;
}

const linearChannels = (value: string) => [1, 3, 5].map((start) => {
  const channel = Number.parseInt(value.slice(start, start + 2), 16) / 255;
  return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
}) as [number, number, number];

function luminance(value: string): number {
  const [red, green, blue] = linearChannels(value);
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

function oklch(value: string): Oklch {
  const [red, green, blue] = linearChannels(value);
  const long = Math.cbrt(0.4122214708 * red + 0.5363325363 * green + 0.0514459929 * blue);
  const medium = Math.cbrt(0.2119034982 * red + 0.6806995451 * green + 0.1073969566 * blue);
  const short = Math.cbrt(0.0883024619 * red + 0.2817188376 * green + 0.6299787005 * blue);
  const a = 1.9779984951 * long - 2.428592205 * medium + 0.4505937099 * short;
  const b = 0.0259040371 * long + 0.7827717662 * medium - 0.808675766 * short;
  return { l: 0.2104542553 * long + 0.793617785 * medium - 0.0040720468 * short, c: Math.hypot(a, b), h: ((Math.atan2(b, a) / radians) + 360) % 360 };
}

/** A translucent #rrggbbaa color laid over an opaque #rrggbb one, as the browser paints it. */
export function composite(top: string, bottom: string): string {
  const alpha = Number.parseInt(top.slice(7, 9), 16) / 255;
  return `#${[1, 3, 5].map((start) => {
    const [over, under] = [top, bottom].map((value) => Number.parseInt(value.slice(start, start + 2), 16));
    return Math.round(over! * alpha + under! * (1 - alpha)).toString(16).padStart(2, '0');
  }).join('')}`;
}

/** The WCAG 2 contrast ratio of two hex colors. */
export function contrast(first: string, second: string): number {
  const [lighter, darker] = [luminance(first), luminance(second)].sort((left, right) => right - left);
  return (lighter! + 0.05) / (darker! + 0.05);
}

// Moves the lightness away from the backgrounds, in steps measured on the rounded hex, until the color reaches the ratio against every one of them.
function fit(start: Oklch, backgrounds: readonly string[], ratio: number): string {
  const step = luminance(backgrounds[0]!) > 0.18 ? -0.005 : 0.005;
  for (let l = start.l; l >= 0 && l <= 1; l += step) {
    const candidate = hex({ ...start, l });
    if (backgrounds.every((background) => contrast(candidate, background) >= ratio)) return candidate;
  }
  return step < 0 ? '#000000' : '#ffffff';
}

const palettes = new Map<string, Palette>();

// A solid fill in dark is the tone's mark darkened, keeping its hue and chroma, until fg reaches 4.5:1 on it, so it reads as a strong fill that stays dark.
function solids(colors: Omit<Palette, typeof solidTokens[number]>, appearance: PageTheme): Pick<Palette, typeof solidTokens[number]> {
  if (appearance === 'light') return { 'accent-solid': colors['accent-ink'], 'ok-solid': colors['ok-ink'], 'warn-solid': colors['warn-ink'], 'bad-solid': colors['bad-ink'], 'neutral-solid': colors.fg, 'on-solid': colors.page };
  const fill = (mark: string) => fit(oklch(mark), [colors.fg], 4.5);
  return { 'accent-solid': fill(colors.accent), 'ok-solid': fill(colors.ok), 'warn-solid': fill(colors.warn), 'bad-solid': fill(colors.bad), 'neutral-solid': fill(colors['line-strong']), 'on-solid': colors.fg };
}

/**
 * The colors of a direction in one theme. Text (fg, muted and every ink) reaches 4.5:1 on page, surface and sunken, an ink also on its own soft, fg and muted on every soft, on-accent on accent-ink and on-band and on-band-muted on band.
 * neutral-soft is fg at 10% opacity, so it shows on whatever box it sits; fg and muted reach 4.5:1 on it over page, surface and sunken.
 * Marks that carry meaning (accent, ok, warn, bad and line-strong) reach 3:1 on page, surface and sunken. Line only separates and carries no meaning.
 * on-solid reaches 4.5:1 on every solid fill.
 */
export function palette({ ground, accent }: Pick<Direction, 'ground' | 'accent'>, theme: PageTheme): Palette {
  const key = `${ground}/${accent}/${theme}`;
  const known = palettes.get(key);
  if (known) return known;
  const ink = accent === 'ink';
  const h = accentHues[accent];
  const light = theme === 'light';
  const base = grounds[ground](h, ink ? 0 : 1)[theme];
  const [page, surface, sunken, line] = [base.page, base.surface, base.sunken, base.line].map(hex) as [string, string, string, string];
  const backgrounds = [page, surface, sunken];
  const soft = (hue: number, chroma: number) => hex(light ? color(0.945, chroma * 0.25, hue) : color(0.3, chroma * 0.4, hue));
  const accentChroma = ink ? 0 : 0.16;
  const softs = {
    accent: soft(h, accentChroma),
    ok: soft(statusHues.ok, 0.15),
    warn: soft(statusHues.warn, 0.15),
    bad: soft(statusHues.bad, 0.17),
  };
  const text = [...backgrounds, ...Object.values(softs)];
  const fg = fit(color(light ? 0.24 : 0.93, 0.012, base.hue), text, 4.5);
  const neutralSoft = `${fg}1a`;
  const neutral = backgrounds.map((background) => composite(neutralSoft, background));
  const mark = (hue: number, chroma: number) => fit(color(light ? 0.6 : 0.72, chroma, hue), backgrounds, 3);
  const inkOn = (hue: number, chroma: number, own: string) => fit(color(light ? 0.5 : 0.8, light ? chroma : chroma * 0.8, hue), [...backgrounds, own], 4.5);
  const accentInk = ink ? fg : inkOn(h, accentChroma, softs.accent);
  const band = base.band ? hex(base.band) : page;
  const tokens = {
    page,
    surface,
    sunken,
    line,
    'line-strong': fit(color(light ? 0.62 : 0.55, 0.012, base.hue), backgrounds, 3),
    fg,
    muted: fit(color(light ? 0.48 : 0.76, 0.018, base.hue), [...text, ...neutral], 4.5),
    accent: ink ? fg : mark(h, accentChroma),
    'accent-ink': accentInk,
    'accent-soft': softs.accent,
    'on-accent': fit(light ? color(1, 0, 0) : color(0.16, 0.01, h), [accentInk], 4.5),
    ok: mark(statusHues.ok, 0.15),
    'ok-ink': inkOn(statusHues.ok, 0.15, softs.ok),
    'ok-soft': softs.ok,
    warn: mark(statusHues.warn, 0.15),
    'warn-ink': inkOn(statusHues.warn, 0.15, softs.warn),
    'warn-soft': softs.warn,
    bad: mark(statusHues.bad, 0.17),
    'bad-ink': inkOn(statusHues.bad, 0.17, softs.bad),
    'bad-soft': softs.bad,
    'neutral-soft': neutralSoft,
    band,
    'on-band': base.band ? fit(color(0.98, 0.01, h), [band], 4.5) : fg,
    'on-band-muted': base.band ? fit(color(0.86, 0.03 * (ink ? 0 : 1), h), [band], 4.5) : fg,
  };
  const result: Palette = { ...tokens, ...solids(tokens, theme) };
  palettes.set(key, result);
  return result;
}

// A theme color that already reaches the ratio stays exactly as its theme defines it.
export const fitHex = (value: string, backgrounds: readonly string[], ratio: number) => backgrounds.every((background) => contrast(value, background) >= ratio) ? value : fit(oklch(value), backgrounds, ratio);

/**
 * The colors of a theme with one of its accents in one appearance, as the same tokens a direction sets and with the same contrast guarantees.
 * Each token starts from the theme's color and moves away from the backgrounds only as far as its ratio needs. A soft is its color at a low opacity over page.
 * A theme that starts from a direction's ground takes the palette that direction derives from that ground and the accent.
 */
export function themePalette(name: Theme['name'], accent: NonNullable<Theme['accent']>, appearance: PageTheme): Palette {
  const { colors } = themeLooks[name];
  if ('ground' in colors) return palette({ ground: colors.ground, accent: accent as Direction['accent'] }, appearance);
  const key = `${name}/${accent}/${appearance}`;
  const known = palettes.get(key);
  if (known) return known;
  const source: ThemeColors<string> = colors[appearance];
  const { page, surface, sunken, line } = source;
  const backgrounds = [page, surface, sunken];
  const soft = (value: string) => composite(`${value}${appearance === 'light' ? '26' : '33'}`, page);
  const softs = { accent: soft(source.accents[accent]), ok: soft(source.ok), warn: soft(source.warn), bad: soft(source.bad) };
  const text = [...backgrounds, ...Object.values(softs)];
  const fg = fitHex(source.text, text, 4.5);
  const neutralSoft = `${fg}1a`;
  const neutral = backgrounds.map((background) => composite(neutralSoft, background));
  const mark = (value: string) => fitHex(value, backgrounds, 3);
  const inkOn = (value: string, own: string) => fitHex(value, [...backgrounds, own], 4.5);
  const accentInk = inkOn(source.accents[accent], softs.accent);
  const tokens = {
    page,
    surface,
    sunken,
    line,
    'line-strong': mark(source.lineStrong),
    fg,
    muted: fitHex(source.muted, [...text, ...neutral], 4.5),
    accent: mark(source.accents[accent]),
    'accent-ink': accentInk,
    'accent-soft': softs.accent,
    'on-accent': fitHex(source.onAccent, [accentInk], 4.5),
    ok: mark(source.ok),
    'ok-ink': inkOn(source.ok, softs.ok),
    'ok-soft': softs.ok,
    warn: mark(source.warn),
    'warn-ink': inkOn(source.warn, softs.warn),
    'warn-soft': softs.warn,
    bad: mark(source.bad),
    'bad-ink': inkOn(source.bad, softs.bad),
    'bad-soft': softs.bad,
    'neutral-soft': neutralSoft,
    band: page,
    'on-band': fg,
    'on-band-muted': fg,
  };
  const result: Palette = { ...tokens, ...solids(tokens, appearance) };
  palettes.set(key, result);
  return result;
}

// The chart series after the accent follow the Catppuccin chart series, blue, peach, teal, mauve and yellow, and then pink, green, sky and red: by name in a theme with its own colors, and by hue in a theme or direction that derives them, which also tries lime.
const seriesNames = ['blue', 'peach', 'teal', 'mauve', 'yellow', 'pink', 'green', 'sky', 'red'];
const seriesHues = [258, 48, 188, 302, 72, 348, 148, 218, 26, 100];
// The distance of two colors in OKLab, where 0.1 separates two series a reader tells apart at a glance, even as small legend swatches.
const distance = (first: string, second: string) => {
  const [a, b] = [oklch(first), oklch(second)].map(({ l, c, h }) => [l, c * Math.cos(h * radians), c * Math.sin(h * radians)] as const);
  return Math.hypot(a![0] - b![0], a![1] - b![1], a![2] - b![2]);
};
/** The OKLab distance every pair of a look's series colors keeps. Catppuccin Mocha's pastels with the flamingo accent allow no more than 0.09, so 0.1 is the aim and 0.09 the floor. */
export const seriesGap = { aim: 0.1, floor: 0.09 } as const;

/**
 * The colors of a chart's series: the accent first, then the first five candidates, in order, that stand at least seriesGap.aim apart from each other and from the accent, or else seriesGap.floor apart.
 * Each candidate is a mark fitted to 3:1 on page, surface and sunken before it is compared. The search tries the next candidate whenever a choice leaves too few that stand apart.
 */
function seriesColors(colors: Palette, candidates: readonly string[]): string[] {
  const fitted = [...new Set(candidates.map((value) => fitHex(value, [colors.page, colors.surface, colors.sunken], 3)))];
  const pick = (taken: readonly string[], from: number, gap: number): readonly string[] | undefined => {
    if (taken.length === pageChartSeriesLimit) return taken;
    for (let index = from; index < fitted.length; index++) {
      const candidate = fitted[index]!;
      const found = taken.every((color) => distance(color, candidate) >= gap) ? pick([...taken, candidate], index + 1, gap) : undefined;
      if (found) return found;
    }
    return undefined;
  };
  const found = pick([colors.accent], 0, seriesGap.aim) ?? pick([colors.accent], 0, seriesGap.floor);
  if (!found) throw new Error(`No ${pageChartSeriesLimit} series colors stand ${seriesGap.floor} apart for the accent ${colors.accent}`);
  return [...found];
}

/** The chart series colors of a direction in one theme. */
export const directionSeries = (direction: Pick<Direction, 'ground' | 'accent'>, theme: PageTheme) =>
  seriesColors(palette(direction, theme), seriesHues.map((hue) => hex(color(theme === 'light' ? 0.6 : 0.72, 0.15, hue))));

/** The chart series colors of a theme with one of its accents in one appearance. */
export function themeSeries(name: Theme['name'], accent: NonNullable<Theme['accent']>, appearance: PageTheme): string[] {
  const { colors } = themeLooks[name];
  if ('ground' in colors) return directionSeries({ ground: colors.ground, accent: accent as Direction['accent'] }, appearance);
  const accents: Readonly<Record<string, string>> = colors[appearance].accents;
  return seriesColors(themePalette(name, accent, appearance), seriesNames.filter((series) => Object.hasOwn(accents, series)).map((series) => accents[series]!));
}
