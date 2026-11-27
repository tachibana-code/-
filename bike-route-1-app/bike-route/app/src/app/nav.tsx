// S04 ルートナビ(記録): 選択経路・現在位置・GPS速度・経過時間・距離・記録と同期の状態。
// 経路から30m超の逸脱が10秒続いたら通知だけ行う(自動再探索はしない)。GPS精度が30m超なら判定しない。
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';

import { ROUTE_LABELS, type PointPayload, type RouteType } from '@/api/types';
import { RouteMap } from '@/components/RouteMap';
import { Button, C, Note } from '@/components/ui';
import { clock, km, minutes, speed } from '@/lib/format';
import { distanceToLineM, haversineM } from '@/lib/geo';
import { onPoint } from '@/recording/live';
import { onMeter, type MeterReading } from '@/recording/meter';
import { finishTrip, pauseTrip, resumeTrip } from '@/recording/recorder';
import { onSyncStatus, type SyncStatus } from '@/recording/sync';
import { getActiveTrip, getDb, type LocalTrip } from '@/storage/db';

export default function Nav() {
  const [trip, setTrip] = useState<LocalTrip | null>(null);
  const [last, setLast] = useState<PointPayload | null>(null);
  const [now, setNow] = useState(Date.now());
  const [distance, setDistance] = useState(0);
  const [offSince, setOffSince] = useState<number | null>(null);
  const [sync, setSync] = useState<SyncStatus>({ state: 'idle' });
  const [meter, setMeter] = useState<{ r: MeterReading | null; connected: boolean }>({ r: null, connected: false });
  const [counts, setCounts] = useState({ total: 0, unsent: 0 });
  const prev = useRef<PointPayload | null>(null);

  const reload = useCallback(async () => {
    const t = await getActiveTrip();
    setTrip(t);
    if (!t) return;
    const db = await getDb();
    const c = await db.getFirstAsync<{ total: number; unsent: number }>(
      'SELECT count(*) AS total, coalesce(sum(CASE WHEN sent = 0 THEN 1 ELSE 0 END), 0) AS unsent FROM points WHERE trip_id = ?',
      [t.trip_id],
    );
    setCounts({ total: c?.total ?? 0, unsent: c?.unsent ?? 0 });
  }, []);

  useFocusEffect(
    useCallback(() => {
      reload();
    }, [reload]),
  );

  useEffect(() => {
    const tick = setInterval(() => {
      setNow(Date.now());
      reload();
    }, 1000);
    const offP = onPoint((p) => {
      const pv = prev.current;
      if (pv && !p.is_paused && (p.accuracy_m ?? 99) <= 30 && (pv.accuracy_m ?? 99) <= 30) {
        const dt = (Date.parse(p.recorded_at) - Date.parse(pv.recorded_at)) / 1000;
        if (dt > 0 && dt <= 5) setDistance((d) => d + haversineM(pv.lat, pv.lon, p.lat, p.lon));
      }
      prev.current = p;
      setLast(p);
    });
    const offS = onSyncStatus(setSync);
    const offM = onMeter((r, connected) => setMeter({ r, connected }));
    return () => {
      clearInterval(tick);
      offP();
      offS();
      offM();
    };
  }, [reload]);

  const routeJson = trip?.route_json ?? null;
  const route = useMemo<[number, number][] | null>(
    () => (routeJson ? JSON.parse(routeJson).coordinates : null),
    [routeJson],
  );

  // 逸脱判定
  useEffect(() => {
    if (!last || !route || (last.accuracy_m ?? 99) > 30) return;
    const d = distanceToLineM(last.lat, last.lon, route);
    if (d > 30) setOffSince((s) => s ?? Date.parse(last.recorded_at));
    else setOffSince(null);
  }, [last, route]);
  const deviated = offSince !== null && last !== null && Date.parse(last.recorded_at) - offSince >= 10000;

  if (!trip) {
    return (
      <View style={{ padding: 16, gap: 12 }}>
        <Note>記録中の走行はありません。</Note>
        <Button title="ホームへ" onPress={() => router.replace('/')} />
      </View>
    );
  }

  const elapsed = (now - Date.parse(trip.started_at)) / 1000;
  const paused = trip.state === 'paused';
  const gpsStale = !last || now - Date.parse(last.recorded_at) > 5000;
  const prediction = trip.prediction_json ? JSON.parse(trip.prediction_json).duration_s : null;

  const confirmFinish = () =>
    Alert.alert('走行を終了しますか?', '終了すると記録を止めて保存します。', [
      { text: 'キャンセル', style: 'cancel' },
      {
        text: '終了する',
        style: 'destructive',
        onPress: async () => {
          await finishTrip(trip.trip_id);
          router.replace({ pathname: '/finish', params: { tripId: trip.trip_id } });
        },
      },
    ]);

  return (
    <View style={{ flex: 1 }}>
      <RouteMap
        style={{ flex: 1 }}
        lines={route ? [{ id: 'r', coordinates: route, color: C.route[(trip.route_type as RouteType) ?? 'personal'] ?? C.accent }] : []}
        current={last ? { lat: last.lat, lon: last.lon } : null}
        follow
      />
      <View style={styles.panel}>
        <Text style={styles.routeName}>
          {trip.route_type ? ROUTE_LABELS[trip.route_type as RouteType] : '記録のみ'}
          {prediction ? ` ・ 予測 ${minutes(prediction)}` : ''}
        </Text>
        <View style={styles.stats}>
          <Stat label="経過時間" value={clock(elapsed)} />
          <Stat label="距離" value={km(distance)} />
          <Stat label="GPS速度" value={speed(last?.gps_speed_kmh)} />
          {meter.connected && <Stat label="メーター" value={speed(meter.r?.speedKmh)} />}
        </View>
        {paused && <Note kind="warn">一時停止中(位置は記録を続けますが、学習には使いません)</Note>}
        {deviated && <Note kind="warn">選んだルートから外れています。記録は続いています(予測との比較対象からは外れます)。</Note>}
        {gpsStale && !paused && <Note kind="warn">GPSを受信できていません。時間の記録は続いています。</Note>}
        <Text style={styles.syncLine}>
          記録 {counts.total}点 ・ 未送信 {counts.unsent}点
          {sync.state === 'waiting' ? ' ・ 通信待ち(端末に保存中)' : sync.state === 'syncing' ? ' ・ 送信中' : ''}
        </Text>
        <View style={styles.buttons}>
          {paused ? (
            <Button title="再開" onPress={() => resumeTrip(trip.trip_id).then(reload)} style={{ flex: 1 }} />
          ) : (
            <Button title="一時停止" kind="secondary" onPress={() => pauseTrip(trip.trip_id).then(reload)} style={{ flex: 1 }} />
          )}
          <Button title="終了" kind="danger" onPress={confirmFinish} style={{ flex: 1 }} />
        </View>
      </View>
    </View>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.stat}>
      <Text style={styles.statLabel}>{label}</Text>
      <Text style={styles.statValue}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { padding: 14, gap: 8, backgroundColor: C.bg, borderTopWidth: 1, borderTopColor: C.line },
  routeName: { fontSize: 14, fontWeight: '700', color: C.text },
  stats: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  stat: { flexGrow: 1, minWidth: '22%', backgroundColor: C.card, borderRadius: 10, padding: 8, borderWidth: 1, borderColor: C.line },
  statLabel: { fontSize: 11, color: C.sub },
  statValue: { fontSize: 20, fontWeight: '800', color: C.text, fontVariant: ['tabular-nums'] },
  syncLine: { fontSize: 12, color: C.sub },
  buttons: { flexDirection: 'row', gap: 10 },
});
