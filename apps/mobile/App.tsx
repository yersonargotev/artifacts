import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { Button, FlatList, SafeAreaView, StyleSheet, Text, View } from 'react-native';
import { artifacts } from './src/api.ts';
import { signedIn, signIn, signOut } from './src/session.ts';

type Item = { id: string; title: string };
type State = { kind: 'loading' } | { kind: 'signed-out'; error?: string } | { kind: 'ready'; who: string; items: Item[] } | { kind: 'failed'; error: string };

const message = (error: unknown) => error instanceof Error ? `${error.name}: ${error.message}` : String(error);

export default function App() {
  const [state, setState] = useState<State>({ kind: 'loading' });

  async function load() {
    setState({ kind: 'loading' });
    try {
      if (!await signedIn()) return setState({ kind: 'signed-out' });
      const [identity, list] = await Promise.all([artifacts.identity(), artifacts.list({ limit: 25 })]);
      setState({ kind: 'ready', who: identity.userId, items: list.items.map((item) => ({ id: item.artifactId, title: item.title })) });
    } catch (error) {
      setState({ kind: 'failed', error: message(error) });
    }
  }

  useEffect(() => { void load(); }, []);

  return (
    <SafeAreaView style={styles.screen}>
      <StatusBar style="auto" />
      {state.kind === 'loading' && <Text>Loading…</Text>}
      {state.kind === 'signed-out' && (
        <View style={styles.center}>
          {state.error && <Text selectable style={styles.error}>{state.error}</Text>}
          <Button title="Sign in" onPress={() => signIn().then(load, (error: unknown) => setState({ kind: 'signed-out', error: message(error) }))} />
        </View>
      )}
      {state.kind === 'failed' && (
        <View style={styles.center}>
          <Text selectable style={styles.error}>{state.error}</Text>
          <Button title="Retry" onPress={load} />
          <Button title="Sign out" onPress={() => signOut().then(load)} />
        </View>
      )}
      {state.kind === 'ready' && (
        <FlatList
          data={state.items}
          keyExtractor={(item) => item.id}
          ListHeaderComponent={<Text style={styles.header}>{state.items.length} artifacts · {state.who}</Text>}
          renderItem={({ item }) => <Text style={styles.row}>{item.title}</Text>}
          ListFooterComponent={<Button title="Sign out" onPress={() => signOut().then(load)} />}
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 24 },
  error: { color: '#b00020' },
  header: { padding: 16, fontWeight: '600' },
  row: { paddingHorizontal: 16, paddingVertical: 12 },
});
