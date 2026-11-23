import type { SearchHit } from '@yargote/artifacts-contracts';
import { Link, router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Button, FlatList, Pressable, RefreshControl, StyleSheet, Text, TextInput, View, useColorScheme } from 'react-native';
import { artifacts } from '../../src/api.ts';
import type { Tail } from '../../src/pages.ts';
import { debounceMs, moreFailure, queryParam, searchFailure, snippetParts } from '../../src/search.ts';
import { useTheme } from '../../src/theme.ts';
import { usePages } from '../../src/use-pages.ts';
import { searchLimit, useSearch } from '../../src/use-search.ts';

export default function Search() {
  const theme = useTheme();
  const dark = useColorScheme() === 'dark';
  const query = queryParam(useLocalSearchParams<{ q?: string }>().q);
  const [text, setText] = useState(query);
  const pushed = useRef(query);

  // The route parameter is the searched query, so a deep link and typing land on the same state. Typing reaches it after a pause.
  useEffect(() => {
    if (query !== pushed.current) {
      pushed.current = query;
      setText(query);
    }
  }, [query]);
  const submit = (value: string) => {
    pushed.current = queryParam(value);
    router.setParams({ q: pushed.current === '' ? undefined : pushed.current });
  };
  useEffect(() => {
    if (queryParam(text) === pushed.current) return;
    const timer = setTimeout(() => submit(text), debounceMs);
    return () => clearTimeout(timer);
  }, [text]);

  const { search, retry } = useSearch(query);
  const results = search.kind === 'results' ? search : undefined;
  const { pages, loadMore, retry: retryMore } = usePages(results?.page, (cursor) => artifacts.search({ query, limit: searchLimit, cursor }));

  return (
    <View style={styles.screen}>
      <TextInput
        value={text}
        onChangeText={setText}
        onSubmitEditing={() => submit(text)}
        placeholder="Buscar en el contenido"
        accessibilityLabel="Buscar en el contenido de tus artefactos"
        returnKeyType="search"
        autoCapitalize="none"
        autoCorrect={false}
        clearButtonMode="while-editing"
        placeholderTextColor={theme.text3}
        keyboardAppearance={dark ? 'dark' : 'light'}
        style={[styles.input, { borderColor: theme.border, backgroundColor: theme.bgRaised, color: theme.text }]}
      />
      {search.kind === 'idle' && <Text style={[styles.hint, { color: theme.text2 }]}>Escribe para buscar en el contenido de tus artefactos.</Text>}
      {search.kind === 'searching' && <ActivityIndicator color={theme.text3} style={styles.footer} />}
      {search.kind === 'failed' && (
        <View style={styles.footer}>
          <Text accessibilityRole="alert" selectable style={[styles.error, { color: theme.danger }]}>{searchFailure(search.error)}</Text>
          <Button title="Reintentar" color={theme.accent} onPress={retry} />
        </View>
      )}
      {results && pages && (
        <FlatList
          data={pages.items}
          keyExtractor={(item) => item.artifactId}
          keyboardShouldPersistTaps="handled"
          refreshControl={<RefreshControl refreshing={false} onRefresh={retry} tintColor={theme.text3} />}
          onEndReached={loadMore}
          onEndReachedThreshold={0.5}
          ListEmptyComponent={<Text style={[styles.hint, { color: theme.text2 }]}>{`Ningún artefacto coincide con «${results.query}».`}</Text>}
          ListFooterComponent={<Footer tail={pages.tail} retry={retryMore} />}
          renderItem={({ item }) => <Row item={item} />}
        />
      )}
    </View>
  );
}

function Row({ item }: { item: SearchHit }) {
  const theme = useTheme();
  return (
    <Link href={{ pathname: '/artifact/[id]', params: { id: item.artifactId } }} asChild>
      <Pressable style={[styles.row, { borderBottomColor: theme.borderSubtle }]}>
        <Text style={[styles.title, { color: theme.text }]} numberOfLines={2}>{item.title}</Text>
        {item.project !== null && <Text style={[styles.project, { color: theme.text2 }]} numberOfLines={1}>{item.project}</Text>}
        <Text style={[styles.snippet, { color: theme.text2 }]} numberOfLines={3}>
          {snippetParts(item.snippet).map((part, index) => <Text key={index} style={part.match ? [styles.match, { color: theme.text, backgroundColor: `${theme.warn}33` }] : undefined}>{part.text}</Text>)}
        </Text>
      </Pressable>
    </Link>
  );
}

function Footer({ tail, retry }: { tail: Tail; retry: () => void }) {
  const theme = useTheme();
  if (tail.kind === 'loading') return <ActivityIndicator color={theme.text3} style={styles.footer} />;
  if (tail.kind !== 'failed') return null;
  return (
    <View style={styles.footer}>
      <Text style={[styles.error, { color: theme.danger }]}>{moreFailure(tail.error)}</Text>
      <Button title="Reintentar" color={theme.accent} onPress={retry} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  input: { margin: 12, borderRadius: 10, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 10, fontSize: 16 },
  hint: { padding: 24, textAlign: 'center' },
  row: { gap: 4, paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  title: { fontSize: 16, fontWeight: '500' },
  project: { fontSize: 13 },
  snippet: { fontSize: 14 },
  match: { fontWeight: '700' },
  footer: { alignItems: 'center', gap: 8, padding: 16 },
  error: { textAlign: 'center' },
});
