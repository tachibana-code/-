// S05 走行終了: 実績の時間・距離と、疲労度(1〜10の整数)。道中特化型ならスポットの満足度(1〜5)。
// 通信できなくても端末に保存し、あとで送る。「後で入力」も選べる。
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Button, C, Card, Note, Row } from '@/components/ui';
import { clock, km } from '@/lib/format';
import { haversineM } from '@/lib/geo';
import { useStore } from '@/lib/store';
import { requestSync } from '@/recording/sync';
import { getDb, getTrip, type LocalTrip } from '@/storage/db';

export default function Finish() {
  const { tripId } = useLocalSearchParams<{ tripId: string }>();
  const { search } = useStore();
  const [trip, setTrip] = useState<LocalTrip | null>(null);
  const [distance, setDistance] = useState(0);
  const [pauseS, setPauseS] = useState(0);
  const [fatigue, setFatigue] = useState<number | null>(null);
  const [ratings, setRatings] = useState<Record<string, number>>({});
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    (async () => {
      if (!tripId) return;
      const t = await getTrip(tripId);
      setTrip(t);
      const db = await getDb();
      const rows = await db.getAllAsync<{ json: string }>('SELECT json FROM points WHERE trip_id = ? ORDER BY seq', [tripId]);
      let d = 0;
      let prev: any = null;
      for (const r of rows) {
        const p = JSON.parse(r.json);
        if ((p.accuracy_m ?? 99) > 30) continue;
        if (prev) {
          const dt = (Date.parse(p.recorded_at) - Date.parse(prev.recorded_at)) / 1000;
          if (dt > 0 && dt <= 5) d += haversineM(prev.lat, prev.lon, p.lat, p.lon);
        }
        prev = p;
      }
      setDistance(d);
      const ev = await db.getAllAsync<{ type: string; occurred_at: string }>(
        'SELECT type, occurred_at FROM events WHERE trip_id = ? ORDER BY occurred_at', [tripId]);
      let total = 0;
      let at: number | null = null;
      for (const e of ev) {
        if (e.type === 'pause') at = Date.parse(e.occurred_at);
        else if (at !== null) {
          total += (Date.parse(e.occurred_at) - at) / 1000;
          at = null;
        }
      }
      if (at !== null && t?.ended_at) total += (Date.parse(t.ended_at) - at) / 1000;
      setPauseS(total);
    })();
  }, [tripId]);

  const scenicSpots = trip?.route_type === 'scenic' && search?.search_id === trip.search_id ? search?.spots ?? [] : [];
  const elapsed = trip?.ended_at ? (Date.parse(trip.ended_at) - Date.parse(trip.started_at)) / 1000 : 0;

  const save = async () => {
    if (!tripId || fatigue === null) return;
    const db = await getDb();
    const spotRatings = Object.entries(ratings).map(([spot_id, satisfaction]) => ({ spot_id, satisfaction }));
    await db.runAsync(
      `INSERT INTO feedback (trip_id, fatigue, spot_ratings_json, sent) VALUES (?, ?, ?, 0)
       ON CONFLICT(trip_id) DO UPDATE SET fatigue = excluded.fatigue, spot_ratings_json = excluded.spot_ratings_json, sent = 0`,
      [tripId, fatigue, JSON.stringify(spotRatings)],
    );
    setSaved(true);
    requestSync();
    router.replace('/');
  };

  return (
    <ScrollView contentContainerStyle={styles.wrap}>
      <Card>
        <Text style={styles.h2}>おつかれさまでした</Text>
        <Row label="経過時間" value={clock(elapsed)} />
        <Row label="うち一時停止" value={clock(pauseS)} />
        <Row label="走行時間(予測と比べる時間)" value={clock(Math.max(0, elapsed - pauseS))} />
        <Row label="距離(端末での概算)" value={km(distance)} />
        <Text style={styles.sub}>正式な距離や信号待ちはサーバーで集計したあと履歴に表示されます。</Text>
      </Card>

      <Card>
        <Text style={styles.h2}>どれくらい疲れましたか?</Text>
        <Text style={styles.sub}>1 = 非常に楽 ・ 10 = 非常にきつい</Text>
        <View style={styles.scale}>
          {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
            <Pressable key={n} onPress={() => setFatigue(n)} style={[styles.num, fatigue === n && styles.numOn]}
              accessibilityLabel={`疲労度${n}`}>
              <Text style={[styles.numText, fatigue === n && { color: '#fff' }]}>{n}</Text>
            </Pressable>
          ))}
        </View>
      </Card>

      {scenicSpots.length > 0 && (
        <Card>
          <Text style={styles.h2}>立ち寄ったスポットの満足度</Text>
          {scenicSpots.map((s) => (
            <View key={s.spot_id} style={{ marginTop: 8 }}>
              <Text style={{ color: C.text }}>{s.name}</Text>
              <View style={styles.stars}>
                {[1, 2, 3, 4, 5].map((n) => (
                  <Pressable key={n} onPress={() => setRatings((r) => ({ ...r, [s.spot_id]: n }))}>
                    <Text style={[styles.star, (ratings[s.spot_id] ?? 0) >= n && { color: C.route.scenic }]}>★</Text>
                  </Pressable>
                ))}
              </View>
            </View>
          ))}
        </Card>
      )}

      {saved && <Note>保存しました。通信できないときは端末に残し、あとで送ります。</Note>}
      <Button title="保存" onPress={save} disabled={fatigue === null} />
      <Button title="後で入力する" kind="secondary" onPress={() => router.replace('/')} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  wrap: { padding: 16, gap: 12 },
  h2: { fontSize: 17, fontWeight: '800', color: C.text, marginBottom: 6 },
  sub: { fontSize: 12, color: C.sub, marginTop: 6 },
  scale: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 10 },
  num: { width: '18%', aspectRatio: 1.3, borderRadius: 8, borderWidth: 1, borderColor: C.line, alignItems: 'center', justifyContent: 'center' },
  numOn: { backgroundColor: C.accent, borderColor: C.accent },
  numText: { fontSize: 18, fontWeight: '700', color: C.text },
  stars: { flexDirection: 'row', gap: 6, marginTop: 4 },
  star: { fontSize: 30, color: C.line },
});
