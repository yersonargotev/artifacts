import type { ListSharesResult, RevisionSummary } from '@yargote/artifacts-client';
import { useLocalSearchParams } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { ActivityIndicator, Button, FlatList, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { artifacts } from '../../src/api.ts';
import { artifactParam, historyPage, historyQuery, revisionMarks, type Detail } from '../../src/detail.ts';
import { publicationLabels, publicationState } from '../../src/library.ts';
import type { Tail } from '../../src/pages.ts';
import { cachedOf, unreachable } from '../../src/screen.ts';
import { PublishAction } from '../../src/publish-action.tsx';
import { ScreenView } from '../../src/screen-view.tsx';
import { SharesSection } from '../../src/shares-section.tsx';
import { usePages } from '../../src/use-pages.ts';
import { useRead, type Read } from '../../src/use-read.ts';

const shownAt = (iso: string) => new Date(iso).toLocaleString('es');

async function readDetail(artifactId: string): Promise<Detail> {
  const [artifact, history] = await Promise.all([artifacts.read({ artifactId, response: 'compact' }), artifacts.history(historyQuery(artifactId))]);
  return { artifact, history: historyPage(history) };
}

export default function ArtifactDetail() {
  const artifactId = artifactParam(useLocalSearchParams<{ id: string }>().id);
  const read = useRead(['artifact.detail', artifactId], () => readDetail(artifactId));
  const shares = useRead(['artifact.shares', artifactId], () => artifacts.listShares({ artifactId }));
  const { pages, loadMore, retry } = usePages(cachedOf(read.screen)?.data.history, async (cursor) => historyPage(await artifacts.history(historyQuery(artifactId, cursor))));
  return (
    <ScreenView read={read}>
      {({ artifact }) => (
        <FlatList
          contentInsetAdjustmentBehavior="automatic"
          data={pages?.items}
          keyExtractor={(item) => item.id}
          refreshControl={<RefreshControl refreshing={read.screen.kind === 'loading'} onRefresh={() => void Promise.all([read.refresh(), shares.refresh()])} />}
          ListHeaderComponent={<Header artifact={artifact} refresh={read.refresh} shares={shares} />}
          ListFooterComponent={pages && <Footer tail={pages.tail} loadMore={loadMore} retry={retry} />}
          renderItem={({ item }) => <RevisionRow revision={item} marks={revisionMarks(item.id, artifact)} />}
        />
      )}
    </ScreenView>
  );
}

function Header({ artifact, refresh, shares }: { artifact: Detail['artifact']; refresh: () => Promise<void>; shares: Read<ListSharesResult> }) {
  const state = publicationState(artifact);
  const { publication } = artifact;
  return (
    <View>
      <View style={styles.section}>
        <Text selectable style={styles.title}>{artifact.revision.metadata.title}</Text>
        <Field label="Proyecto" value={artifact.project ?? 'Sin proyecto'} />
        <Field label="Slug" value={artifact.slug ?? 'Sin slug'} />
        <Field label="Revisión más reciente" value={`Revisión ${artifact.revision.sequence} · ${shownAt(artifact.revision.createdAt)}`} />
      </View>
      <View style={styles.section}>
        <Text style={styles.heading}>Publicación</Text>
        <Text style={[styles.state, styles[state]]}>{publicationLabels[state]}</Text>
        {publication && <Button title="Abrir publicación" onPress={() => void WebBrowser.openBrowserAsync(publication.url)} />}
        <PublishAction artifact={artifact} refresh={refresh} />
      </View>
      <SharesSection artifactId={artifact.artifactId} published={publication !== null} read={shares} />
      <Text style={[styles.heading, styles.historyHeading]}>Historial de revisiones</Text>
    </View>
  );
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <Text selectable style={styles.value}>{value}</Text>
    </View>
  );
}

function RevisionRow({ revision, marks }: { revision: RevisionSummary; marks: string[] }) {
  return (
    <View style={styles.row}>
      <View style={styles.rowLine}>
        <Text style={styles.sequence}>Revisión {revision.sequence}</Text>
        {marks.map((mark) => <Text key={mark} style={[styles.state, mark === 'Publicada' ? styles.published : styles.unpublished]}>{mark}</Text>)}
      </View>
      <Text style={styles.date}>{shownAt(revision.createdAt)}</Text>
    </View>
  );
}

function Footer({ tail, loadMore, retry }: { tail: Tail; loadMore: () => void; retry: () => void }) {
  if (tail.kind === 'more') return <View style={styles.footer}><Button title="Ver revisiones anteriores" onPress={loadMore} /></View>;
  if (tail.kind === 'loading') return <ActivityIndicator style={styles.footer} />;
  if (tail.kind === 'end') return null;
  return (
    <View style={styles.footer}>
      <Text style={styles.error}>{unreachable(tail.error) ? 'Sin conexión. No se pudieron cargar más revisiones.' : `No se pudieron cargar más revisiones: ${tail.error.message}`}</Text>
      <Button title="Reintentar" onPress={retry} />
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: 8, paddingHorizontal: 16, paddingVertical: 14, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#e0e0e0' },
  title: { fontSize: 20, fontWeight: '600' },
  field: { gap: 2 },
  label: { color: '#666', fontSize: 12 },
  value: { fontSize: 15 },
  heading: { fontSize: 15, fontWeight: '600' },
  historyHeading: { paddingHorizontal: 16, paddingTop: 16, paddingBottom: 4 },
  state: { alignSelf: 'flex-start', borderRadius: 8, overflow: 'hidden', paddingHorizontal: 6, paddingVertical: 2, fontSize: 12 },
  unpublished: { backgroundColor: '#eeeeee', color: '#555' },
  published: { backgroundColor: '#e3f4e1', color: '#1f6b1a' },
  pending: { backgroundColor: '#fff4ce', color: '#5c4400' },
  row: { gap: 2, paddingHorizontal: 16, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#e0e0e0' },
  rowLine: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  sequence: { fontSize: 15, fontWeight: '500' },
  date: { color: '#666', fontSize: 13 },
  footer: { alignItems: 'center', gap: 8, padding: 16 },
  error: { color: '#b00020', textAlign: 'center' },
});
