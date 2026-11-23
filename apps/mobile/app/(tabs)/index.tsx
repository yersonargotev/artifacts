import { projectTones, type ProjectTone } from '@artifacts/palette';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, FlatList, Modal, Pressable, RefreshControl, SectionList, StyleSheet, Text, TextInput, View, useColorScheme } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { artifacts } from '../../src/api.ts';
import { Reader } from '../../src/artifact-reader.tsx';
import { publicationLabels } from '../../src/library.ts';
import type { Tail } from '../../src/pages.ts';
import { readingOrder } from '../../src/reader.ts';
import { filtersOf, joinSections, kindLabels, libraryQuery, moreArtifactsFailure, paramsOf, relativeTime, sameScope, scopeChoices, scopeLabel, sectionPage, statusTabs, tabCounts, type FilterParams, type Filters, type LibraryItem, type Scope, type ScopeChoice, type Section, type Shown } from '../../src/reading-list.ts';
import { cachedOf, staleNotice, unreachable } from '../../src/screen.ts';
import { debounceMs } from '../../src/search.ts';
import { stateColor, useTheme } from '../../src/theme.ts';
import { usePages } from '../../src/use-pages.ts';
import { useRead } from '../../src/use-read.ts';

export default function ReadingList() {
  const theme = useTheme();
  const { status, project, unfiled, q } = useLocalSearchParams<FilterParams>();
  const filters = useMemo(() => filtersOf({ status, project, unfiled, q }), [status, project, unfiled, q]);
  const setFilters = (next: Filters) => router.setParams(paramsOf(next));
  const query = useMemo(() => libraryQuery(filters), [filters]);
  const read = useRead(['artifacts.library', query], () => artifacts.library(query), filters.q === '');
  const data = cachedOf(read.screen)?.data;
  const [shown, setShown] = useState<Shown>();
  if (data && data !== shown?.page) setShown({ filters, page: data });
  const first = useMemo(() => data && sectionPage(data, filters.scope), [data, filters.scope]);
  const { pages, loadMore, retry } = usePages(first, async (cursor) => sectionPage(await artifacts.library({ ...query, cursor }), filters.scope));
  const sections = useMemo(() => pages && joinSections(pages.items), [pages]);
  const listKey = JSON.stringify(query);
  const [kept, setKept] = useState<{ key: string; sections: Section[] }>();
  if (sections && sections !== kept?.sections) setKept({ key: listKey, sections });
  const visible = sections ? { key: listKey, sections } : read.screen.kind === 'loading' ? kept : undefined;
  const tone = useMemo(() => projectTones(data?.projects ?? []), [data]);
  const notice = staleNotice(read.screen);
  const filtered = filters.q !== '' || filters.status !== 'all';
  const now = new Date();
  const order = useMemo(() => (visible ? readingOrder(visible.sections) : []), [visible?.sections]);
  const [reading, setReading] = useState<{ start: number; open: boolean; key: number }>();
  // A refresh replaces the loaded pages with the first one, so the list reloads only once the reader closes, and only after it changed something.
  const changed = useRef(false);
  const open = useRef(false);
  // A publish that lands after the reader closed refreshes the list at once.
  const markChanged = useCallback(() => { if (open.current) changed.current = true; else void read.refresh(); }, [read.refresh]);
  const openReader = (item: LibraryItem) => {
    changed.current = false;
    open.current = true;
    setReading((current) => ({ start: order.indexOf(item), open: true, key: (current?.key ?? 0) + 1 }));
  };
  const closeReader = () => {
    open.current = false;
    setReading((current) => current && { ...current, open: false });
    if (changed.current) void read.refresh();
  };

  if (read.screen.kind === 'signed-out') return null;
  return (
    <View style={[styles.screen, { backgroundColor: theme.bg }]}>
      <FilterBar filters={filters} setFilters={setFilters} shown={shown} />
      {notice && <Text accessibilityRole="alert" style={[styles.notice, { backgroundColor: `${theme.warn}1f`, color: theme.warn }]}>{notice}</Text>}
      {!visible && read.screen.kind === 'failed' ? (
        <Centered>
          <Text selectable style={[styles.message, { color: theme.danger }]}>{unreachable(read.screen.error) ? 'Sin conexión. Conéctate para cargar esta lista.' : `No se pudo cargar: ${read.screen.error.message}`}</Text>
          <TextButton label="Reintentar" onPress={() => void read.refresh()} />
        </Centered>
      ) : !visible ? (
        <Centered><ActivityIndicator color={theme.text3} /></Centered>
      ) : (
        <SectionList
          key={visible.key}
          sections={visible.sections}
          keyExtractor={(item) => item.artifactId}
          stickySectionHeadersEnabled={false}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          refreshControl={<RefreshControl refreshing={read.screen.kind === 'loading'} onRefresh={() => void read.refresh()} tintColor={theme.text3} />}
          onEndReached={loadMore}
          onEndReachedThreshold={0.5}
          ListEmptyComponent={
            <View style={styles.empty}>
              <Text style={[styles.message, { color: theme.text2 }]}>{filtered ? 'No hay artefactos con estos filtros.' : 'Aún no hay artefactos aquí.'}</Text>
              {filtered && <TextButton label="Limpiar filtros" onPress={() => setFilters({ ...filters, status: 'all', q: '' })} />}
            </View>
          }
          ListFooterComponent={pages && <Footer tail={pages.tail} retry={retry} />}
          renderSectionHeader={({ section }) => <GroupHeader section={section} tone={section.project ? tone(section.project) : undefined} />}
          renderItem={({ item }) => <Row item={item} now={now} onOpen={openReader} />}
        />
      )}
      <Modal visible={reading?.open ?? false} animationType="slide" presentationStyle="fullScreen" onRequestClose={closeReader}>
        {reading && (
          <Reader
            key={reading.key}
            list={{ items: order, tail: pages?.tail ?? { kind: 'end' }, total: data?.counts[filters.status] ?? 0, tone, loadMore, retry }}
            start={reading.start}
            onChanged={markChanged}
            onClose={closeReader}
          />
        )}
      </Modal>
    </View>
  );
}

function FilterBar({ filters, setFilters, shown }: { filters: Filters; setFilters: (filters: Filters) => void; shown: Shown | undefined }) {
  const theme = useTheme();
  const dark = useColorScheme() === 'dark';
  const [text, setText] = useState(filters.q);
  const pushed = useRef(filters.q);
  const [picking, setPicking] = useState(false);
  const counts = tabCounts(shown, filters);
  const choices = shown ? scopeChoices(shown.page) : [];
  const current = choices.find((choice) => sameScope(choice.scope, filters.scope));

  useEffect(() => {
    if (filters.q === pushed.current) return;
    pushed.current = filters.q;
    setText(filters.q);
  }, [filters.q]);
  useEffect(() => {
    const q = text.trim();
    if (q === pushed.current) return;
    const timer = setTimeout(() => {
      pushed.current = q;
      setFilters({ ...filters, q });
    }, debounceMs);
    return () => clearTimeout(timer);
  }, [text, filters]);

  return (
    <View style={[styles.filters, { borderBottomColor: theme.borderSubtle }]}>
      <View accessibilityRole="tablist" accessibilityLabel="Filtrar por publicación" style={[styles.tabs, { backgroundColor: theme.bgSunken }]}>
        {statusTabs.map((tab) => {
          const active = filters.status === tab.value;
          const count = counts?.[tab.value];
          return (
            <Pressable key={tab.value} accessibilityRole="tab" accessibilityState={{ selected: active }} accessibilityLabel={count === undefined ? tab.label : `${tab.label} (${count})`} onPress={() => setFilters({ ...filters, status: tab.value })} style={[styles.tab, active && { backgroundColor: theme.bgRaised }]}>
              <Text numberOfLines={1} style={[styles.tabLabel, { color: active ? theme.text : theme.text2 }, active && styles.strong]}>{tab.label}</Text>
              <Text style={[styles.tabCount, { color: active ? theme.text2 : theme.text3 }]}>{count ?? ' '}</Text>
            </Pressable>
          );
        })}
      </View>
      <View style={styles.line}>
        <Pressable accessibilityRole="button" accessibilityLabel={`Proyecto: ${scopeLabel(filters.scope)}`} onPress={() => setPicking(true)} style={[styles.picker, { borderColor: theme.border, backgroundColor: theme.bgRaised }]}>
          {filters.scope.kind !== 'all' && <Dot scope={filters.scope} tone={current?.tone} />}
          <Text numberOfLines={1} style={[styles.pickerLabel, { color: theme.text }]}>{filters.scope.kind === 'all' ? 'Todos' : scopeLabel(filters.scope)}</Text>
          {current && <Text style={[styles.small, { color: theme.text3 }]}>{current.count}</Text>}
          <Text style={{ color: theme.text3 }}>▾</Text>
        </Pressable>
        <TextInput
          value={text}
          onChangeText={setText}
          placeholder={filters.scope.kind === 'all' ? 'Buscar artefactos…' : `Buscar en ${scopeLabel(filters.scope)}…`}
          maxLength={256}
          placeholderTextColor={theme.text3}
          accessibilityLabel="Buscar en la lista"
          returnKeyType="search"
          autoCapitalize="none"
          autoCorrect={false}
          clearButtonMode="while-editing"
          keyboardAppearance={dark ? 'dark' : 'light'}
          style={[styles.search, { backgroundColor: theme.bgRaised, borderColor: theme.border, color: theme.text }]}
        />
      </View>
      <ProjectSheet visible={picking} choices={choices} selected={filters.scope} onClose={() => setPicking(false)} onPick={(scope) => { setPicking(false); setFilters({ ...filters, scope }); }} />
    </View>
  );
}

function ProjectSheet({ visible, choices, selected, onClose, onPick }: { visible: boolean; choices: readonly ScopeChoice[]; selected: Scope; onClose: () => void; onPick: (scope: Scope) => void }) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable accessibilityLabel="Cerrar" style={[styles.scrim, { backgroundColor: theme.scrim }]} onPress={onClose} />
      <View style={[styles.sheet, { backgroundColor: theme.bgRaised, paddingBottom: insets.bottom + 8 }]}>
        <View style={[styles.grabber, { backgroundColor: theme.borderStrong }]} />
        <View style={styles.sheetHead}>
          <Text style={[styles.sheetTitle, { color: theme.text }]}>Proyecto</Text>
          <TextButton label="Listo" onPress={onClose} />
        </View>
        <FlatList
          data={choices}
          keyExtractor={({ scope }) => (scope.kind === 'project' ? `project:${scope.name}` : scope.kind)}
          renderItem={({ item: choice }) => {
            const active = sameScope(choice.scope, selected);
            return (
              <Pressable accessibilityRole="button" accessibilityState={{ selected: active }} accessibilityLabel={`${choice.label} (${choice.count})`} onPress={() => onPick(choice.scope)} style={[styles.choice, { borderBottomColor: theme.borderSubtle }, active && { backgroundColor: theme.bgHover }]}>
                <Dot scope={choice.scope} tone={choice.tone} />
                <Text numberOfLines={1} style={[styles.choiceLabel, { color: theme.text }, active && styles.strong]}>{choice.label}</Text>
                <Text style={{ color: theme.text3 }}>{choice.count}</Text>
                <Text style={[styles.check, { color: theme.accent }]}>{active ? '✓' : ''}</Text>
              </Pressable>
            );
          }}
        />
      </View>
    </Modal>
  );
}

function Dot({ scope, tone }: { scope: Scope; tone: ProjectTone | undefined }) {
  const theme = useTheme();
  if (scope.kind !== 'project') return <View style={[styles.dot, styles.outlined, scope.kind === 'all' && styles.square, { borderColor: theme.text3 }]} />;
  return <View style={[styles.dot, { backgroundColor: tone ? theme[tone] : theme.text3 }]} />;
}

function GroupHeader({ section, tone }: { section: Section; tone: ProjectTone | undefined }) {
  const theme = useTheme();
  if (section.project === undefined) return null;
  return (
    <View accessibilityRole="header" style={styles.group}>
      <View style={[styles.dot, { backgroundColor: tone ? theme[tone] : theme.text3 }]} />
      <Text numberOfLines={1} style={[styles.groupTitle, { color: theme.text2 }]}>{section.project ?? 'Sin proyecto'}</Text>
    </View>
  );
}

function Row({ item, now, onOpen }: { item: LibraryItem; now: Date; onOpen: (item: LibraryItem) => void }) {
  const theme = useTheme();
  const state = item.publication.state;
  const color = stateColor(theme, state);
  return (
    <Pressable accessibilityRole="link" onPress={() => onOpen(item)} style={({ pressed }) => [styles.row, { borderBottomColor: theme.borderSubtle }, pressed && { backgroundColor: theme.bgHover }]}>
      <View style={styles.titleLine}>
        <Text numberOfLines={2} style={[styles.title, { color: theme.text }]}>{item.title}</Text>
        <Text style={[styles.small, { color: theme.text3 }]}>{relativeTime(new Date(item.head.createdAt), now)}</Text>
      </View>
      <View style={styles.meta}>
        <View style={styles.state}>
          <View style={[styles.stateDot, { backgroundColor: color }]} />
          <Text style={[styles.small, { color }]}>{publicationLabels[state]}</Text>
        </View>
        <Text style={[styles.small, { color: theme.text2 }]}>Rev. {item.head.sequence}</Text>
        <Text style={[styles.kind, { color: theme.text3, borderColor: theme.border }]}>{kindLabels[item.kind]}</Text>
      </View>
    </Pressable>
  );
}

function Footer({ tail, retry }: { tail: Tail; retry: () => void }) {
  const theme = useTheme();
  if (tail.kind === 'loading') return <ActivityIndicator color={theme.text3} style={styles.footer} />;
  if (tail.kind !== 'failed') return null;
  return (
    <View style={styles.footer}>
      <Text style={[styles.message, { color: theme.danger }]}>{moreArtifactsFailure(tail.error)}</Text>
      <TextButton label="Reintentar" onPress={retry} />
    </View>
  );
}

function TextButton({ label, onPress }: { label: string; onPress: () => void }) {
  const theme = useTheme();
  return <Pressable accessibilityRole="button" hitSlop={8} onPress={onPress}><Text style={[styles.button, { color: theme.accent }]}>{label}</Text></Pressable>;
}

function Centered({ children }: { children: ReactNode }) {
  return <View style={styles.center}>{children}</View>;
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  strong: { fontWeight: '600' },
  small: { fontSize: 12 },
  filters: { gap: 8, paddingHorizontal: 16, paddingTop: 10, paddingBottom: 10, borderBottomWidth: StyleSheet.hairlineWidth },
  tabs: { flexDirection: 'row', gap: 2, borderRadius: 8, padding: 3 },
  tab: { flex: 1, alignItems: 'center', borderRadius: 6, paddingVertical: 5 },
  tabLabel: { fontSize: 12 },
  tabCount: { fontSize: 11 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  picker: { flexDirection: 'row', alignItems: 'center', gap: 6, maxWidth: 170, borderWidth: StyleSheet.hairlineWidth, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8 },
  pickerLabel: { flexShrink: 1, fontSize: 14 },
  search: { flex: 1, borderWidth: StyleSheet.hairlineWidth, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8, fontSize: 15 },
  notice: { paddingHorizontal: 16, paddingVertical: 10, fontSize: 13 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 24 },
  message: { textAlign: 'center', fontSize: 14 },
  button: { fontSize: 15, fontWeight: '600' },
  empty: { alignItems: 'center', gap: 12, padding: 24 },
  group: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, paddingTop: 18, paddingBottom: 6 },
  groupTitle: { flexShrink: 1, fontSize: 13, fontWeight: '600' },
  dot: { width: 8, height: 8, borderRadius: 3 },
  outlined: { borderWidth: 1.5, backgroundColor: 'transparent' },
  square: { borderRadius: 0 },
  row: { gap: 6, paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  titleLine: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  title: { flex: 1, fontSize: 16, fontWeight: '500' },
  meta: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 10 },
  state: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  stateDot: { width: 7, height: 7, borderRadius: 4 },
  kind: { fontSize: 11, borderWidth: StyleSheet.hairlineWidth, borderRadius: 5, paddingHorizontal: 5, paddingVertical: 1 },
  footer: { alignItems: 'center', gap: 8, padding: 16 },
  scrim: { flex: 1 },
  sheet: { maxHeight: '75%', borderTopLeftRadius: 14, borderTopRightRadius: 14, paddingTop: 8 },
  grabber: { alignSelf: 'center', width: 36, height: 5, borderRadius: 3 },
  sheetHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 10 },
  sheetTitle: { fontSize: 17, fontWeight: '600' },
  choice: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 14, borderBottomWidth: StyleSheet.hairlineWidth },
  choiceLabel: { flex: 1, fontSize: 16 },
  check: { width: 16, fontSize: 16 },
});
