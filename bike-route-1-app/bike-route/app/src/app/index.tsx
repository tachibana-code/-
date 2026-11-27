// S01 ホーム: 検索への導線、直近5走行、同期状態、モデル状態。位置情報が未許可でも履歴は見られる。
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Alert, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';

import { api } from '@/api/client';
import { ROUTE_LABELS, type PersonalModel, type TripSummary } from '@/api/types';
import { Button, C, Card, Note } from '@/components/ui';
import { dateTime, km, minutes } from '@/lib/format';
import { continueInterrupted, finishTrip } from '@/recording/recorder';
import { onSyncStatus, requestSync, type SyncStatus } from '@/recording/sync';
import { getActiveTrip, kvGet, pendingCounts, type LocalTrip } from '@/storage/db';

export default function Home() {
  const [trips, setTrips] = useState<TripSummary[] | null>(null);
  const [model, setModel] = useState<PersonalModel | null>(null);
  const [offline, setOffline] = useState(false);
  const [active, setActive] = useState<LocalTrip | null>(null);
  const [pending, setPending] = useState({ points: 0, trips: 0 });
  const [sync, setSync] = useState<SyncStatus>({ state: 'idle' });
  const [research, setResearch] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    setActive(await getActiveTrip());
    setPending(await pendingCounts());
    setResearch((await kvGet('research_mode')) === '1');
    try {
      const [t, m] = await Promise.all([
        api<{ items: TripSummary[] }>('/trips?limit=5'),
        api<PersonalModel>('/me/model'),
      ]);
      setTrips(t.items);
      setModel(m);
      setOffline(false);
    } catch {
      setOffline(true);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );
  useEffect(() => onSyncStatus(setSync), []);

  const onRefresh = async () => {
    setRefreshing(true);
    requestSync();
    await load();
    setRefreshing(false);
  };

  const resumeOrFinish = (t: LocalTrip) => {
    Alert.alert('記録が中断されています', '中断していた間は記録されていません(補間しません)。', [
      {
        text: '記録を再開',
        onPress: async () => {
          await continueInterrupted(t.trip_id);
          router.push('/nav');
        },
      },
      {
        text: '終了する',
        style: 'destructive',
        onPress: async () => {
          await finishTrip(t.trip_id);
          router.push({ pathname: '/finish', params: { tripId: t.trip_id } });
        },
      },
      { text: 'あとで', style: 'cancel' },
    ]);
  };

  const weightAvg = model ? model.classes.reduce((a, c) => a + c.weight, 0) / model.classes.length : 0;

  return (
    <ScrollView
      contentContainerStyle={styles.wrap}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
    >
      {active && (active.state === 'recording' || active.state === 'paused') && (
        <Card style={{ borderColor: C.accent }}>
          <Text style={styles.h2}>走行を記録中です</Text>
          <Button title="記録画面に戻る" onPress={() => router.push('/nav')} />
        </Card>
      )}
      {active?.state === 'interrupted' && (
        <Card style={{ borderColor: C.warn }}>
          <Text style={styles.h2}>記録が途中で止まった走行があります</Text>
          <Button title="再開または終了を選ぶ" kind="secondary" onPress={() => resumeOrFinish(active)} />
        </Card>
      )}

      <Button title="目的地を決めて検索" onPress={() => router.push('/search')} disabled={!!active} />

      <Card>
        <Text style={styles.h2}>あなたの走行モデル</Text>
        {model ? (
          <Text style={styles.p}>
            {weightAvg <= 0
              ? 'まだ走行データがないため、一般的な速さで計算しています。'
              : `個人データの反映度 平均 ${Math.round(weightAvg * 100)}%(坂の種類ごとに5kmと3回の走行で100%)`}
          </Text>
        ) : (
          <Text style={styles.sub}>{offline ? 'サーバーに接続できません' : '読み込み中…'}</Text>
        )}
      </Card>

      <Card>
        <View style={styles.headRow}>
          <Text style={styles.h2}>最近の走行</Text>
          <Pressable onPress={() => router.push('/history')}>
            <Text style={styles.link}>すべて見る</Text>
          </Pressable>
        </View>
        {trips === null && <Text style={styles.sub}>{offline ? 'オフラインです' : '読み込み中…'}</Text>}
        {trips?.length === 0 && <Text style={styles.sub}>まだ走行がありません。</Text>}
        {trips?.map((t) => (
          <Pressable key={t.trip_id} style={styles.trip} onPress={() => router.push(`/history/${t.trip_id}`)}>
            <Text style={styles.tripDate}>{dateTime(t.started_at)}</Text>
            <Text style={styles.tripMain}>
              {km(t.distance_m)} ・ {minutes(t.actual_duration_s)}
              {t.selected_type ? ` ・ ${ROUTE_LABELS[t.selected_type]}` : ''}
            </Text>
            {t.processing && <Text style={styles.badge}>集計中</Text>}
          </Pressable>
        ))}
      </Card>

      <Card>
        <Text style={styles.h2}>同期</Text>
        <Text style={styles.p}>
          {pending.points > 0 || pending.trips > 0
            ? `未送信: ${pending.points}点 / ${pending.trips}走行`
            : 'すべて送信済み'}
        </Text>
        {sync.state === 'waiting' && (
          <Note kind="warn">{`通信できません。${sync.retryInS ?? ''}秒後に再送します。記録は端末に保存されています。`}</Note>
        )}
        {sync.state === 'error' && <Note kind="error">{sync.message ?? '送信できない走行があります。'}</Note>}
      </Card>

      <Pressable onPress={() => router.push('/meter')}>
        <Text style={[styles.link, { textAlign: 'center', padding: 8 }]}>
          {research ? '研究モード: オン(機器設定)' : '研究モード・機器設定'}
        </Text>
      </Pressable>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  wrap: { padding: 16, gap: 12 },
  h2: { fontSize: 16, fontWeight: '700', color: C.text, marginBottom: 8 },
  p: { fontSize: 14, color: C.text, lineHeight: 20 },
  sub: { fontSize: 14, color: C.sub },
  headRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' },
  link: { color: C.accent, fontWeight: '600' },
  trip: { paddingVertical: 10, borderTopWidth: 1, borderTopColor: C.line },
  tripDate: { fontSize: 12, color: C.sub },
  tripMain: { fontSize: 15, color: C.text, marginTop: 2 },
  badge: { marginTop: 4, alignSelf: 'flex-start', fontSize: 11, color: C.warn, backgroundColor: C.warnSoft,
    paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4, overflow: 'hidden' },
});
