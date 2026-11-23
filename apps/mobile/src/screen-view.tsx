import type { ReactNode } from 'react';
import { ActivityIndicator, Button, StyleSheet, Text, View } from 'react-native';
import { cachedOf, staleNotice, unreachable } from './screen.ts';
import { useTheme } from './theme.ts';
import type { Read } from './use-read.ts';

export function ScreenView<T>({ read: { screen, refresh }, children }: { read: Read<T>; children: (data: T) => ReactNode }) {
  const theme = useTheme();
  if (screen.kind === 'signed-out') return null;
  const shown = cachedOf(screen);
  if (!shown && screen.kind === 'failed') {
    return (
      <View style={styles.center}>
        <Text selectable style={[styles.error, { color: theme.danger }]}>{unreachable(screen.error) ? 'Sin conexión. Conéctate para cargar esta pantalla.' : `No se pudo cargar: ${screen.error.message}`}</Text>
        <Button title="Reintentar" color={theme.accent} onPress={() => void refresh()} />
      </View>
    );
  }
  if (!shown) return <View style={styles.center}><ActivityIndicator color={theme.text3} /></View>;
  const notice = staleNotice(screen);
  return (
    <View style={styles.screen}>
      {notice && <Text accessibilityRole="alert" style={[styles.stale, { backgroundColor: `${theme.warn}1f`, color: theme.warn }]}>{notice}</Text>}
      {children(shown.data)}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 24 },
  error: { textAlign: 'center' },
  stale: { paddingHorizontal: 16, paddingVertical: 10, fontSize: 13 },
});
