import Constants from 'expo-constants';
import * as WebBrowser from 'expo-web-browser';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { appearanceChoices } from '../src/appearance.ts';
import { signOut } from '../src/session.ts';
import { useTheme } from '../src/theme.ts';
import { useAccountName } from '../src/use-account.ts';
import { chooseAppearance, useAppearance } from '../src/use-appearance.ts';

const panelUrl = process.env.EXPO_PUBLIC_ARTIFACTS_PANEL_URL ?? 'https://artifacts.sparkydevs.com';

function Section({ title, children }: { title: string; children: ReactNode }) {
  const theme = useTheme();
  return (
    <View style={styles.section}>
      <Text style={[styles.sectionTitle, { color: theme.text3 }]}>{title}</Text>
      <View style={[styles.card, { backgroundColor: theme.bgChrome, borderColor: theme.border }]}>{children}</View>
    </View>
  );
}

export default function Settings() {
  const theme = useTheme();
  const name = useAccountName();
  const appearance = useAppearance();
  return (
    <View style={[styles.sheet, { backgroundColor: theme.bg }]}>
      <Text accessibilityRole="header" style={[styles.title, { color: theme.text }]}>Ajustes</Text>
      <Section title="Cuenta">
        {name !== undefined && <Text style={[styles.row, { color: theme.text }]}>{name}</Text>}
        <Pressable accessibilityRole="button" onPress={() => void signOut()} style={styles.rowPressable}>
          <Text style={[styles.row, { color: theme.danger }]}>Cerrar sesión</Text>
        </Pressable>
      </Section>
      <Section title="Apariencia">
        <View accessibilityRole="radiogroup" style={[styles.segments, { borderColor: theme.border }]}>
          {appearanceChoices.map(({ choice, label }) => {
            const selected = choice === appearance;
            return (
              <Pressable
                key={choice}
                accessibilityRole="radio"
                accessibilityLabel={label}
                accessibilityState={{ selected }}
                onPress={() => void chooseAppearance(choice)}
                style={[styles.segment, selected && { backgroundColor: theme.accent }]}
              >
                <Text style={[styles.segmentLabel, { color: selected ? theme.onAccent : theme.text }]}>{label}</Text>
              </Pressable>
            );
          })}
        </View>
      </Section>
      <Section title="Acerca de">
        <Text style={[styles.row, { color: theme.text }]}>Versión {Constants.expoConfig?.version ?? 'desconocida'}</Text>
        <Pressable accessibilityRole="link" onPress={() => void WebBrowser.openBrowserAsync(panelUrl)} style={styles.rowPressable}>
          <Text style={[styles.row, { color: theme.accent }]}>Abrir el panel web</Text>
        </Pressable>
      </Section>
    </View>
  );
}

const styles = StyleSheet.create({
  sheet: { paddingHorizontal: 16, paddingTop: 24, paddingBottom: 16, gap: 20 },
  title: { fontSize: 20, fontWeight: '600' },
  section: { gap: 6 },
  sectionTitle: { fontSize: 13, fontWeight: '600', textTransform: 'uppercase' },
  card: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 4 },
  row: { fontSize: 16, paddingVertical: 10 },
  rowPressable: { alignSelf: 'stretch' },
  segments: { flexDirection: 'row', borderWidth: StyleSheet.hairlineWidth, borderRadius: 8, marginVertical: 10, overflow: 'hidden' },
  segment: { flex: 1, alignItems: 'center', paddingVertical: 8 },
  segmentLabel: { fontSize: 15 },
});
