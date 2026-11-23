import { useState } from 'react';
import { FlatList, Modal, RefreshControl, StyleSheet, Text } from 'react-native';
import { artifacts } from '../../src/api.ts';
import { Reader, type ReaderList } from '../../src/artifact-reader.tsx';
import { ListRow } from '../../src/list-row.tsx';
import { sharedRows } from '../../src/reader.ts';
import { ScreenView } from '../../src/screen-view.tsx';
import { useTheme } from '../../src/theme.ts';
import { useRead } from '../../src/use-read.ts';

const noMorePages = () => Promise.resolve({ items: [], nextCursor: null });

export default function Shared() {
  const theme = useTheme();
  const read = useRead(['artifacts.listSharedWithMe'], () => artifacts.listSharedWithMe());
  const [reading, setReading] = useState<{ key: number; open: boolean; start: number; list: ReaderList }>();
  const refresh = () => void read.refresh();
  const closeReader = () => setReading((current) => current && { ...current, open: false });
  const openReader = (rows: ReaderList['rows'], start: number) => setReading((current) => ({ key: (current?.key ?? 0) + 1, open: true, start, list: { rows, total: rows.items.length, fetchPage: noMorePages } }));
  const now = new Date();
  return (
    <>
      <ScreenView read={read}>
        {(list) => {
          const rows = sharedRows(list.items);
          return (
            <FlatList
              data={rows.items}
              keyExtractor={(row) => row.item.artifactId}
              contentContainerStyle={rows.items.length ? undefined : styles.emptyContainer}
              refreshControl={<RefreshControl refreshing={read.screen.kind === 'loading'} onRefresh={refresh} tintColor={theme.text3} />}
              ListEmptyComponent={
                <Text style={[styles.empty, { color: theme.text2 }]}>
                  Nadie ha compartido artefactos contigo todavía. Cuando alguien comparta uno con tu correo, recibirás una invitación por correo y el artefacto aparecerá aquí.
                </Text>
              }
              renderItem={({ item: row, index }) => <ListRow row={row} now={now} onOpen={() => openReader(rows, index)} />}
            />
          );
        }}
      </ScreenView>
      <Modal visible={reading?.open ?? false} animationType="slide" presentationStyle="fullScreen" onRequestClose={closeReader}>
        {reading && <Reader key={reading.key} list={reading.list} start={reading.start} onChanged={refresh} onClose={closeReader} />}
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  emptyContainer: { flexGrow: 1, justifyContent: 'center' },
  empty: { padding: 24, fontSize: 15, textAlign: 'center' },
});
