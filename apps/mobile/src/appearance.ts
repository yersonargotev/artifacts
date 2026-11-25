import type { KeyValueStorage } from './cache.ts';

export type AppearanceChoice = 'system' | 'light' | 'dark';

export const appearanceChoices: readonly { choice: AppearanceChoice; label: string }[] = [
  { choice: 'system', label: 'Sistema' },
  { choice: 'light', label: 'Claro' },
  { choice: 'dark', label: 'Oscuro' },
];

export function parseAppearance(stored: string | null): AppearanceChoice {
  return appearanceChoices.find(({ choice }) => choice === stored)?.choice ?? 'system';
}

// Outside the last-seen prefix, so the choice belongs to the device and survives sign-out.
const key = 'appearance';

export function createAppearanceStore({ storage, apply }: {
  storage: Pick<KeyValueStorage, 'getItem' | 'setItem'>;
  apply: (choice: AppearanceChoice) => void;
}) {
  let current: AppearanceChoice = 'system';
  const listeners = new Set<() => void>();

  const become = (choice: AppearanceChoice) => {
    current = choice;
    apply(choice);
    for (const listener of listeners) listener();
  };

  return {
    current: (): AppearanceChoice => current,
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    async load(): Promise<void> {
      become(parseAppearance(await storage.getItem(key)));
    },
    async choose(choice: AppearanceChoice): Promise<void> {
      become(choice);
      await storage.setItem(key, choice);
    },
  };
}
