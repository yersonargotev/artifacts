import type { ReactNode } from 'react';
import { ActivityIndicator, Button, StyleSheet, Text, View } from 'react-native';
import { cachedOf, unreachable } from './screen.ts';
import type { Read } from './use-read.ts';

const seenAt = (fetchedAt: number) => new Date(fetchedAt).toLocaleString('es');

export function ScreenView<T>({ read: { screen, refresh }, children }: { read: Read<T>; children: (data: T) => ReactNode }) {
  if (screen.kind === 'signed-out') return null;
  const shown = cachedOf(screen);
  if (!shown && screen.kind === 'failed') {
    return (
      <View style={styles.center}>
        <Text selectable style={styles.error}>{unreachable(screen.error) ? 'Sin conexión. Conéctate para cargar esta pantalla.' : `No se pudo cargar: ${screen.error.message}`}</Text>
        <Button title="Reintentar" onPress={() => void refresh()} />
      </View>
    );
  }
  if (!shown) return <View style={styles.center}><ActivityIndicator /></View>;
  const stale = `Muestra lo que viste el ${seenAt(shown.fetchedAt)}; puede estar desactualizado.`;
  const notice = screen.kind === 'offline' ? `Sin conexión. ${stale}` : screen.kind === 'failed' ? `No se pudo actualizar (${screen.error.message}). ${stale}` : undefined;
  return (
    <View style={styles.screen}>
      {notice && <Text accessibilityRole="alert" style={styles.stale}>{notice}</Text>}
      {children(shown.data)}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 24 },
  error: { color: '#b00020', textAlign: 'center' },
  stale: { backgroundColor: '#fff4ce', color: '#5c4400', paddingHorizontal: 16, paddingVertical: 10 },
});
