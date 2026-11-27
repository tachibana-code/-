// S03 3ルート比較: 時間・距離・負荷・信号待ち・モデル状態・品質注記を並べ、選んだルートで走り始める。
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { ROUTE_DESCRIPTIONS, ROUTE_LABELS, WARNING_LABELS, type RouteCandidate, type RouteType } from '@/api/types';
import { RouteMap, type MapLine } from '@/components/RouteMap';
import { Button, C, Note, Row } from '@/components/ui';
import { MODEL_STATUS_LABELS, km, load, minutes } from '@/lib/format';
import { startTrip } from '@/recording/recorder';
import { useStore } from '@/lib/store';

const TYPES: RouteType[] = ['theoretical', 'personal', 'scenic'];
const NOTE_LABELS: Record<string, string> = {
  load_unavailable_time_only: '標高データ不足のため、時間だけで選んでいます',
  no_spots_selected: '立ち寄りスポットが選ばれていません',
  no_route_via_spots: '選んだスポットを経由する経路が見つかりませんでした',
  no_candidates: '経路の候補がありません',
};

export default function Compare() {
  const { search, origin, destination } = useStore();
  const [selected, setSelected] = useState<RouteType>('personal');
  const [starting, setStarting] = useState(false);

  const byId = useMemo(() => new Map((search?.routes ?? []).map((r) => [r.route_id, r])), [search]);
  if (!search) {
    return (
      <View style={{ padding: 16 }}>
        <Note kind="warn">検索結果がありません。もう一度検索してください。</Note>
      </View>
    );
  }

  const route = (t: RouteType): RouteCandidate | undefined => {
    const id = search.selections[t].route_id;
    return id ? byId.get(id) : undefined;
  };
  // 同じ経路が複数の種類に選ばれたときは「共通ルート」と表示する
  const sharedWith = (t: RouteType) =>
    TYPES.filter((o) => o !== t && search.selections[o].route_id && search.selections[o].route_id === search.selections[t].route_id);

  const lines: MapLine[] = TYPES.flatMap((t) => {
    const r = route(t);
    if (!r || (t !== selected && r.route_id === route(selected)?.route_id)) return [];
    return [{ id: t, coordinates: r.geometry.coordinates, color: C.route[t], weight: t === selected ? 7 : 4, dashed: t !== selected }];
  });
  // 選択中のルートを最後に描いて前面に出す
  lines.sort((a, b) => Number(a.id === selected) - Number(b.id === selected));

  const start = async () => {
    const r = route(selected);
    if (!r) return;
    if (new Date(search.expires_at).getTime() < Date.now()) {
      Alert.alert('検索結果の期限切れ', '最新の条件で再検索してください。', [{ text: 'OK', onPress: () => router.back() }]);
      return;
    }
    setStarting(true);
    try {
      await startTrip({
        searchId: search.search_id,
        routeType: selected,
        route: r,
        predictedDurationS: selected === 'theoretical' ? r.theoretical_duration_s : r.duration_s,
      });
      router.replace('/nav');
    } catch (e) {
      Alert.alert('記録を開始できません', e instanceof Error ? e.message : '');
    } finally {
      setStarting(false);
    }
  };

  const sel = route(selected);
  return (
    <View style={{ flex: 1 }}>
      <RouteMap
        style={{ height: 260 }}
        lines={lines}
        onLinePress={(id) => setSelected(id as RouteType)}
        markers={[
          ...(origin ? [{ id: 'o', lat: origin.lat, lon: origin.lon, label: '出発', color: '#1f7a5a' }] : []),
          ...(destination ? [{ id: 'd', lat: destination.lat, lon: destination.lon, label: '目的', color: '#b3261e' }] : []),
          ...search.spots.map((s) => ({ id: s.spot_id, lat: s.lat, lon: s.lon, label: s.name, color: '#c2551b' })),
        ]}
      />
      <ScrollView contentContainerStyle={styles.list}>
        <Text style={styles.model}>
          {MODEL_STATUS_LABELS[search.model_status]}で予測 ・ 所要時間は推定の信号待ちを含み、休憩は含みません
        </Text>
        {TYPES.map((t) => {
          const r = route(t);
          const s = search.selections[t];
          const shared = sharedWith(t);
          const on = selected === t;
          return (
            <Pressable
              key={t}
              disabled={!r}
              onPress={() => setSelected(t)}
              style={[styles.card, on && { borderColor: C.route[t], borderWidth: 2 }, !r && { opacity: 0.6 }]}
            >
              <View style={styles.cardHead}>
                <View style={[styles.dot, { backgroundColor: C.route[t] }]} />
                <Text style={styles.title}>{ROUTE_LABELS[t]}</Text>
                {shared.length > 0 && <Text style={styles.shared}>共通ルート</Text>}
              </View>
              <Text style={styles.desc}>{ROUTE_DESCRIPTIONS[t]}</Text>
              {r ? (
                <>
                  <View style={styles.big}>
                    <Text style={styles.bigNum}>{minutes(t === 'theoretical' ? r.theoretical_duration_s : r.duration_s)}</Text>
                    <Text style={styles.bigSub}>{km(r.distance_m)}</Text>
                  </View>
                  {t === 'theoretical' && (
                    <Text style={styles.small}>あなたの走り方だと {minutes(r.duration_s)}</Text>
                  )}
                  <Row label="疲れにくさ(負荷・小さいほど楽)" value={load(r.load_score)} />
                  <Row label="上り(獲得標高)" value={r.ascent_m == null ? '—' : `${Math.round(r.ascent_m)} m`} />
                  <Row label="信号" value={`${r.signal_count}か所 ・ 待ち約${Math.round(r.signal_wait_s)}秒`} />
                  {r.warnings.filter((w) => WARNING_LABELS[w] && w !== 'general_model').map((w) => (
                    <Text key={w} style={styles.warn}>・{WARNING_LABELS[w]}</Text>
                  ))}
                  {s.note && NOTE_LABELS[s.note] && <Text style={styles.warn}>・{NOTE_LABELS[s.note]}</Text>}
                </>
              ) : (
                <Text style={styles.warn}>{(s.note && NOTE_LABELS[s.note]) ?? 'このルートは表示できません'}</Text>
              )}
              {t === 'scenic' && !r && (
                <Button title="スポットを選んで再検索" kind="secondary" onPress={() => router.push('/spots')} style={{ marginTop: 8 }} />
              )}
            </Pressable>
          );
        })}
        <Text style={styles.foot}>
          負荷は距離・上り・急坂・止まる回数から出した比較用の値です(0〜100の点数ではありません)。
          個人最適ルートは、最速の1.5倍以内の時間で、時間と負荷のバランスが最も良い道を選びます。
        </Text>
      </ScrollView>
      <View style={styles.footer}>
        <Button title={sel ? `${ROUTE_LABELS[selected]}で走り始める` : 'ルートを選んでください'} onPress={start}
          disabled={!sel} loading={starting} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  list: { padding: 12, gap: 10 },
  model: { fontSize: 12, color: C.sub },
  card: { backgroundColor: C.card, borderRadius: 12, padding: 14, borderWidth: 1, borderColor: C.line },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  dot: { width: 12, height: 12, borderRadius: 6 },
  title: { fontSize: 16, fontWeight: '800', color: C.text, flex: 1 },
  shared: { fontSize: 11, color: C.sub, borderWidth: 1, borderColor: C.line, borderRadius: 4, paddingHorizontal: 6 },
  desc: { fontSize: 12, color: C.sub, marginTop: 2, marginBottom: 6 },
  big: { flexDirection: 'row', alignItems: 'baseline', gap: 10, marginBottom: 4 },
  bigNum: { fontSize: 28, fontWeight: '800', color: C.text, fontVariant: ['tabular-nums'] },
  bigSub: { fontSize: 16, color: C.sub },
  small: { fontSize: 12, color: C.sub, marginBottom: 4 },
  warn: { fontSize: 12, color: C.warn, marginTop: 4 },
  foot: { fontSize: 11, color: C.sub, lineHeight: 16, marginTop: 4 },
  footer: { padding: 12, backgroundColor: C.bg },
});
