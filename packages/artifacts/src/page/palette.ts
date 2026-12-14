import type { Direction } from '@yargote/artifacts-contracts';

export type PageTheme = 'light' | 'dark';
export type Palette = Readonly<Record<typeof paletteTokens[number], string>>;
type Oklch = { l: number; c: number; h: number };
type Ground = { page: Oklch; surface: Oklch; sunken: Oklch; line: Oklch; band?: Oklch };

export const paletteTokens = ['page', 'surface', 'sunken', 'line', 'line-strong', 'fg', 'muted', 'accent', 'accent-ink', 'accent-soft', 'on-accent', 'ok', 'ok-ink', 'ok-soft', 'warn', 'warn-ink', 'warn-soft', 'bad', 'bad-ink', 'bad-soft', 'neutral-soft', 'band', 'on-band', 'on-band-muted'] as const;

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

function luminance(value: string): number {
  const [red, green, blue] = [1, 3, 5].map((start) => {
    const channel = Number.parseInt(value.slice(start, start + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * red! + 0.7152 * green! + 0.0722 * blue!;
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

/**
 * The colors of a direction in one theme. Text (fg, muted and every ink) reaches 4.5:1 on page, surface and sunken, an ink also on its own soft, fg and muted on every soft, on-accent on accent-ink and on-band and on-band-muted on band.
 * neutral-soft is fg at 10% opacity, so it shows on whatever box it sits; fg and muted reach 4.5:1 on it over page, surface and sunken.
 * Marks that carry meaning (accent, ok, warn, bad and line-strong) reach 3:1 on page, surface and sunken. Line only separates and carries no meaning.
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
  const result: Palette = {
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
  palettes.set(key, result);
  return result;
}
