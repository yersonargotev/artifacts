import { randomUUID } from 'expo-crypto';
import { useRef, useState } from 'react';
import { ActivityIndicator, Button, StyleSheet, Text, View } from 'react-native';
import { artifacts } from './api.ts';
import type { Detail } from './detail.ts';
import { nextPublish, publishFailure, publishIntent, startPublish, type Publish, type PublishEvent } from './publish.ts';
import { failure } from './screen.ts';
import { endSession } from './session.ts';
import { useTheme } from './theme.ts';

const failureNotice = (state: Extract<Publish, { kind: 'failed' }>) => ({
  offline: 'Sin conexión. No se pudo publicar; reintenta cuando vuelvas a tener conexión.',
  conflict: 'La publicación cambió desde que abriste este detalle, así que no se publicó. Se recargó el detalle; revísalo antes de publicar de nuevo.',
  rejected: `No se pudo publicar: ${state.error.message}`,
})[state.reason];

export function usePublish(refresh: () => Promise<void>) {
  const [state, setState] = useState<Publish>({ kind: 'idle' });
  // Two taps can land before React re-renders, so the guard reads the state synchronously.
  const current = useRef(state);
  const dispatch = (event: PublishEvent) => {
    current.current = nextPublish(current.current, event);
    setState(current.current);
  };
  const send = async (event: PublishEvent) => {
    const { state: updated, request } = startPublish(current.current, event);
    current.current = updated;
    setState(updated);
    if (!request) return;
    try {
      dispatch({ kind: 'published', publication: await artifacts.publish(request.input) });
      await refresh();
    } catch (error) {
      const outcome = failure(error);
      if (outcome.kind === 'unauthorized') return endSession(outcome.notice);
      dispatch({ kind: 'failed', error: outcome.error });
      if (publishFailure(outcome.error) === 'conflict') await refresh();
    }
  };
  return { state, dispatch, send };
}

export function PublishAction({ artifact, refresh }: { artifact: Detail['artifact']; refresh: () => Promise<void> }) {
  const theme = useTheme();
  const { state, dispatch, send } = usePublish(refresh);
  const ask = () => {
    const intent = publishIntent(artifact, randomUUID());
    if (intent) dispatch({ kind: 'asked', intent });
  };
  const publishable = artifact.publication?.revisionId !== artifact.headRevisionId;
  switch (state.kind) {
    case 'confirming':
      return (
        <View style={styles.box}>
          <Text style={[styles.text, { color: theme.text }]}>¿Publicar la revisión {state.intent.sequence}? Quien abra la publicación verá esta versión.</Text>
          <View style={styles.buttons}>
            <Button title="Cancelar" onPress={() => dispatch({ kind: 'cancelled' })} />
            <Button title="Publicar" onPress={() => void send({ kind: 'confirmed' })} />
          </View>
        </View>
      );
    case 'sending':
      return <View style={styles.buttons}><ActivityIndicator /><Text style={[styles.text, { color: theme.text }]}>Publicando la revisión {state.intent.sequence}…</Text></View>;
    case 'failed':
      return (
        <View style={styles.box}>
          <Text accessibilityRole="alert" style={{ color: theme.danger }}>{failureNotice(state)}</Text>
          {state.reason === 'conflict'
            ? publishable && <Button title="Publicar la última revisión" onPress={ask} />
            : <View style={styles.buttons}><Button title="Cancelar" onPress={() => dispatch({ kind: 'cancelled' })} /><Button title="Reintentar" onPress={() => void send({ kind: 'retried' })} /></View>}
        </View>
      );
    case 'done':
    case 'idle':
      return (
        <View style={styles.box}>
          {state.kind === 'done' && <Text accessibilityRole="alert" style={{ color: theme.ok }}>Se publicó la revisión {state.sequence}.</Text>}
          {publishable && <Button title="Publicar la última revisión" onPress={ask} />}
        </View>
      );
  }
}

const styles = StyleSheet.create({
  box: { gap: 8 },
  buttons: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  text: { fontSize: 15 },
});
