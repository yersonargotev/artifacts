export const projectPalette = ['peach', 'teal', 'pink', 'sky', 'lavender', 'flamingo', 'sapphire', 'maroon'] as const;
export type ProjectTone = typeof projectPalette[number];
export type ColorScheme = 'dark' | 'light';

/** The panel's color tokens, which `apps/dashboard/src/styles/tokens.css` declares as custom properties of the same names in kebab case. */
export const colors = {
  dark: {
    bg: '#1e1e2e', bgChrome: '#181825', bgSunken: '#11111b', bgRaised: '#25263a', bgHover: '#2a2b3d',
    borderSubtle: '#2a2b3d', border: '#363849', borderStrong: '#585b70',
    text: '#cdd6f4', text2: '#a6adc8', text3: '#9399b2', accent: '#89b4fa', onAccent: '#11111b',
    ok: '#a6e3a1', warn: '#f9e2af', danger: '#f38ba8',
    peach: '#fab387', teal: '#94e2d5', pink: '#f5c2e7', sky: '#89dceb', lavender: '#b4befe', flamingo: '#f2cdcd', sapphire: '#74c7ec', maroon: '#eba0ac',
    scrim: '#11111bb3',
  },
  light: {
    bg: '#eff1f5', bgChrome: '#e6e9ef', bgSunken: '#dce0e8', bgRaised: '#ffffff', bgHover: '#e4e7ee',
    borderSubtle: '#dde0e8', border: '#ccd0da', borderStrong: '#9ca0b0',
    text: '#2e3048', text2: '#494c66', text3: '#54576f', accent: '#0042c7', onAccent: '#ffffff',
    ok: '#145e02', warn: '#724703', danger: '#af012c',
    peach: '#9b3902', teal: '#066368', pink: '#992a80', sky: '#045f86', lavender: '#404cbd', flamingo: '#97393d', sapphire: '#056271', maroon: '#b4022c',
    scrim: '#4c4f6966',
  },
} as const satisfies Record<ColorScheme, Record<string, string> & Record<ProjectTone, string>>;
export type Colors = (typeof colors)[ColorScheme];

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
