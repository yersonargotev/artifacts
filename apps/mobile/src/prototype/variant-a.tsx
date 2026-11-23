import { useRef, useState } from 'react';
import { Animated, FlatList, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import WebView from 'react-native-webview';
import { documentHtml, mockHistory, publicationUrl, stateLabels, type MockArtifact } from './mock.ts';
import { ArtifactList, BottomSheet, Dot, Filters, Meta, stub, switcherSpace, useFilters, useTheme, type FilterState } from './shared.tsx';

export function VariantA({ open: initial, details }: { open?: number; details?: boolean }) {
  const state = useFilters();
  const [open, setOpen] = useState<number | undefined>(initial);
  return open === undefined
    ? <ListScreen state={state} onOpen={(item) => setOpen(state.items.indexOf(item))} />
    : <Reader items={state.items} start={open} details={details ?? false} onClose={() => setOpen(undefined)} />;
}

function ListScreen({ state, onOpen }: { state: FilterState; onOpen: (item: MockArtifact) => void }) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View style={[local.screen, { backgroundColor: theme.bg, paddingTop: insets.top + switcherSpace }]}>
      <Text style={[local.largeTitle, { color: theme.text }]}>Modo lectura</Text>
      <Filters state={state} />
      <ArtifactList state={state} onOpen={onOpen} />
    </View>
  );
}

function Reader({ items, start, details: detailsAtStart, onClose }: { items: MockArtifact[]; start: number; details: boolean; onClose: () => void }) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const [index, setIndex] = useState(start);
  const [details, setDetails] = useState(detailsAtStart);
  const [fullscreen, setFullscreen] = useState(false);
  const shown = useRef(new Animated.Value(1)).current;
  const lastY = useRef(0);
  const visible = useRef(true);
  const item = items[index]!;
  const headerHeight = insets.top + switcherSpace + 92;
  const toolbarHeight = insets.bottom + 58;
  const setChrome = (next: boolean) => {
    if (visible.current === next) return;
    visible.current = next;
    Animated.timing(shown, { toValue: next ? 1 : 0, duration: 180, useNativeDriver: true }).start();
  };
  const onDocumentScroll = (y: number) => {
    const delta = y - lastY.current;
    lastY.current = y;
    if (fullscreen) return;
    if (delta > 6 && y > 40) setChrome(false);
    else if (delta < -6 || y <= 0) setChrome(true);
  };
  const toggleFullscreen = () => { const next = !fullscreen; setFullscreen(next); setChrome(!next); };
  const url = publicationUrl(item);
  const actions = [
    { label: 'Compartir', icon: '↗', run: () => stub('Compartir', item) },
    ...(item.state !== 'unpublished' && url ? [{ label: 'Publicación', icon: '◎', run: () => stub('Abrir publicación', item) }] : []),
    ...(item.state !== 'published' ? [{ label: 'Publicar', icon: '⇪', run: () => stub(`Publicar rev. ${item.revision}`, item) }] : []),
    { label: 'Detalles', icon: 'ⓘ', run: () => setDetails(true) },
    { label: 'Pantalla', icon: '⤢', run: toggleFullscreen },
  ];
  return (
    <View style={[local.screen, { backgroundColor: theme.bg }]}>
      <FlatList
        data={items}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        initialScrollIndex={start}
        getItemLayout={(_, at) => ({ length: width, offset: width * at, index: at })}
        windowSize={3}
        keyExtractor={(entry) => entry.id}
        onMomentumScrollEnd={(event) => { setIndex(Math.round(event.nativeEvent.contentOffset.x / width)); lastY.current = 0; if (!fullscreen) setChrome(true); }}
        renderItem={({ item: entry }) => (
          <View style={{ width }}>
            <WebView originWhitelist={['*']} source={{ html: documentHtml(entry, { top: headerHeight + 8, bottom: toolbarHeight + 24 }) }} style={{ backgroundColor: theme.bg }} onScroll={(event: NativeSyntheticEvent<NativeScrollEvent>) => onDocumentScroll(event.nativeEvent.contentOffset.y)} />
          </View>
        )}
      />
      <Animated.View style={[local.header, { backgroundColor: theme.raised, borderBottomColor: theme.line, paddingTop: insets.top + switcherSpace, height: headerHeight, opacity: shown, transform: [{ translateY: shown.interpolate({ inputRange: [0, 1], outputRange: [-headerHeight, 0] }) }] }]}>
        <View style={local.headerLine}>
          <Pressable onPress={onClose} hitSlop={10}><Text style={[local.back, { color: theme.accent }]}>‹ Lista</Text></Pressable>
          <Text style={[local.position, { color: theme.muted }]}>{index + 1} de {items.length}</Text>
        </View>
        <View style={local.titleLine}>
          <Dot project={item.project} size={10} />
          <Text style={[local.title, { color: theme.text }]} numberOfLines={1}>{item.title}</Text>
        </View>
        <Meta item={item} />
      </Animated.View>
      <Animated.View style={[local.toolbar, { backgroundColor: theme.raised, borderTopColor: theme.line, height: toolbarHeight, paddingBottom: insets.bottom, opacity: shown, transform: [{ translateY: shown.interpolate({ inputRange: [0, 1], outputRange: [toolbarHeight, 0] }) }] }]}>
        {actions.map((action) => (
          <Pressable key={action.label} onPress={action.run} style={local.tool}>
            <Text style={[local.toolIcon, { color: theme.accent }]}>{action.icon}</Text>
            <Text style={[local.toolLabel, { color: theme.text }]}>{action.label}</Text>
          </Pressable>
        ))}
      </Animated.View>
      {fullscreen && (
        <Pressable onPress={toggleFullscreen} style={[local.exitFull, { bottom: insets.bottom + 16, backgroundColor: theme.raised, borderColor: theme.line }]}>
          <Text style={{ color: theme.text }}>Salir de pantalla completa</Text>
        </Pressable>
      )}
      <BottomSheet visible={details} onClose={() => setDetails(false)} title="Detalles">
        <Details item={item} />
      </BottomSheet>
    </View>
  );
}

function Details({ item }: { item: MockArtifact }) {
  const theme = useTheme();
  const url = publicationUrl(item);
  const field = (label: string, value: string) => (
    <View style={local.field}>
      <Text style={[local.fieldLabel, { color: theme.muted }]}>{label}</Text>
      <Text selectable style={{ color: theme.text, fontSize: 15 }}>{value}</Text>
    </View>
  );
  return (
    <ScrollView contentContainerStyle={local.details}>
      {field('Proyecto', item.project ?? 'Sin proyecto')}
      {field('Slug', item.slug ?? 'Sin slug')}
      {field('Publicación', item.state === 'unpublished' || !url ? stateLabels[item.state] : `${stateLabels[item.state]} · ${url}`)}
      {field('Compartido con', item.shares.length ? item.shares.join(', ') : 'Nadie todavía')}
      <Text style={[local.fieldLabel, { color: theme.muted }]}>Historial de revisiones</Text>
      {mockHistory(item).map((revision) => (
        <View key={revision.sequence} style={[local.revision, { borderBottomColor: theme.line }]}>
          <Text style={{ color: theme.text, fontWeight: '500' }}>Rev. {revision.sequence}{revision.published ? ' · Publicada' : ''}</Text>
          <Text style={{ color: theme.muted }}>{revision.when}</Text>
        </View>
      ))}
    </ScrollView>
  );
}

const local = StyleSheet.create({
  screen: { flex: 1 },
  largeTitle: { fontSize: 30, fontWeight: '700', paddingHorizontal: 16, paddingTop: 4 },
  header: { position: 'absolute', top: 0, left: 0, right: 0, paddingHorizontal: 16, gap: 4, borderBottomWidth: StyleSheet.hairlineWidth },
  headerLine: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  back: { fontSize: 16 },
  position: { fontSize: 13, fontVariant: ['tabular-nums'] },
  titleLine: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { flex: 1, fontSize: 18, fontWeight: '600' },
  toolbar: { position: 'absolute', bottom: 0, left: 0, right: 0, flexDirection: 'row', justifyContent: 'space-around', alignItems: 'center', borderTopWidth: StyleSheet.hairlineWidth },
  tool: { alignItems: 'center', gap: 2, paddingVertical: 6, minWidth: 60 },
  toolIcon: { fontSize: 18 },
  toolLabel: { fontSize: 11 },
  exitFull: { position: 'absolute', alignSelf: 'center', borderWidth: StyleSheet.hairlineWidth, borderRadius: 18, paddingHorizontal: 14, paddingVertical: 8 },
  details: { paddingHorizontal: 16, gap: 12, paddingBottom: 12 },
  field: { gap: 2 },
  fieldLabel: { fontSize: 12, textTransform: 'uppercase', letterSpacing: 0.4 },
  revision: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth },
});
