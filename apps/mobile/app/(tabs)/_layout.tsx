import { router, Tabs } from 'expo-router';
import { SymbolView, type SymbolViewProps } from 'expo-symbols';
import type { ColorValue } from 'react-native';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { initials } from '../../src/account.ts';
import { useTheme } from '../../src/theme.ts';
import { useAccountName } from '../../src/use-account.ts';

function AccountButton() {
  const theme = useTheme();
  const letters = initials(useAccountName() ?? '');
  return (
    <Pressable accessibilityRole="button" accessibilityLabel="Cuenta" hitSlop={8} onPress={() => router.push('/settings')} style={styles.account}>
      {letters
        ? <View style={[styles.avatar, { backgroundColor: theme.accent }]}><Text style={[styles.initials, { color: theme.onAccent }]}>{letters}</Text></View>
        : <SymbolView name={{ ios: 'person.crop.circle', android: 'account_circle' }} size={26} tintColor={theme.accent} />}
    </Pressable>
  );
}

type TabSymbol = { outline: SymbolViewProps['name']; filled: SymbolViewProps['name'] };

const tabIcon = ({ outline, filled }: TabSymbol) => ({ focused, color, size }: { focused: boolean; color: ColorValue; size: number }) => (
  <SymbolView name={focused ? filled : outline} size={size} tintColor={color} />
);

const readIcon = tabIcon({ outline: { ios: 'book', android: 'menu_book' }, filled: { ios: 'book.fill', android: 'menu_book' } });
const sharedIcon = tabIcon({ outline: { ios: 'person.2', android: 'group' }, filled: { ios: 'person.2.fill', android: 'group' } });

export default function TabsLayout() {
  const theme = useTheme();
  return (
    <Tabs
      screenOptions={{
        headerRight: () => <AccountButton />,
        headerStyle: { backgroundColor: theme.bgChrome },
        headerTintColor: theme.text,
        tabBarStyle: { backgroundColor: theme.bgChrome, borderTopColor: theme.border },
        tabBarActiveTintColor: theme.accent,
        tabBarInactiveTintColor: theme.text3,
        sceneStyle: { backgroundColor: theme.bg },
      }}
    >
      <Tabs.Screen name="index" options={{ title: 'Leer', tabBarIcon: readIcon }} />
      <Tabs.Screen name="shared" options={{ title: 'Compartidos conmigo', tabBarIcon: sharedIcon }} />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  account: { paddingHorizontal: 16 },
  avatar: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  initials: { fontSize: 12, fontWeight: '600' },
});
