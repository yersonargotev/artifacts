import { router } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { Alert, Modal, Pressable, SectionList, StyleSheet, Text, TextInput, View, useColorScheme } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { applyFilters, kindLabels, projectColor, relativeTime, sameScope, scopeChoices, scopeLabel, stateLabels, statusTabs, type Filters, type MockArtifact, type PublicationState } from './mock.ts';

export const variants = [
  { key: 'A', name: 'Swipe horizontal' },
  { key: 'B', name: 'Hoja arrastrable' },
  { key: 'C', name: 'Feed vertical' },
] as const;
export type VariantKey = (typeof variants)[number]['key'];

/** Room the dev switcher takes at the top, so each variant keeps its own header clear of it. */
export const switcherSpace = __DEV__ ? 44 : 0;

export function useTheme() {
  const dark = useColorScheme() === 'dark';
  return dark
    ? { dark, bg: '#000', surface: '#1c1c1e', raised: '#2c2c2e', text: '#f2f2f7', muted: '#9ca3af', line: '#3a3a3c', accent: '#4c8dff', scrim: 'rgba(0,0,0,0.6)' }
    : { dark, bg: '#fff', surface: '#f5f5f7', raised: '#fff', text: '#1c1c1e', muted: '#6b7280', line: '#e5e7eb', accent: '#1e66f5', scrim: 'rgba(0,0,0,0.35)' };
}
export type Theme = ReturnType<typeof useTheme>;

const stateColors: Record<PublicationState, { light: [string, string]; dark: [string, string] }> = {
  published: { light: ['#e3f4e1', '#1f6b1a'], dark: ['#173d1a', '#8fe39a'] },
  unpublished: { light: ['#eeeeee', '#555'], dark: ['#48484a', '#e5e5ea'] },
  pending: { light: ['#fff4ce', '#5c4400'], dark: ['#3d3000', '#ffd76a'] },
};

export function useFilters() {
  const [filters, setFilters] = useState<Filters>({ status: 'all', scope: { kind: 'all' }, q: '' });
  return { filters, setFilters, ...applyFilters(filters) };
}
export type FilterState = ReturnType<typeof useFilters>;

export const stub = (action: string, item?: MockArtifact) => Alert.alert(action, item ? `Prototipo: "${action}" sobre "${item.title}" no hace nada todavía.` : 'Prototipo sin acción.');

export function StateBadge({ state }: { state: PublicationState }) {
  const theme = useTheme();
  const [bg, fg] = stateColors[state][theme.dark ? 'dark' : 'light'];
  return <Text style={[styles.badge, { backgroundColor: bg, color: fg }]}>{stateLabels[state]}</Text>;
}

export function Dot({ project, size = 8 }: { project: string | null; size?: number }) {
  return <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: projectColor(project) }} />;
}

export function Meta({ item, showProject = false }: { item: MockArtifact; showProject?: boolean }) {
  const theme = useTheme();
  return (
    <View style={styles.meta}>
      {showProject && <View style={styles.metaProject}><Dot project={item.project} /><Text style={[styles.small, { color: theme.muted }]}>{item.project ?? 'Sin proyecto'}</Text></View>}
      <StateBadge state={item.state} />
      <Text style={[styles.small, { color: theme.muted }]}>Rev. {item.revision}</Text>
      <Text style={[styles.kind, { color: theme.muted, borderColor: theme.line }]}>{kindLabels[item.kind]}</Text>
      <Text style={[styles.small, { color: theme.muted }]}>{relativeTime(item.minutesAgo)}</Text>
    </View>
  );
}

export function StatusTabs({ state }: { state: FilterState }) {
  const theme = useTheme();
  return (
    <View style={[styles.tabs, { backgroundColor: theme.surface }]}>
      {statusTabs.map((tab) => {
        const active = state.filters.status === tab.id;
        return (
          <Pressable key={tab.id} onPress={() => state.setFilters({ ...state.filters, status: tab.id })} style={[styles.tab, active && { backgroundColor: theme.raised }]}>
            <Text numberOfLines={1} style={[styles.tabText, { color: active ? theme.text : theme.muted }, active && styles.bold]}>{tab.label} {state.counts[tab.id]}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function SearchField({ state }: { state: FilterState }) {
  const theme = useTheme();
  return (
    <TextInput
      value={state.filters.q}
      onChangeText={(q) => state.setFilters({ ...state.filters, q })}
      placeholder={`Buscar en ${scopeLabel(state.filters.scope)}`}
      placeholderTextColor={theme.muted}
      clearButtonMode="while-editing"
      style={[styles.search, { backgroundColor: theme.surface, color: theme.text }]}
    />
  );
}

export function BottomSheet({ visible, onClose, title, children }: { visible: boolean; onClose: () => void; title: string; children: ReactNode }) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={[styles.scrim, { backgroundColor: theme.scrim }]} onPress={onClose} />
      <View style={[styles.sheet, { backgroundColor: theme.raised, paddingBottom: insets.bottom + 12 }]}>
        <View style={[styles.grabber, { backgroundColor: theme.line }]} />
        <View style={styles.sheetHead}>
          <Text style={[styles.sheetTitle, { color: theme.text }]}>{title}</Text>
          <Pressable onPress={onClose} hitSlop={10}><Text style={{ color: theme.accent, fontSize: 16 }}>Listo</Text></Pressable>
        </View>
        {children}
      </View>
    </Modal>
  );
}

export function ProjectPicker({ state }: { state: FilterState }) {
  const theme = useTheme();
  const [open, setOpen] = useState(false);
  const { scope } = state.filters;
  return (
    <>
      <Pressable onPress={() => setOpen(true)} style={[styles.picker, { borderColor: theme.line }]}>
        {scope.kind !== 'all' && <Dot project={scope.kind === 'project' ? scope.name : null} />}
        <Text style={[styles.pickerText, { color: theme.text }]} numberOfLines={1}>{scopeLabel(scope)}</Text>
        <Text style={{ color: theme.muted }}>▾</Text>
      </Pressable>
      <BottomSheet visible={open} onClose={() => setOpen(false)} title="Proyecto">
        {scopeChoices().map((choice) => {
          const active = sameScope(choice.scope, scope);
          return (
            <Pressable key={choice.label} onPress={() => { state.setFilters({ ...state.filters, scope: choice.scope }); setOpen(false); }} style={[styles.choice, { borderBottomColor: theme.line }]}>
              <View style={[styles.choiceDot, { backgroundColor: choice.color ?? 'transparent', borderColor: choice.color ? 'transparent' : theme.muted }]} />
              <Text style={[styles.choiceLabel, { color: theme.text }, active && styles.bold]}>{choice.label}</Text>
              <Text style={{ color: theme.muted }}>{choice.count}</Text>
              <Text style={[styles.check, { color: theme.accent }]}>{active ? '✓' : ' '}</Text>
            </Pressable>
          );
        })}
      </BottomSheet>
    </>
  );
}

export function ArtifactRow({ item, current, onPress, showProject }: { item: MockArtifact; current?: boolean; onPress: () => void; showProject?: boolean }) {
  const theme = useTheme();
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.row, { borderBottomColor: theme.line }, (current || pressed) && { backgroundColor: theme.surface }]}>
      {current && <View style={[styles.currentBar, { backgroundColor: theme.accent }]} />}
      <Text style={[styles.rowTitle, { color: theme.text }]} numberOfLines={2}>{item.title}</Text>
      <Meta item={item} showProject={showProject} />
    </Pressable>
  );
}

/** The filtered rows, grouped by project when the scope is the whole library. */
export function ArtifactList({ state, currentId, onOpen, header, scrollEnabled = true }: { state: FilterState; currentId?: string; onOpen: (item: MockArtifact) => void; header?: ReactNode; scrollEnabled?: boolean }) {
  const theme = useTheme();
  const sections = state.groups.map((group) => ({ key: String(group.project), project: group.project, data: group.items }));
  return (
    <SectionList
      sections={sections}
      scrollEnabled={scrollEnabled}
      keyboardShouldPersistTaps="handled"
      stickySectionHeadersEnabled={false}
      keyExtractor={(item) => item.id}
      ListHeaderComponent={<>{header}</>}
      ListEmptyComponent={<Text style={[styles.empty, { color: theme.muted }]}>No hay artefactos con estos filtros.</Text>}
      renderSectionHeader={({ section }) => section.project === undefined ? null : (
        <View style={styles.groupHead}>
          <Dot project={section.project} />
          <Text style={[styles.groupTitle, { color: theme.text }]}>{section.project ?? 'Sin proyecto'}</Text>
          <Text style={{ color: theme.muted }}>{section.data.length}</Text>
        </View>
      )}
      renderItem={({ item }) => <ArtifactRow item={item} current={item.id === currentId} onPress={() => onOpen(item)} />}
    />
  );
}

export function Filters({ state }: { state: FilterState }) {
  return (
    <View style={styles.filters}>
      <StatusTabs state={state} />
      <View style={styles.filterLine}>
        <ProjectPicker state={state} />
        <View style={styles.flex}><SearchField state={state} /></View>
      </View>
    </View>
  );
}

export function PrototypeSwitcher({ current }: { current: VariantKey }) {
  const insets = useSafeAreaInsets();
  if (!__DEV__) return null;
  const index = variants.findIndex((variant) => variant.key === current);
  const go = (step: number) => router.setParams({ variant: variants[(index + step + variants.length) % variants.length]!.key });
  const variant = variants[index]!;
  return (
    <View pointerEvents="box-none" style={[styles.switcherWrap, { top: insets.top + 4 }]}>
      <View style={styles.switcher}>
        <Pressable hitSlop={8} onPress={() => go(-1)}><Text style={styles.switcherArrow}>‹</Text></Pressable>
        <Text style={styles.switcherLabel}>{variant.key} · {variant.name}</Text>
        <Pressable hitSlop={8} onPress={() => go(1)}><Text style={styles.switcherArrow}>›</Text></Pressable>
      </View>
    </View>
  );
}

export const styles = StyleSheet.create({
  flex: { flex: 1 },
  bold: { fontWeight: '600' },
  small: { fontSize: 12 },
  badge: { borderRadius: 6, overflow: 'hidden', paddingHorizontal: 6, paddingVertical: 2, fontSize: 12 },
  kind: { fontSize: 11, borderWidth: StyleSheet.hairlineWidth, borderRadius: 4, paddingHorizontal: 4, paddingVertical: 1 },
  meta: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  metaProject: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  tabs: { flexDirection: 'row', borderRadius: 10, padding: 3, gap: 2 },
  tab: { flex: 1, alignItems: 'center', borderRadius: 8, paddingVertical: 6 },
  tabText: { fontSize: 12 },
  filters: { gap: 8, paddingHorizontal: 16, paddingVertical: 8 },
  filterLine: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  search: { borderRadius: 10, paddingHorizontal: 12, paddingVertical: 8, fontSize: 15 },
  picker: { flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: 1, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 7, maxWidth: 170 },
  pickerText: { fontSize: 14, flexShrink: 1 },
  scrim: { flex: 1 },
  sheet: { borderTopLeftRadius: 16, borderTopRightRadius: 16, paddingTop: 8, maxHeight: '80%' },
  grabber: { alignSelf: 'center', width: 36, height: 5, borderRadius: 3 },
  sheetHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 10 },
  sheetTitle: { fontSize: 17, fontWeight: '600' },
  choice: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 14, borderBottomWidth: StyleSheet.hairlineWidth },
  choiceDot: { width: 10, height: 10, borderRadius: 5, borderWidth: 1 },
  choiceLabel: { flex: 1, fontSize: 16 },
  check: { width: 16, fontSize: 16 },
  row: { gap: 6, paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  currentBar: { position: 'absolute', left: 0, top: 0, bottom: 0, width: 3 },
  rowTitle: { fontSize: 16, fontWeight: '500' },
  groupHead: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, paddingTop: 16, paddingBottom: 6 },
  groupTitle: { flex: 1, fontSize: 13, fontWeight: '600', textTransform: 'uppercase', letterSpacing: 0.4 },
  empty: { padding: 24, textAlign: 'center' },
  switcherWrap: { position: 'absolute', left: 0, right: 0, alignItems: 'center', zIndex: 100 },
  switcher: { flexDirection: 'row', alignItems: 'center', gap: 14, backgroundColor: '#111', borderColor: '#ffd400', borderWidth: 2, borderRadius: 20, paddingHorizontal: 14, paddingVertical: 4, shadowColor: '#000', shadowOpacity: 0.3, shadowRadius: 6, shadowOffset: { width: 0, height: 2 } },
  switcherArrow: { color: '#ffd400', fontSize: 24, fontWeight: '700', lineHeight: 28 },
  switcherLabel: { color: '#fff', fontSize: 14, fontWeight: '600' },
});
