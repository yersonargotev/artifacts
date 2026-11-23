import { useMemo, useRef, useState } from 'react';
import { Animated, PanResponder, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import WebView from 'react-native-webview';
import { documentHtml, mockArtifacts, publicationUrl } from './mock.ts';
import { ArtifactList, Dot, Filters, Meta, stub, switcherSpace, useFilters, useTheme } from './shared.tsx';

export type Snap = 'collapsed' | 'half' | 'full';

export function VariantB({ snap: initial }: { snap: Snap }) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const state = useFilters();
  const [currentId, setCurrentId] = useState(mockArtifacts[0]!.id);
  const [snap, setSnap] = useState<Snap>(initial);
  const current = mockArtifacts.find((item) => item.id === currentId)!;
  const index = state.items.findIndex((item) => item.id === currentId);
  const sheetHeight = height - insets.top - switcherSpace - 8;
  const visibleOf: Record<Snap, number> = { collapsed: insets.bottom + 118, half: height * 0.52, full: sheetHeight };
  const offsetOf = (to: Snap) => sheetHeight - visibleOf[to];
  const y = useRef(new Animated.Value(offsetOf(initial))).current;
  const base = useRef(offsetOf(initial));
  const goTo = (to: Snap) => {
    base.current = offsetOf(to);
    setSnap(to);
    Animated.spring(y, { toValue: base.current, useNativeDriver: true, bounciness: 2 }).start();
  };
  const responder = useMemo(() => PanResponder.create({
    onMoveShouldSetPanResponder: (_, gesture) => Math.abs(gesture.dy) > 4,
    onPanResponderMove: (_, gesture) => y.setValue(Math.max(0, Math.min(offsetOf('collapsed'), base.current + gesture.dy))),
    onPanResponderRelease: (_, gesture) => {
      const at = base.current + gesture.dy + gesture.vy * 120;
      const nearest = (['collapsed', 'half', 'full'] as const).reduce((best, to) => (Math.abs(offsetOf(to) - at) < Math.abs(offsetOf(best) - at) ? to : best));
      goTo(nearest);
    },
  // oxlint-disable-next-line react-hooks/exhaustive-deps -- the snap offsets only change with the window size
  }), [height]);
  const step = (direction: number) => {
    const list = state.items;
    if (!list.length) return;
    const next = index === -1 ? list[0]! : list[(index + direction + list.length) % list.length]!;
    setCurrentId(next.id);
  };
  const url = publicationUrl(current);
  return (
    <View style={[local.screen, { backgroundColor: theme.bg }]}>
      <WebView key={current.id} originWhitelist={['*']} source={{ html: documentHtml(current, { top: insets.top + switcherSpace + 8, bottom: visibleOf.collapsed + 24 }) }} style={{ backgroundColor: theme.bg }} />
      <Animated.View style={[local.sheet, { height: sheetHeight, backgroundColor: theme.raised, shadowColor: '#000', transform: [{ translateY: y }] }]}>
        <View {...responder.panHandlers} style={local.handleArea}>
          <View style={[local.grabber, { backgroundColor: theme.line }]} />
          <View style={local.currentLine}>
            <Pressable style={local.currentText} onPress={() => goTo(snap === 'collapsed' ? 'half' : 'collapsed')}>
              <View style={local.titleLine}>
                <Dot project={current.project} size={10} />
                <Text numberOfLines={1} style={[local.title, { color: theme.text }]}>{current.title}</Text>
              </View>
              <Text style={[local.position, { color: theme.muted }]}>{index === -1 ? 'Fuera del filtro' : `${index + 1} de ${state.items.length}`} · {current.project ?? 'Sin proyecto'}</Text>
            </Pressable>
            <Pressable onPress={() => step(-1)} style={[local.round, { backgroundColor: theme.surface }]}><Text style={[local.roundText, { color: theme.text }]}>↑</Text></Pressable>
            <Pressable onPress={() => step(1)} style={[local.round, { backgroundColor: theme.surface }]}><Text style={[local.roundText, { color: theme.text }]}>↓</Text></Pressable>
          </View>
        </View>
        {snap === 'full' && (
          <View style={[local.fullBlock, { borderBottomColor: theme.line }]}>
            <Meta item={current} />
            <View style={local.actions}>
              <Action label="Compartir" onPress={() => stub('Compartir', current)} />
              {current.state !== 'unpublished' && url && <Action label="Abrir publicación" onPress={() => stub('Abrir publicación', current)} />}
              {current.state !== 'published' && <Action label={`Publicar rev. ${current.revision}`} onPress={() => stub('Publicar', current)} />}
              <Action label="Detalles" onPress={() => stub('Detalles', current)} />
            </View>
          </View>
        )}
        {snap !== 'collapsed' && (
          <View style={local.flex}>
            <Filters state={state} />
            <ArtifactList state={state} currentId={currentId} onOpen={(item) => { setCurrentId(item.id); goTo('collapsed'); }} />
          </View>
        )}
      </Animated.View>
    </View>
  );
}

function Action({ label, onPress }: { label: string; onPress: () => void }) {
  const theme = useTheme();
  return <Pressable onPress={onPress} style={[local.action, { backgroundColor: theme.surface }]}><Text style={{ color: theme.accent, fontWeight: '500' }}>{label}</Text></Pressable>;
}

const local = StyleSheet.create({
  screen: { flex: 1 },
  flex: { flex: 1 },
  sheet: { position: 'absolute', left: 0, right: 0, bottom: 0, borderTopLeftRadius: 18, borderTopRightRadius: 18, shadowOpacity: 0.18, shadowRadius: 12, shadowOffset: { width: 0, height: -2 } },
  handleArea: { paddingTop: 8, paddingBottom: 10, paddingHorizontal: 16, gap: 10 },
  grabber: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3 },
  currentLine: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  currentText: { flex: 1, gap: 2 },
  titleLine: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { flex: 1, fontSize: 17, fontWeight: '600' },
  position: { fontSize: 13 },
  round: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  roundText: { fontSize: 18, fontWeight: '600' },
  fullBlock: { gap: 10, paddingHorizontal: 16, paddingBottom: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  action: { borderRadius: 10, paddingHorizontal: 12, paddingVertical: 8 },
});
