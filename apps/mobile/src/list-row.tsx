import { Pressable, StyleSheet, Text, View } from 'react-native';
import { markChosen } from './open-timing.ts';
import { publicationLabels, type PublicationState } from './library.ts';
import type { ReaderRow } from './reader.ts';
import { kindLabels, relativeTime } from './reading-list.ts';
import { stateColor, useTheme } from './theme.ts';

export function ListRow({ row, now, onOpen }: { row: ReaderRow; now: Date; onOpen: () => void }) {
  const theme = useTheme();
  const { item } = row;
  return (
    <Pressable testID="list-row" accessibilityRole="link" onPress={() => { markChosen('tap'); onOpen(); }} style={({ pressed }) => [styles.row, { borderBottomColor: theme.borderSubtle }, pressed && { backgroundColor: theme.bgHover }]}>
      <View style={styles.titleLine}>
        <Text numberOfLines={2} style={[styles.title, { color: theme.text }]}>{item.title}</Text>
        {row.access === 'owner' && <Text style={[styles.small, { color: theme.text3 }]}>{relativeTime(new Date(row.item.head.createdAt), now)}</Text>}
      </View>
      <View style={styles.meta}>
        {row.access === 'owner' ? (
          <>
            <StateLabel state={row.item.publication.state} />
            <Text style={[styles.small, { color: theme.text2 }]}>Rev. {row.item.head.sequence}</Text>
            <Text style={[styles.kind, { color: theme.text3, borderColor: theme.border }]}>{kindLabels[row.item.kind]}</Text>
          </>
        ) : (
          <>
            <StateLabel state="published" />
            <Text numberOfLines={1} style={[styles.small, styles.shrink, { color: theme.text2 }]}>Compartido por {row.item.ownerName}</Text>
          </>
        )}
      </View>
    </Pressable>
  );
}

export function StateLabel({ state }: { state: PublicationState }) {
  const theme = useTheme();
  const color = stateColor(theme, state);
  return (
    <View style={styles.state}>
      <View style={[styles.stateDot, { backgroundColor: color }]} />
      <Text style={[styles.small, { color }]}>{publicationLabels[state]}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  small: { fontSize: 12 },
  shrink: { flexShrink: 1 },
  row: { gap: 6, paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  titleLine: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  title: { flex: 1, fontSize: 16, fontWeight: '500' },
  meta: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 10 },
  state: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  stateDot: { width: 7, height: 7, borderRadius: 4 },
  kind: { fontSize: 11, borderWidth: StyleSheet.hairlineWidth, borderRadius: 5, paddingHorizontal: 5, paddingVertical: 1 },
});
