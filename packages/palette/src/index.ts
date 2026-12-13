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
