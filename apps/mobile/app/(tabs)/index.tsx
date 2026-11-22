import type { ArtifactSummary } from '@yargote/artifacts-contracts';
import { Link, router, useLocalSearchParams } from 'expo-router';
import { ActivityIndicator, Button, FlatList, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { artifacts } from '../../src/api.ts';
import { projectParam, publicationLabels, publicationState } from '../../src/library.ts';
import type { Tail } from '../../src/pages.ts';
import { cachedOf, unreachable } from '../../src/screen.ts';
import { ScreenView } from '../../src/screen-view.tsx';
import { usePages } from '../../src/use-pages.ts';
import { useRead } from '../../src/use-read.ts';

const limit = 25;

export default function Library() {
  const project = projectParam(useLocalSearchParams<{ project?: string }>().project);
  const query = project === undefined ? { limit } : { limit, project };
  const read = useRead(['artifacts.list', query], () => artifacts.list(query));
  const { pages, loadMore, retry } = usePages(cachedOf(read.screen)?.data, (cursor) => artifacts.list({ ...query, cursor }));
  return (
    <View style={styles.screen}>
      <ProjectFilter selected={project} />
      <ScreenView read={read}>
        {() => (
          <FlatList
            data={pages?.items}
            keyExtractor={(item) => item.artifactId}
            refreshControl={<RefreshControl refreshing={read.screen.kind === 'loading'} onRefresh={() => void read.refresh()} />}
            onEndReached={loadMore}
            onEndReachedThreshold={0.5}
            ListEmptyComponent={<Text style={styles.empty}>{project === undefined ? 'Todavía no tienes artefactos.' : `No tienes artefactos en ${project}.`}</Text>}
            ListFooterComponent={pages && <Footer tail={pages.tail} retry={retry} />}
            renderItem={({ item }) => <Row item={item} />}
          />
        )}
      </ScreenView>
    </View>
  );
}

function ProjectFilter({ selected }: { selected: string | undefined }) {
  const read = useRead(['artifacts.projects'], () => artifacts.projects());
  const names = cachedOf(read.screen)?.data.items.map((item) => item.name) ?? [];
  const current = selected?.toLocaleLowerCase();
  const options = selected === undefined || names.some((name) => name.toLocaleLowerCase() === current) ? names : [selected, ...names];
  const chip = (label: string, active: boolean, project: string | undefined) => (
    <Pressable key={label} accessibilityRole="button" accessibilityState={{ selected: active }} onPress={() => router.setParams({ project })} style={[styles.chip, active && styles.chipActive]}>
      <Text style={active ? styles.chipTextActive : styles.chipText}>{label}</Text>
    </Pressable>
  );
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.filter} contentContainerStyle={styles.filterContent} accessibilityLabel="Filtrar por proyecto">
      {chip('Todos los proyectos', selected === undefined, undefined)}
      {options.map((name) => chip(name, name.toLocaleLowerCase() === current, name))}
    </ScrollView>
  );
}

function Row({ item }: { item: ArtifactSummary }) {
  const state = publicationState(item);
  return (
    <Link href={{ pathname: '/artifact/[id]', params: { id: item.artifactId } }} asChild>
      <Pressable style={styles.row}>
        <Text style={styles.title} numberOfLines={2}>{item.title}</Text>
        <View style={styles.meta}>
          <Text style={styles.project} numberOfLines={1}>{item.project ?? 'Sin proyecto'}</Text>
          <Text style={[styles.state, styles[state]]}>{publicationLabels[state]}</Text>
        </View>
      </Pressable>
    </Link>
  );
}

function Footer({ tail, retry }: { tail: Tail; retry: () => void }) {
  if (tail.kind === 'loading') return <ActivityIndicator style={styles.footer} />;
  if (tail.kind !== 'failed') return null;
  return (
    <View style={styles.footer}>
      <Text style={styles.error}>{unreachable(tail.error) ? 'Sin conexión. No se pudieron cargar más artefactos.' : `No se pudieron cargar más artefactos: ${tail.error.message}`}</Text>
      <Button title="Reintentar" onPress={retry} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  filter: { flexGrow: 0, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#d0d0d0' },
  filterContent: { gap: 8, paddingHorizontal: 16, paddingVertical: 10 },
  chip: { borderRadius: 16, borderWidth: 1, borderColor: '#c4c4c4', paddingHorizontal: 12, paddingVertical: 6 },
  chipActive: { backgroundColor: '#1e66f5', borderColor: '#1e66f5' },
  chipText: { color: '#333' },
  chipTextActive: { color: '#fff', fontWeight: '600' },
  row: { gap: 4, paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#e0e0e0' },
  title: { fontSize: 16, fontWeight: '500' },
  meta: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  project: { flexShrink: 1, color: '#666', fontSize: 13 },
  state: { borderRadius: 8, overflow: 'hidden', paddingHorizontal: 6, paddingVertical: 2, fontSize: 12 },
  unpublished: { backgroundColor: '#eeeeee', color: '#555' },
  published: { backgroundColor: '#e3f4e1', color: '#1f6b1a' },
  pending: { backgroundColor: '#fff4ce', color: '#5c4400' },
  empty: { padding: 24, textAlign: 'center', color: '#666' },
  footer: { alignItems: 'center', gap: 8, padding: 16 },
  error: { color: '#b00020', textAlign: 'center' },
});
