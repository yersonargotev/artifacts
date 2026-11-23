import * as WebBrowser from 'expo-web-browser';
import { FlatList, Pressable, RefreshControl, StyleSheet, Text } from 'react-native';
import { artifacts } from '../../src/api.ts';
import { ScreenView } from '../../src/screen-view.tsx';
import { useTheme } from '../../src/theme.ts';
import { useRead } from '../../src/use-read.ts';

export default function Shared() {
  const theme = useTheme();
  const read = useRead(['artifacts.listSharedWithMe'], () => artifacts.listSharedWithMe());
  return (
    <ScreenView read={read}>
      {(list) => (
        <FlatList
          data={list.items}
          keyExtractor={(item) => item.artifactId}
          contentContainerStyle={list.items.length ? undefined : styles.emptyContainer}
          refreshControl={<RefreshControl refreshing={read.screen.kind === 'loading'} onRefresh={() => void read.refresh()} tintColor={theme.text3} />}
          ListEmptyComponent={
            <Text style={[styles.empty, { color: theme.text2 }]}>
              Nadie ha compartido artefactos contigo todavía. Cuando alguien comparta uno con tu correo, recibirás una invitación por correo y el artefacto aparecerá aquí.
            </Text>
          }
          renderItem={({ item }) => (
            // An in-app browser tab, not a WebView, so the publication origin and sandbox keep isolating the artifact's HTML.
            <Pressable accessibilityRole="link" style={styles.row} onPress={() => void WebBrowser.openBrowserAsync(item.url)}>
              <Text style={[styles.title, { color: theme.text }]}>{item.title}</Text>
              <Text style={[styles.owner, { color: theme.text2 }]}>Compartido por {item.ownerName}</Text>
            </Pressable>
          )}
        />
      )}
    </ScreenView>
  );
}

const styles = StyleSheet.create({
  row: { paddingHorizontal: 16, paddingVertical: 12, gap: 2 },
  title: { fontSize: 16 },
  owner: { fontSize: 13 },
  emptyContainer: { flexGrow: 1, justifyContent: 'center' },
  empty: { padding: 24, fontSize: 15, textAlign: 'center' },
});
