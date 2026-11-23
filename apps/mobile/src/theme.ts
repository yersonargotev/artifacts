import { colors, type Colors } from '@artifacts/palette';
import { useColorScheme } from 'react-native';

export function useTheme(): Colors {
  return colors[useColorScheme() === 'dark' ? 'dark' : 'light'];
}
