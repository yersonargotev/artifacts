import type { ProjectTone } from '@artifacts/palette';
import { randomUUID } from 'expo-crypto';
import { StatusBar } from 'expo-status-bar';
import * as WebBrowser from 'expo-web-browser';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { ActivityIndicator, Alert, FlatList, KeyboardAvoidingView, LayoutAnimation, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { artifacts } from './api.ts';
import { ArtifactDetail } from './artifact-detail.tsx';
import { DocumentView, type ChromeControl } from './document-view.tsx';
import { publicationState } from './library.ts';
import { StateLabel } from './list-row.tsx';
import type { Page, Tail } from './pages.ts';
import { publishIntent, type Publish, type PublishEvent } from './publish.ts';
import { usePublish } from './use-publish.ts';
import { positionText, previewOf, publishableOf, readerPages, sharedPreviewOf, wantsMore, type Publishable, type ReaderRow, type SharedItem } from './reader.ts';
import { moreArtifactsFailure, relativeTime, type LibraryItem } from './reading-list.ts';
import { failure, staleNotice } from './screen.ts';
import { endSession } from './session.ts';
import { SharesSection } from './shares-section.tsx';
import { useTheme } from './theme.ts';
import { usePages } from './use-pages.ts';
import { useRead } from './use-read.ts';

/** Taken from the list when the reader opens and never replaced while it stays open. */
export type ReaderList = { rows: Page<ReaderRow>; total: number; fetchPage: (cursor: string) => Promise<Page<ReaderRow>> };

const animate = () => LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);

export function Reader({ list, start, tone, onChanged, onClose }: { list: ReaderList; start: number; tone?: (project: string) => ProjectTone; onChanged: () => void; onClose: () => void }) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const [index, setIndex] = useState(start);
  const [chromeShown, setChromeShown] = useState(true);
  const [fullscreen, setFullscreen] = useState(false);
  const [reread, setReread] = useState<Record<string, Publishable>>({});
  const { total } = list;
  const { pages: loaded, loadMore, retry } = usePages(list.rows, list.fetchPage);
  const { items, tail } = loaded!;
  const pages = readerPages(items, tail);
  // An empty next page removes the tail page the reader may be on.
  const current = Math.min(index, pages.length - 1);

  useEffect(() => { if (wantsMore(index, items.length, tail)) loadMore(); }, [index, items.length, tail, loadMore]);

  const show = (shown: boolean) => { animate(); setChromeShown(shown); };
  const chrome: ChromeControl = { shown: chromeShown, locked: fullscreen, show };
  const settle = (at: number) => {
    if (at === index) return;
    setIndex(at);
    if (!fullscreen && !chromeShown) show(true);
  };
  const toggleFullscreen = () => { animate(); setFullscreen(!fullscreen); setChromeShown(fullscreen); };

  const refresh = useCallback(async (artifactId: string) => {
    try {
      const artifact = await artifacts.read({ artifactId, response: 'compact' });
      setReread((previous) => ({ ...previous, [artifactId]: artifact }));
    } catch (error) {
      // The row's facts stay on screen.
      const outcome = failure(error);
      if (outcome.kind === 'unauthorized') await endSession(outcome.notice);
    }
  }, []);

  return (
    <View style={[styles.fill, { backgroundColor: theme.bg }]} onAccessibilityEscape={onClose}>
      <StatusBar hidden={fullscreen} />
      <FlatList
        data={pages}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        initialScrollIndex={start}
        getItemLayout={(_, at) => ({ length: width, offset: width * at, index: at })}
        windowSize={3}
        keyExtractor={(page) => (page.kind === 'artifact' ? page.row.item.artifactId : 'tail')}
        extraData={{ index, chromeShown, fullscreen, reread, total }}
        onMomentumScrollEnd={(event) => settle(Math.round(event.nativeEvent.contentOffset.x / width))}
        renderItem={({ item: page, index: at }) => {
          const frame = { position: positionText(at, total, items.length), current: at === current, chrome, onClose, onFullscreen: toggleFullscreen };
          return (
            <View style={[styles.page, { width }]} accessibilityElementsHidden={at !== current} importantForAccessibility={at === current ? 'auto' : 'no-hide-descendants'}>
              {page.kind === 'tail' ? (
                <TailPage tail={page.tail} position={frame.position} onClose={onClose} retry={retry} />
              ) : page.row.access === 'owner' ? (
                <OwnedPage {...frame} item={page.row.item} publishable={reread[page.row.item.artifactId] ?? publishableOf(page.row.item)} tone={tone} onChanged={onChanged} refresh={refresh} />
              ) : (
                <SharedPage {...frame} item={page.row.item} />
              )}
            </View>
          );
        }}
      />
      {fullscreen && (
        <Pressable accessibilityRole="button" onPress={toggleFullscreen} style={[styles.exit, { bottom: insets.bottom + 12, backgroundColor: theme.bgRaised, borderColor: theme.border }]}>
          <Text style={[styles.small, { color: theme.text }]}>Salir de pantalla completa</Text>
        </Pressable>
      )}
    </View>
  );
}

type Tool = { label: string; short?: string; icon: string; run: () => void; disabled?: boolean };
type FrameProps = { position: string; current: boolean; chrome: ChromeControl; onClose: () => void; onFullscreen: () => void };

const fullscreenTool = (run: () => void): Tool => ({ label: 'Pantalla completa', short: 'Pantalla', icon: '⤢', run });
const publicationTool = (url: string): Tool => ({ label: 'Abrir publicación', short: 'Publicación', icon: '◎', run: () => void WebBrowser.openBrowserAsync(url) });

function OwnedPage({ item, publishable, tone, onChanged, refresh, onFullscreen, ...frame }: FrameProps & {
  item: LibraryItem; publishable: Publishable; tone: ((project: string) => ProjectTone) | undefined; onChanged: () => void; refresh: (artifactId: string) => Promise<void>;
}) {
  const theme = useTheme();
  const [sheet, setSheet] = useState<'share' | 'details'>();
  const { artifactId } = item;
  const { state: publish, dispatch, send: sendPublish } = usePublish(() => refresh(artifactId));
  // A timed-out publish may still have landed, so every attempt reloads the list.
  const send = (event: PublishEvent) => sendPublish(event).finally(onChanged);
  const { publication } = publishable;
  const state = publicationState(publishable);

  const ask = () => {
    const intent = publishIntent(publishable, randomUUID());
    if (!intent) return;
    dispatch({ kind: 'asked', intent });
    Alert.alert(`¿Publicar la revisión ${intent.sequence}?`, 'Quien abra la publicación verá esta versión.', [
      { text: 'Cancelar', style: 'cancel', onPress: () => dispatch({ kind: 'cancelled' }) },
      { text: 'Publicar', onPress: () => void send({ kind: 'confirmed' }) },
    ], { cancelable: true, onDismiss: () => dispatch({ kind: 'cancelled' }) });
  };

  const tools: Tool[] = [
    { label: 'Compartir', icon: '↗', run: () => setSheet('share') },
    ...(publication ? [publicationTool(publication.url)] : []),
    ...(state !== 'published' ? [{ label: 'Publicar', icon: '⇪', run: ask, disabled: publish.kind === 'sending' || publish.kind === 'confirming' }] : []),
    { label: 'Detalles', icon: 'ⓘ', run: () => setSheet('details') },
    fullscreenTool(onFullscreen),
  ];

  return (
    <>
      <Frame
        {...frame}
        title={item.title}
        dot={item.project && tone ? theme[tone(item.project)] : theme.text3}
        meta={(
          <>
            <StateLabel state={state} />
            <Text style={[styles.small, { color: theme.text2 }]}>Rev. {publishable.revision.sequence}</Text>
            <Text style={[styles.small, { color: theme.text3 }]}>{relativeTime(new Date(publishable.revision.createdAt), new Date())}</Text>
            {item.slug !== null && <Text numberOfLines={1} style={[styles.small, styles.slug, { color: theme.text3 }]}>{item.slug}</Text>}
            {item.kind === 'html' && <Text style={[styles.badge, { color: theme.text2, borderColor: theme.border }]}>Sin interactividad</Text>}
          </>
        )}
        banner={<PublishBanner state={publish} send={send} dispatch={dispatch} />}
        document={<DocumentView key={publishable.headRevisionId} preview={previewOf(publishable)} chrome={frame.chrome} />}
        tools={tools}
      />
      <Sheet visible={sheet === 'share'} title="Compartir" onClose={() => setSheet(undefined)}>
        <ShareSheet artifactId={artifactId} published={publication !== null} />
      </Sheet>
      <Sheet visible={sheet === 'details'} title="Detalles" tall onClose={() => setSheet(undefined)}>
        <ArtifactDetail artifactId={artifactId} />
      </Sheet>
    </>
  );
}

function SharedPage({ item, onFullscreen, ...frame }: FrameProps & { item: SharedItem }) {
  const theme = useTheme();
  return (
    <Frame
      {...frame}
      title={item.title}
      dot={theme.text3}
      meta={(
        <>
          <StateLabel state="published" />
          <Text numberOfLines={1} style={[styles.small, styles.owner, { color: theme.text2 }]}>Compartido por {item.ownerName}</Text>
        </>
      )}
      document={<DocumentView key={item.artifactId} preview={sharedPreviewOf(item)} chrome={frame.chrome} />}
      tools={[publicationTool(item.url), fullscreenTool(onFullscreen)]}
    />
  );
}

function Frame({ position, current, chrome, onClose, title, dot, meta, banner, document, tools }: Omit<FrameProps, 'onFullscreen'> & {
  title: string; dot: string; meta: ReactNode; banner?: ReactNode; document: ReactNode; tools: Tool[];
}) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <>
      {chrome.shown ? (
        <View style={[styles.header, { paddingTop: insets.top + 6, backgroundColor: theme.bgChrome, borderBottomColor: theme.border }]}>
          <HeaderLine position={position} onClose={onClose} />
          <View style={styles.titleLine}>
            <View style={[styles.dot, { backgroundColor: dot }]} />
            <Text accessibilityRole="header" numberOfLines={2} style={[styles.title, { color: theme.text }]}>{title}</Text>
          </View>
          <View style={styles.meta}>{meta}</View>
        </View>
      ) : (
        <View style={{ height: insets.top }} />
      )}
      {banner}
      <View style={styles.fill}>
        {current ? document : <View style={[styles.fill, { backgroundColor: theme.bg }]} />}
      </View>
      {chrome.shown ? (
        <View style={[styles.toolbar, { paddingBottom: insets.bottom, backgroundColor: theme.bgChrome, borderTopColor: theme.border }]}>
          {tools.map((tool) => (
            <Pressable key={tool.label} accessibilityRole="button" accessibilityLabel={tool.label} accessibilityState={{ disabled: tool.disabled ?? false }} disabled={tool.disabled} onPress={tool.run} style={[styles.tool, tool.disabled && styles.disabled]}>
              <Text style={[styles.toolIcon, { color: theme.accent }]}>{tool.icon}</Text>
              <Text numberOfLines={1} style={[styles.toolLabel, { color: theme.text }]}>{tool.short ?? tool.label}</Text>
            </Pressable>
          ))}
        </View>
      ) : (
        <View style={{ height: insets.bottom }} />
      )}
    </>
  );
}

function HeaderLine({ position, onClose }: { position: string; onClose: () => void }) {
  const theme = useTheme();
  return (
    <View style={styles.headerLine}>
      <Pressable accessibilityRole="button" accessibilityLabel="Volver a la lista" hitSlop={10} onPress={onClose}>
        <Text style={[styles.back, { color: theme.accent }]}>‹ Lista</Text>
      </Pressable>
      <Text style={[styles.small, styles.position, { color: theme.text2 }]}>{position}</Text>
    </View>
  );
}

function TailPage({ tail, position, onClose, retry }: { tail: Exclude<Tail, { kind: 'end' }>; position: string; onClose: () => void; retry: () => void }) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <>
      <View style={[styles.header, { paddingTop: insets.top + 6, backgroundColor: theme.bgChrome, borderBottomColor: theme.border }]}>
        <HeaderLine position={position} onClose={onClose} />
      </View>
      <View style={styles.center}>
        {tail.kind === 'failed' ? (
          <>
            <Text accessibilityRole="alert" style={[styles.message, { color: theme.danger }]}>{moreArtifactsFailure(tail.error)}</Text>
            <TextButton label="Reintentar" onPress={retry} />
          </>
        ) : (
          <ActivityIndicator color={theme.text3} />
        )}
      </View>
    </>
  );
}

function publishText(state: Publish): string | undefined {
  switch (state.kind) {
    case 'sending': return `Publicando la revisión ${state.intent.sequence}…`;
    case 'done': return `Se publicó la revisión ${state.sequence}.`;
    case 'failed': return {
      offline: 'Sin conexión. No se publicó.',
      conflict: 'La publicación cambió en otro lugar y no se publicó. Revisa su estado antes de publicar.',
      rejected: `No se pudo publicar: ${state.error.message}`,
    }[state.reason];
    default: return undefined;
  }
}

function PublishBanner({ state, send, dispatch }: { state: Publish; send: (event: PublishEvent) => Promise<void>; dispatch: (event: PublishEvent) => void }) {
  const theme = useTheme();
  const text = publishText(state);
  if (!text) return null;
  const failed = state.kind === 'failed';
  return (
    <View accessibilityRole="alert" style={[styles.banner, { backgroundColor: theme.bgRaised, borderBottomColor: theme.border }]}>
      {state.kind === 'sending' && <ActivityIndicator size="small" color={theme.text3} />}
      <Text numberOfLines={failed ? 2 : 1} style={[styles.bannerText, { color: failed ? theme.danger : state.kind === 'done' ? theme.ok : theme.text }]}>{text}</Text>
      {failed && state.reason !== 'conflict' && (
        <>
          <TextButton label="Cancelar" onPress={() => dispatch({ kind: 'cancelled' })} />
          <TextButton label="Reintentar" onPress={() => void send({ kind: 'retried' })} />
        </>
      )}
    </View>
  );
}

function ShareSheet({ artifactId, published }: { artifactId: string; published: boolean }) {
  const theme = useTheme();
  const read = useRead(['artifact.shares', artifactId], () => artifacts.listShares({ artifactId }));
  const notice = staleNotice(read.screen);
  return (
    <ScrollView style={styles.shrink} keyboardShouldPersistTaps="handled">
      {notice && <Text accessibilityRole="alert" style={[styles.notice, { backgroundColor: `${theme.warn}1f`, color: theme.warn }]}>{notice}</Text>}
      <SharesSection artifactId={artifactId} published={published} read={read} />
    </ScrollView>
  );
}

function Sheet({ visible, title, tall = false, onClose, children }: { visible: boolean; title: string; tall?: boolean; onClose: () => void; children: ReactNode }) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.fill}>
        <Pressable accessibilityRole="button" accessibilityLabel="Cerrar" style={[styles.fill, { backgroundColor: theme.scrim }]} onPress={onClose} />
        <View style={[styles.sheet, tall && styles.tall, { backgroundColor: theme.bgRaised, paddingBottom: insets.bottom + 8 }]}>
          <View style={[styles.grabber, { backgroundColor: theme.borderStrong }]} />
          <View style={styles.sheetHead}>
            <Text accessibilityRole="header" style={[styles.sheetTitle, { color: theme.text }]}>{title}</Text>
            <TextButton label="Listo" onPress={onClose} />
          </View>
          {children}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

function TextButton({ label, onPress }: { label: string; onPress: () => void }) {
  const theme = useTheme();
  return <Pressable accessibilityRole="button" hitSlop={8} onPress={onPress}><Text style={[styles.button, { color: theme.accent }]}>{label}</Text></Pressable>;
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  shrink: { flexShrink: 1 },
  page: { flex: 1 },
  small: { fontSize: 12 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 24 },
  message: { textAlign: 'center', fontSize: 14 },
  button: { fontSize: 15, fontWeight: '600' },
  header: { gap: 4, paddingHorizontal: 16, paddingBottom: 10, borderBottomWidth: StyleSheet.hairlineWidth },
  headerLine: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  back: { fontSize: 16 },
  position: { fontVariant: ['tabular-nums'] },
  titleLine: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  dot: { width: 9, height: 9, borderRadius: 3 },
  title: { flex: 1, fontSize: 18, fontWeight: '600' },
  meta: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 10, rowGap: 4 },
  slug: { maxWidth: 160 },
  owner: { flexShrink: 1 },
  badge: { fontSize: 11, borderWidth: StyleSheet.hairlineWidth, borderRadius: 5, paddingHorizontal: 5, paddingVertical: 1 },
  banner: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth },
  bannerText: { flex: 1, fontSize: 13 },
  notice: { paddingHorizontal: 16, paddingVertical: 10, fontSize: 13 },
  toolbar: { flexDirection: 'row', justifyContent: 'space-around', alignItems: 'center', paddingTop: 6, borderTopWidth: StyleSheet.hairlineWidth },
  tool: { alignItems: 'center', gap: 2, paddingVertical: 4, minWidth: 56 },
  disabled: { opacity: 0.4 },
  toolIcon: { fontSize: 18, lineHeight: 22 },
  toolLabel: { fontSize: 11 },
  exit: { position: 'absolute', alignSelf: 'center', borderWidth: StyleSheet.hairlineWidth, borderRadius: 18, paddingHorizontal: 14, paddingVertical: 8 },
  sheet: { maxHeight: '75%', borderTopLeftRadius: 14, borderTopRightRadius: 14, paddingTop: 8 },
  tall: { height: '85%', maxHeight: '85%' },
  grabber: { alignSelf: 'center', width: 36, height: 5, borderRadius: 3 },
  sheetHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 10 },
  sheetTitle: { fontSize: 17, fontWeight: '600' },
});
