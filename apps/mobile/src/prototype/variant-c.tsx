import { useRef, useState } from 'react';
import { FlatList, Modal, Pressable, StyleSheet, Text, View, useWindowDimensions, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import WebView from 'react-native-webview';
import { documentHtml, publicationUrl } from './mock.ts';
import { ArtifactList, Filters, Meta, stub, switcherSpace, useFilters, useTheme } from './shared.tsx';

const pull = 70;

export function VariantC({ list }: { list: boolean }) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const state = useFilters();
  const [index, setIndex] = useState(0);
  const [listOpen, setListOpen] = useState(list);
  const feed = useRef<FlatList>(null);
  const lockedUntil = useRef(0);
  const items = state.items;
  const at = Math.min(index, Math.max(0, items.length - 1));
  const item = items[at];
  const top = insets.top + switcherSpace;
  const goTo = (next: number) => {
    if (next < 0 || next >= items.length) return;
    lockedUntil.current = Date.now() + 700;
    setIndex(next);
    feed.current?.scrollToIndex({ index: next, animated: true });
  };
  const onDocumentScroll = (page: number, event: NativeScrollEvent) => {
    if (page !== at || Date.now() < lockedUntil.current) return;
    const bottom = event.contentSize.height - event.layoutMeasurement.height;
    if (event.contentOffset.y > bottom + pull) goTo(page + 1);
    else if (event.contentOffset.y < -pull) goTo(page - 1);
  };
  const url = item && publicationUrl(item);
  const rail = item ? [
    { icon: '↑', label: 'Anterior', run: () => goTo(at - 1) },
    { icon: '↗', label: 'Compartir', run: () => stub('Compartir', item) },
    ...(item.state !== 'unpublished' && url ? [{ icon: '◎', label: 'Ver', run: () => stub('Abrir publicación', item) }] : []),
    ...(item.state !== 'published' ? [{ icon: '⇪', label: 'Publicar', run: () => stub('Publicar', item) }] : []),
    { icon: 'ⓘ', label: 'Detalles', run: () => stub('Detalles', item) },
    { icon: '↓', label: 'Siguiente', run: () => goTo(at + 1) },
  ] : [];
  return (
    <View style={[local.screen, { backgroundColor: theme.bg }]}>
      <FlatList
        ref={feed}
        data={items}
        scrollEnabled={false}
        pagingEnabled
        windowSize={3}
        keyExtractor={(entry) => entry.id}
        getItemLayout={(_, page) => ({ length: height, offset: height * page, index: page })}
        renderItem={({ item: entry, index: page }) => (
          <View style={{ width, height }}>
            <WebView
              originWhitelist={['*']}
              source={{ html: documentHtml(entry, { top: top + 96, bottom: insets.bottom + 40 }, page < items.length - 1 ? 'Sigue deslizando hacia arriba para el siguiente' : 'Fin de la lista') }}
              style={{ backgroundColor: theme.bg }}
              onScroll={(event: NativeSyntheticEvent<NativeScrollEvent>) => onDocumentScroll(page, event.nativeEvent)}
            />
          </View>
        )}
      />
      {item && (
        <View style={[local.header, { paddingTop: top, backgroundColor: theme.raised, borderBottomColor: theme.line }]}>
          <View style={local.headerLine}>
            <Pressable onPress={() => setListOpen(true)} style={[local.listButton, { backgroundColor: theme.surface }]}><Text style={{ color: theme.text, fontWeight: '600' }}>☰ Lista</Text></Pressable>
            <Text style={[local.position, { color: theme.muted }]}>{at + 1} de {items.length}</Text>
          </View>
          <Text numberOfLines={1} style={[local.title, { color: theme.text }]}>{item.title}</Text>
          <Meta item={item} showProject />
        </View>
      )}
      <View style={[local.rail, { bottom: insets.bottom + 40 }]}>
        {rail.map((action) => (
          <Pressable key={action.label} onPress={action.run} style={local.railItem}>
            <View style={[local.railButton, { backgroundColor: theme.raised, borderColor: theme.line }]}><Text style={[local.railIcon, { color: theme.accent }]}>{action.icon}</Text></View>
            <Text style={[local.railLabel, { color: theme.text }]}>{action.label}</Text>
          </Pressable>
        ))}
      </View>
      <View style={[local.dots, { top: top + 110 }]}>
        {items.map((entry, page) => <View key={entry.id} style={[local.dot, { backgroundColor: page === at ? theme.accent : theme.line }]} />)}
      </View>
      <Modal visible={listOpen} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setListOpen(false)}>
        <View style={[local.screen, { backgroundColor: theme.bg }]}>
          <View style={local.modalHead}>
            <Text style={[local.modalTitle, { color: theme.text }]}>Artefactos</Text>
            <Pressable onPress={() => setListOpen(false)} hitSlop={10}><Text style={{ color: theme.accent, fontSize: 16 }}>Cerrar</Text></Pressable>
          </View>
          <Filters state={state} />
          <ArtifactList state={state} currentId={item?.id} onOpen={(entry) => { setListOpen(false); goTo(items.indexOf(entry)); }} />
        </View>
      </Modal>
    </View>
  );
}

const local = StyleSheet.create({
  screen: { flex: 1 },
  header: { position: 'absolute', top: 0, left: 0, right: 0, paddingHorizontal: 16, paddingBottom: 10, gap: 4, borderBottomWidth: StyleSheet.hairlineWidth },
  headerLine: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  listButton: { borderRadius: 16, paddingHorizontal: 12, paddingVertical: 6 },
  position: { fontSize: 13 },
  title: { fontSize: 18, fontWeight: '600' },
  rail: { position: 'absolute', right: 8, gap: 12, alignItems: 'center' },
  railItem: { alignItems: 'center', gap: 2 },
  railButton: { width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center', borderWidth: StyleSheet.hairlineWidth, shadowColor: '#000', shadowOpacity: 0.15, shadowRadius: 4, shadowOffset: { width: 0, height: 1 } },
  railIcon: { fontSize: 20 },
  railLabel: { fontSize: 10 },
  dots: { position: 'absolute', left: 6, gap: 6 },
  dot: { width: 5, height: 5, borderRadius: 3 },
  modalHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 16, paddingTop: 18, paddingBottom: 4 },
  modalTitle: { fontSize: 22, fontWeight: '700' },
});
