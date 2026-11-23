import type { ListSharesResult, RevisionSummary } from '@yargote/artifacts-client';
import * as WebBrowser from 'expo-web-browser';
import { ActivityIndicator, Button, FlatList, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { artifacts } from './api.ts';
import { historyPage, historyQuery, revisionMarks, type Detail } from './detail.ts';
import { publicationLabels, publicationState } from './library.ts';
import type { Tail } from './pages.ts';
import { PublishAction } from './publish-action.tsx';
import { cachedOf, unreachable } from './screen.ts';
import { ScreenView } from './screen-view.tsx';
import { SharesSection } from './shares-section.tsx';
import { useTheme } from './theme.ts';
import { usePages } from './use-pages.ts';
import { useRead, type Read } from './use-read.ts';

const shownAt = (iso: string) => new Date(iso).toLocaleString('es');

async function readDetail(artifactId: string): Promise<Detail> {
  const [artifact, history] = await Promise.all([artifacts.read({ artifactId, response: 'compact' }), artifacts.history(historyQuery(artifactId))]);
  return { artifact, history: historyPage(history) };
}

export function ArtifactDetail({ artifactId, onPublished }: { artifactId: string; onPublished?: () => void }) {
  const read = useRead(['artifact.detail', artifactId], () => readDetail(artifactId));
  const shares = useRead(['artifact.shares', artifactId], () => artifacts.listShares({ artifactId }));
  const refreshPublished = async () => {
    await read.refresh();
    onPublished?.();
  };
  const { pages, loadMore, retry } = usePages(cachedOf(read.screen)?.data.history, async (cursor) => historyPage(await artifacts.history(historyQuery(artifactId, cursor))));
  return (
    <ScreenView read={read}>
      {({ artifact }) => (
        <FlatList
          contentInsetAdjustmentBehavior="automatic"
          data={pages?.items}
          keyExtractor={(item) => item.id}
          refreshControl={<RefreshControl refreshing={read.screen.kind === 'loading'} onRefresh={() => void Promise.all([read.refresh(), shares.refresh()])} />}
          ListHeaderComponent={<Header artifact={artifact} refresh={refreshPublished} shares={shares} />}
          ListFooterComponent={pages && <Footer tail={pages.tail} loadMore={loadMore} retry={retry} />}
          renderItem={({ item }) => <RevisionRow revision={item} marks={revisionMarks(item.id, artifact)} />}
        />
      )}
    </ScreenView>
  );
}

function Header({ artifact, refresh, shares }: { artifact: Detail['artifact']; refresh: () => Promise<void>; shares: Read<ListSharesResult> }) {
  const theme = useTheme();
  const state = publicationState(artifact);
  const { publication } = artifact;
  return (
    <View>
      <View style={[styles.section, { borderBottomColor: theme.borderSubtle }]}>
        <Text selectable style={[styles.title, { color: theme.text }]}>{artifact.revision.metadata.title}</Text>
        <Field label="Proyecto" value={artifact.project ?? 'Sin proyecto'} />
        <Field label="Slug" value={artifact.slug ?? 'Sin slug'} />
        <Field label="Revisión más reciente" value={`Revisión ${artifact.revision.sequence} · ${shownAt(artifact.revision.createdAt)}`} />
      </View>
      <View style={[styles.section, { borderBottomColor: theme.borderSubtle }]}>
        <Text style={[styles.heading, { color: theme.text }]}>Publicación</Text>
        <Text style={[styles.state, styles[state]]}>{publicationLabels[state]}</Text>
        {publication && <Button title="Abrir publicación" onPress={() => void WebBrowser.openBrowserAsync(publication.url)} />}
        <PublishAction artifact={artifact} refresh={refresh} />
      </View>
      <SharesSection artifactId={artifact.artifactId} published={publication !== null} read={shares} />
      <Text style={[styles.heading, styles.historyHeading, { color: theme.text }]}>Historial de revisiones</Text>
    </View>
  );
}

function Field({ label, value }: { label: string; value: string }) {
  const theme = useTheme();
  return (
    <View style={styles.field}>
      <Text style={[styles.label, { color: theme.text2 }]}>{label}</Text>
      <Text selectable style={[styles.value, { color: theme.text }]}>{value}</Text>
    </View>
  );
}

function RevisionRow({ revision, marks }: { revision: RevisionSummary; marks: string[] }) {
  const theme = useTheme();
  return (
    <View style={[styles.row, { borderBottomColor: theme.borderSubtle }]}>
      <View style={styles.rowLine}>
        <Text style={[styles.sequence, { color: theme.text }]}>Revisión {revision.sequence}</Text>
        {marks.map((mark) => <Text key={mark} style={[styles.state, mark === 'Publicada' ? styles.published : styles.unpublished]}>{mark}</Text>)}
      </View>
      <Text style={[styles.date, { color: theme.text2 }]}>{shownAt(revision.createdAt)}</Text>
    </View>
  );
}

function Footer({ tail, loadMore, retry }: { tail: Tail; loadMore: () => void; retry: () => void }) {
  const theme = useTheme();
  if (tail.kind === 'more') return <View style={styles.footer}><Button title="Ver revisiones anteriores" onPress={loadMore} /></View>;
  if (tail.kind === 'loading') return <ActivityIndicator style={styles.footer} />;
  if (tail.kind === 'end') return null;
  return (
    <View style={styles.footer}>
      <Text style={[styles.error, { color: theme.danger }]}>{unreachable(tail.error) ? 'Sin conexión. No se pudieron cargar más revisiones.' : `No se pudieron cargar más revisiones: ${tail.error.message}`}</Text>
      <Button title="Reintentar" onPress={retry} />
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: 8, paddingHorizontal: 16, paddingVertical: 14, borderBottomWidth: StyleSheet.hairlineWidth },
  title: { fontSize: 20, fontWeight: '600' },
  field: { gap: 2 },
  label: { fontSize: 12 },
  value: { fontSize: 15 },
  heading: { fontSize: 15, fontWeight: '600' },
  historyHeading: { paddingHorizontal: 16, paddingTop: 16, paddingBottom: 4 },
  state: { alignSelf: 'flex-start', borderRadius: 8, overflow: 'hidden', paddingHorizontal: 6, paddingVertical: 2, fontSize: 12 },
  unpublished: { backgroundColor: '#eeeeee', color: '#555' },
  published: { backgroundColor: '#e3f4e1', color: '#1f6b1a' },
  pending: { backgroundColor: '#fff4ce', color: '#5c4400' },
  row: { gap: 2, paddingHorizontal: 16, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth },
  rowLine: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  sequence: { fontSize: 15, fontWeight: '500' },
  date: { fontSize: 13 },
  footer: { alignItems: 'center', gap: 8, padding: 16 },
  error: { textAlign: 'center' },
});
