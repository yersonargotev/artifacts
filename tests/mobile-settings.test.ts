import assert from 'node:assert/strict';
import { test } from 'node:test';
import { initials } from '../apps/mobile/src/account.ts';
import { appearanceChoices, createAppearanceStore, parseAppearance, type AppearanceChoice } from '../apps/mobile/src/appearance.ts';
import { createLastSeenCache, type KeyValueStorage } from '../apps/mobile/src/cache.ts';

function memoryStorage(): KeyValueStorage {
  const items = new Map<string, string>();
  return {
    getItem: async (key) => items.get(key) ?? null,
    setItem: async (key, value) => { items.set(key, value); },
    getAllKeys: async () => [...items.keys()],
    multiRemove: async (keys) => { for (const key of keys) items.delete(key); },
  };
}

function appearance(storage: KeyValueStorage) {
  const applied: AppearanceChoice[] = [];
  return { applied, store: createAppearanceStore({ storage, apply: (choice) => applied.push(choice) }) };
}

test('the appearance offers Sistema, Claro and Oscuro, and anything unknown or missing reads as Sistema', () => {
  assert.deepEqual(appearanceChoices.map(({ label }) => label), ['Sistema', 'Claro', 'Oscuro']);
  assert.equal(parseAppearance(null), 'system');
  assert.equal(parseAppearance('sepia'), 'system');
  assert.equal(parseAppearance('dark'), 'dark');
});

test('a first launch applies the system appearance', async () => {
  const { store, applied } = appearance(memoryStorage());
  await store.load();
  assert.equal(store.current(), 'system');
  assert.deepEqual(applied, ['system']);
});

test('a chosen appearance applies at once, tells subscribers, and survives a relaunch and a sign-out', async () => {
  const storage = memoryStorage();
  const first = appearance(storage);
  await first.store.load();
  let notified = 0;
  first.store.subscribe(() => { notified += 1; });
  await first.store.choose('dark');
  assert.equal(first.store.current(), 'dark');
  assert.equal(first.applied.at(-1), 'dark');
  assert.equal(notified, 1);
  await createLastSeenCache(storage).clear();
  const relaunched = appearance(storage);
  await relaunched.store.load();
  assert.equal(relaunched.store.current(), 'dark');
  assert.deepEqual(relaunched.applied, ['dark']);
});

test('the avatar shows the first letters of up to two words of the name', () => {
  assert.equal(initials('Test owner'), 'TO');
  assert.equal(initials('  maría josé pérez '), 'MJ');
  assert.equal(initials('Ana'), 'A');
  assert.equal(initials('   '), '');
});
