// 共通の小さなUI部品と配色。
import type { ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View, type ViewStyle } from 'react-native';

export const C = {
  bg: '#f5f6f4',
  card: '#ffffff',
  text: '#1d2321',
  sub: '#5d6763',
  line: '#dfe3e0',
  accent: '#1f7a5a',
  accentSoft: '#e3f1eb',
  warn: '#a35b00',
  warnSoft: '#fff3e0',
  danger: '#b3261e',
  route: { theoretical: '#5b6b9a', personal: '#1f7a5a', scenic: '#c2551b' } as Record<string, string>,
};

export function Button({
  title,
  onPress,
  kind = 'primary',
  disabled,
  loading,
  style,
}: {
  title: string;
  onPress: () => void;
  kind?: 'primary' | 'secondary' | 'danger';
  disabled?: boolean;
  loading?: boolean;
  style?: ViewStyle;
}) {
  const bg = kind === 'primary' ? C.accent : kind === 'danger' ? C.danger : C.card;
  const fg = kind === 'secondary' ? C.accent : '#fff';
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      disabled={disabled || loading}
      style={({ pressed }) => [
        styles.btn,
        { backgroundColor: bg, opacity: disabled ? 0.45 : pressed ? 0.8 : 1 },
        kind === 'secondary' && { borderWidth: 1, borderColor: C.accent },
        style,
      ]}
    >
      {loading ? <ActivityIndicator color={fg} /> : <Text style={[styles.btnText, { color: fg }]}>{title}</Text>}
    </Pressable>
  );
}

export function Card({ children, style }: { children: ReactNode; style?: ViewStyle }) {
  return <View style={[styles.card, style]}>{children}</View>;
}

export function Note({ children, kind = 'info' }: { children: ReactNode; kind?: 'info' | 'warn' | 'error' }) {
  const bg = kind === 'info' ? C.accentSoft : kind === 'warn' ? C.warnSoft : '#fdecea';
  const fg = kind === 'info' ? C.accent : kind === 'warn' ? C.warn : C.danger;
  return (
    <View style={[styles.note, { backgroundColor: bg }]}>
      <Text style={{ color: fg, fontSize: 13, lineHeight: 19 }}>{children}</Text>
    </View>
  );
}

export function Row({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.row}>
      <Text style={styles.rowLabel}>{label}</Text>
      <Text style={styles.rowValue}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  btn: { minHeight: 48, borderRadius: 10, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16 },
  btnText: { fontSize: 16, fontWeight: '700' },
  card: { backgroundColor: C.card, borderRadius: 12, padding: 14, borderWidth: 1, borderColor: C.line },
  note: { borderRadius: 8, padding: 10 },
  row: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 4 },
  rowLabel: { color: C.sub, fontSize: 14 },
  rowValue: { color: C.text, fontSize: 14, fontWeight: '600', fontVariant: ['tabular-nums'] },
});
