export const projectPalette = ['peach', 'teal', 'pink', 'sky', 'lavender', 'flamingo', 'sapphire', 'maroon'] as const;
export type ProjectTone = typeof projectPalette[number];
/** The panel's two themes, which the documents it shows take too. */
export const themes = ['dark', 'light'] as const;
export type Theme = typeof themes[number];

/** The panel's color tokens, which `apps/dashboard/src/styles/tokens.css` declares as custom properties of the same names in kebab case. */
export const colors = {
  dark: {
    bg: '#18181b', bgChrome: '#141416', bgSunken: '#0f0f11', bgRaised: '#1f1f23', bgHover: '#27272c',
    borderSubtle: '#232327', border: '#2e2e34', borderStrong: '#45454e',
    text: '#ececef', text2: '#a9a9b3', text3: '#9595a0', accent: '#8ab4f8', onAccent: '#0f0f11',
    ok: '#8fd19e', warn: '#e8c97a', danger: '#f28b9b',
    peach: '#dba27e', teal: '#84c5ba', pink: '#d3a4c8', sky: '#7fbdd0', lavender: '#a3a9e3', flamingo: '#d2b0b0', sapphire: '#8ab4f8', maroon: '#cf919a',
    scrim: '#000000a8',
  },
  light: {
    bg: '#eff1f5', bgChrome: '#e6e9ef', bgSunken: '#dce0e8', bgRaised: '#ffffff', bgHover: '#e4e7ee',
    borderSubtle: '#dde0e8', border: '#ccd0da', borderStrong: '#9ca0b0',
    text: '#2e3048', text2: '#494c66', text3: '#54576f', accent: '#0042c7', onAccent: '#ffffff',
    ok: '#145e02', warn: '#724703', danger: '#af012c',
    peach: '#9b3902', teal: '#066368', pink: '#992a80', sky: '#045f86', lavender: '#404cbd', flamingo: '#97393d', sapphire: '#056271', maroon: '#b4022c',
    scrim: '#4c4f6966',
  },
} as const satisfies Record<Theme, Record<string, string> & Record<ProjectTone, string>>;
export type Colors = (typeof colors)[Theme];

/** The official Catppuccin palettes from https://catppuccin.com/palette: Latte for light and Mocha for dark. */
export const catppuccin = {
  latte: {
    rosewater: '#dc8a78', flamingo: '#dd7878', pink: '#ea76cb', mauve: '#8839ef', red: '#d20f39', maroon: '#e64553', peach: '#fe640b',
    yellow: '#df8e1d', green: '#40a02b', teal: '#179299', sky: '#04a5e5', sapphire: '#209fb5', blue: '#1e66f5', lavender: '#7287fd',
    text: '#4c4f69', subtext1: '#5c5f77', subtext0: '#6c6f85', overlay2: '#7c7f93', overlay1: '#8c8fa1', overlay0: '#9ca0b0',
    surface2: '#acb0be', surface1: '#bcc0cc', surface0: '#ccd0da', base: '#eff1f5', mantle: '#e6e9ef', crust: '#dce0e8',
  },
  mocha: {
    rosewater: '#f5e0dc', flamingo: '#f2cdcd', pink: '#f5c2e7', mauve: '#cba6f7', red: '#f38ba8', maroon: '#eba0ac', peach: '#fab387',
    yellow: '#f9e2af', green: '#a6e3a1', teal: '#94e2d5', sky: '#89dceb', sapphire: '#74c7ec', blue: '#89b4fa', lavender: '#b4befe',
    text: '#cdd6f4', subtext1: '#bac2de', subtext0: '#a6adc8', overlay2: '#9399b2', overlay1: '#7f849c', overlay0: '#6c7086',
    surface2: '#585b70', surface1: '#45475a', surface0: '#313244', base: '#1e1e2e', mantle: '#181825', crust: '#11111b',
  },
} as const;

/** The panel's type scale in px, which tokens.css declares as --text-2xs to --text-2xl. */
export const typeScale = { '2xs': 11, xs: 12, sm: 13, md: 14, lg: 16, xl: 20, '2xl': 28 } as const;
/** The panel's corner radii in px, which tokens.css declares as --r-sm to --r-full. */
export const radii = { sm: 6, md: 8, lg: 12, full: 999 } as const;
/** The families the panel sets text and code in; tokens.css loads their variable cuts. */
export const fonts = { sans: 'Inter', mono: 'JetBrains Mono' } as const;
/** Spacing steps in px on a 4 px grid. */
export const spacing = { 1: 4, 2: 8, 3: 12, 4: 16, 5: 24, 6: 32 } as const;

const toneKey = (name: string) => name.toLowerCase();
const toneAt = (index: number): ProjectTone => projectPalette[index % projectPalette.length]!;

function hashIndex(name: string): number {
  let hash = 0x811c9dc5;
  for (const byte of new TextEncoder().encode(toneKey(name))) hash = Math.imul(hash ^ byte, 0x01000193) >>> 0;
  return hash % projectPalette.length;
}

/**
 * Walks `projects` in order and gives each its hashed tone unless an earlier project took it: while the palette has unused tones, the project
 * takes the next unused one, and after that only its previous neighbor's tone is avoided. A project keeps its color until an earlier one claims it.
 */
export function projectTones(projects: readonly { readonly name: string }[]): (name: string) => ProjectTone {
  const assigned = new Map<string, ProjectTone>();
  const used = new Set<ProjectTone>();
  let previous: ProjectTone | undefined;
  for (const { name } of projects) {
    let index = hashIndex(name);
    if (used.size < projectPalette.length) while (used.has(toneAt(index))) index++;
    else if (toneAt(index) === previous) index++;
    previous = toneAt(index);
    used.add(previous);
    assigned.set(toneKey(name), previous);
  }
  return (name) => assigned.get(toneKey(name)) ?? toneAt(hashIndex(name));
}
