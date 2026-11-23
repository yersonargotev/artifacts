import type { ListSharesResult, Share } from '@yargote/artifacts-client';
import { randomUUID } from 'expo-crypto';
import { useRef, useState } from 'react';
import { ActivityIndicator, Alert, Button, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { artifacts } from './api.ts';
import { cachedOf, unreachable } from './screen.ts';
import { endSession } from './session.ts';
import { busy, message, next, send as sendWrite, type Intent, type ShareWrite, type ShareWriteEvent } from './shares.ts';
import { useTheme } from './theme.ts';
import type { Read } from './use-read.ts';

// The caller owns the share list read, so its refresh reloads the list too.
export function SharesSection({ artifactId, published, read }: { artifactId: string; published: boolean; read: Read<ListSharesResult> }) {
  const theme = useTheme();
  const [write, setWrite] = useState<ShareWrite>({ kind: 'idle' });
  const [email, setEmail] = useState('');
  const [notify, setNotify] = useState(false);
  const current = useRef(write);

  const act = (event: ShareWriteEvent) => {
    const previous = current.current;
    const updated = next(previous, event);
    current.current = updated;
    setWrite(updated);
    if (updated.kind === 'sending' && previous.kind !== 'sending') void send(updated.intent);
  };

  const send = async (intent: Intent) => {
    const event = await sendWrite(artifacts, artifactId, intent);
    if (event.kind === 'refused' && event.error.kind === 'signed-out') return endSession(event.error.notice);
    act(event);
    if (event.kind === 'sent') {
      if (intent.kind === 'share') setEmail('');
      void read.refresh();
    }
  };

  const ask = (share: Share) => {
    act({ kind: 'ask', share, requestId: randomUUID() });
    Alert.alert('Quitar acceso', `${share.value} dejará de poder abrir este artefacto.`, [
      { text: 'Cancelar', style: 'cancel', onPress: () => act({ kind: 'cancel' }) },
      { text: 'Quitar', style: 'destructive', onPress: () => act({ kind: 'confirm' }) },
    ], { cancelable: true, onDismiss: () => act({ kind: 'cancel' }) });
  };

  const shown = message(write);
  const locked = busy(write);
  return (
    <View style={[styles.section, { borderBottomColor: theme.borderSubtle }]}>
      <Text style={[styles.heading, { color: theme.text }]}>Personas con acceso</Text>
      {!published && <Text style={[styles.help, { color: theme.text2 }]}>Las personas invitadas podrán verlo cuando lo publiques.</Text>}
      <TextInput
        style={[styles.input, { borderColor: theme.border, color: theme.text }]}
        placeholderTextColor={theme.text3}
        value={email}
        onChangeText={setEmail}
        placeholder="Correo electrónico"
        accessibilityLabel="Correo electrónico"
        autoCapitalize="none"
        autoComplete="email"
        autoCorrect={false}
        keyboardType="email-address"
        returnKeyType="send"
        editable={!locked}
        onSubmitEditing={() => act({ kind: 'share', email, notify, requestId: randomUUID() })}
      />
      <View style={styles.line}>
        <Switch value={notify} onValueChange={setNotify} disabled={locked} />
        <Text style={[styles.value, { color: theme.text }]}>Avisar por correo</Text>
      </View>
      <View style={styles.line}>
        <Button title="Dar acceso" disabled={locked} onPress={() => act({ kind: 'share', email, notify, requestId: randomUUID() })} />
        {write.kind === 'sending' && <ActivityIndicator />}
      </View>
      {shown && <Text accessibilityRole={shown.tone === 'alert' ? 'alert' : 'text'} style={{ color: shown.tone === 'alert' ? theme.danger : theme.ok }}>{shown.text}</Text>}
      <ShareList read={read} locked={locked} ask={ask} />
    </View>
  );
}

// The caller shows the offline banner, so the list shows only what it last saw, or why it has nothing to show.
function ShareList({ read: { screen, refresh }, locked, ask }: { read: Read<ListSharesResult>; locked: boolean; ask: (share: Share) => void }) {
  const theme = useTheme();
  const items = cachedOf(screen)?.data.items;
  if (screen.kind === 'signed-out') return null;
  if (!items && screen.kind === 'failed') {
    return (
      <View style={styles.line}>
        <Text style={[styles.email, { color: theme.danger }]}>{unreachable(screen.error) ? 'Sin conexión. No se pudo cargar quién tiene acceso.' : `No se pudo cargar quién tiene acceso: ${screen.error.message}`}</Text>
        <Button title="Reintentar" onPress={() => void refresh()} />
      </View>
    );
  }
  if (!items) return <ActivityIndicator />;
  if (items.length === 0) return <Text style={[styles.help, { color: theme.text2 }]}>Todavía no has dado acceso a otras personas.</Text>;
  return items.map((share) => (
    <View key={share.shareId} style={styles.row}>
      <Text selectable style={[styles.value, styles.email, { color: theme.text }]}>{share.value}</Text>
      <Button title="Quitar" disabled={locked} accessibilityLabel={`Quitar acceso a ${share.value}`} onPress={() => ask(share)} />
    </View>
  ));
}

const styles = StyleSheet.create({
  section: { gap: 8, paddingHorizontal: 16, paddingVertical: 14, borderBottomWidth: StyleSheet.hairlineWidth },
  heading: { fontSize: 15, fontWeight: '600' },
  help: { fontSize: 13 },
  input: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8, fontSize: 15 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  value: { fontSize: 15 },
  email: { flexShrink: 1 },
});
