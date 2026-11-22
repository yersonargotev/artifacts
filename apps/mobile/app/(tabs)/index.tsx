import { Link } from 'expo-router';
import { FlatList, RefreshControl, StyleSheet, Text } from 'react-native';
import { artifacts } from '../../src/api.ts';
import { ScreenView } from '../../src/screen-view.tsx';
import { useRead } from '../../src/use-read.ts';

export default function Library() {
  const read = useRead(['artifacts.list', { limit: 25 }], () => artifacts.list({ limit: 25 }));
  return (
    <ScreenView read={read}>
      {(list) => (
        <FlatList
          data={list.items}
          keyExtractor={(item) => item.artifactId}
          refreshControl={<RefreshControl refreshing={read.screen.kind === 'loading'} onRefresh={() => void read.refresh()} />}
          ListEmptyComponent={<Text style={styles.row}>Todavía no tienes artefactos.</Text>}
          renderItem={({ item }) => (
            <Link href={{ pathname: '/artifact/[id]', params: { id: item.artifactId } }} style={styles.row}>{item.title}</Link>
          )}
        />
      )}
    </ScreenView>
  );
}

const styles = StyleSheet.create({
  row: { paddingHorizontal: 16, paddingVertical: 12, fontSize: 16 },
});
