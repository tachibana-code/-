// S06 履歴とモデル: 走行一覧(20件ずつ)と、勾配区分ごとの自分の速さ。
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';

import { ApiError, api } from '@/api/client';
import { GRADE_LABELS, ROUTE_LABELS, type PersonalModel, type TripSummary } from '@/api/types';
import { Button, C, Card, Note } from '@/components/ui';
import { dateTime, km, minutes, speed } from '@/lib/format';

export default function History() {
  const [items, setItems] = useState<TripSummary[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [model, setModel] = useState<PersonalModel | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (reset: boolean, after: string | null) => {
    setLoading(true);
    setError(null);
    try {
      const page = await api<{ items: TripSummary[]; next_cursor: string | null }>(
        `/trips?limit=20${!reset && after ? `&cursor=${encodeURIComponent(after)}` : ''}`,
      );
      setItems((cur) => (reset ? page.items : [...cur, ...page.items]));
      setCursor(page.next_cursor);
      if (reset) setModel(await api<PersonalModel>('/me/model'));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : '読み込めませんでした。');
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      load(true, null);
    }, [load]),
  );

  const header = (
    <View style={{ gap: 12, marginBottom: 12 }}>
      {error && <Note kind="error">{error}</Note>}
      <Card>
        <Text style={styles.h2}>坂ごとのあなたの速さ</Text>
        {model ? (
          <>
            {model.classes.map((c) => (
              <View key={c.grade_class} style={styles.cls}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.clsName}>{GRADE_LABELS[c.grade_class]}</Text>
                  <Text style={styles.clsMeta}>
                    {c.personal_speed_kmh == null
                      ? `まだデータなし(一般値 ${speed(c.general_speed_kmh)})`
                      : `あなた ${speed(c.personal_speed_kmh)} ・ ${km(c.valid_distance_m)} ・ ${c.trip_count}回`}
                  </Text>
                </View>
                <View style={{ alignItems: 'flex-end' }}>
                  <Text style={styles.clsSpeed}>{speed(c.effective_speed_kmh)}</Text>
                  <View style={styles.bar}>
                    <View style={[styles.barFill, { width: `${Math.round(c.weight * 100)}%` }]} />
                  </View>
                </View>
              </View>
            ))}
            <Text style={styles.foot}>
              右の数字が予測に使う速さ、棒は個人データへの移行率(5kmかつ3回の走行で100%)です。
              時間帯や天気による違いはまだ学習していません。
              {model.updated_at ? `\n最終更新 ${dateTime(model.updated_at)}` : ''}
            </Text>
          </>
        ) : (
          <Text style={styles.foot}>読み込み中…</Text>
        )}
      </Card>
      <Text style={styles.h2}>走行履歴</Text>
    </View>
  );

  return (
    <FlatList
      contentContainerStyle={{ padding: 16 }}
      data={items}
      keyExtractor={(t) => t.trip_id}
      ListHeaderComponent={header}
      ListEmptyComponent={!loading ? <Text style={styles.foot}>まだ走行がありません。</Text> : undefined}
      renderItem={({ item }) => (
        <Pressable style={styles.trip} onPress={() => router.push(`/history/${item.trip_id}`)}>
          <View style={{ flex: 1 }}>
            <Text style={styles.date}>{dateTime(item.started_at)}</Text>
            <Text style={styles.main}>
              {km(item.distance_m)} ・ {minutes(item.actual_duration_s)}
              {item.selected_type ? ` ・ ${ROUTE_LABELS[item.selected_type]}` : ' ・ 記録のみ'}
            </Text>
          </View>
          <Text style={styles.fatigue}>{item.processing ? '集計中' : item.fatigue ? `疲労 ${item.fatigue}` : ''}</Text>
        </Pressable>
      )}
      ListFooterComponent={
        cursor ? (
          <Button title="さらに表示" kind="secondary" onPress={() => load(false, cursor)} loading={loading} style={{ marginTop: 12 }} />
        ) : undefined
      }
    />
  );
}

const styles = StyleSheet.create({
  h2: { fontSize: 16, fontWeight: '800', color: C.text, marginBottom: 4 },
  cls: { flexDirection: 'row', alignItems: 'center', paddingVertical: 8, borderTopWidth: 1, borderTopColor: C.line, gap: 8 },
  clsName: { fontSize: 14, color: C.text, fontWeight: '600' },
  clsMeta: { fontSize: 12, color: C.sub, marginTop: 2 },
  clsSpeed: { fontSize: 16, fontWeight: '800', color: C.text, fontVariant: ['tabular-nums'] },
  bar: { width: 70, height: 6, borderRadius: 3, backgroundColor: C.line, marginTop: 4, overflow: 'hidden' },
  barFill: { height: 6, backgroundColor: C.accent },
  foot: { fontSize: 12, color: C.sub, marginTop: 8, lineHeight: 17 },
  trip: { flexDirection: 'row', alignItems: 'center', backgroundColor: C.card, padding: 12, borderRadius: 10, borderWidth: 1,
    borderColor: C.line, marginBottom: 8 },
  date: { fontSize: 12, color: C.sub },
  main: { fontSize: 15, color: C.text, marginTop: 2 },
  fatigue: { fontSize: 12, color: C.sub },
});
