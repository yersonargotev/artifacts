import { colors, type Colors } from '@artifacts/palette';
import { useColorScheme } from 'react-native';
import type { PublicationState } from './library.ts';

export function useTheme(): Colors {
  return colors[useColorScheme() === 'dark' ? 'dark' : 'light'];
}

export const stateColor = (theme: Colors, state: PublicationState) => (state === 'published' ? theme.ok : state === 'pending' ? theme.warn : theme.text3);
