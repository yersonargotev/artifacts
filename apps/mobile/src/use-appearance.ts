import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';
import { Appearance } from 'react-native';
import { createAppearanceStore, type AppearanceChoice } from './appearance.ts';

const store = createAppearanceStore({
  storage: AsyncStorage,
  apply: (choice) => Appearance.setColorScheme(choice === 'system' ? 'unspecified' : choice),
});

export const loadAppearance = store.load;
export const chooseAppearance = store.choose;

export function useAppearance(): AppearanceChoice {
  return useSyncExternalStore(store.subscribe, store.current);
}
