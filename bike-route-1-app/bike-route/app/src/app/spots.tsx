// 道中特化型ルート用: 周辺スポットの候補から、立ち寄りたい場所を選ぶ(最大5か所)。
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Switch, Text, View } from 'react-native';

import { ApiError, api } from '@/api/client';
import type { Spot } from '@/api/types';
import { RouteMap } from '@/components/RouteMap';
import { Button, C, Note } from '@/components/ui';
import { setStore, useStore } from '@/lib/store';

const KIND_LABELS: Record<string, string> = {
  viewpoint: '景色', attraction: '名所', museum: '博物館', artwork: 'アート', historic: '史跡',
  park: '公園', garden: '庭園', cafe: 'カフェ', restaurant: '飲食店', ice_cream: 'アイス',
};
const MAX = 5;

export default function Spots() {
  const { origin, destination, selectedSpots } = useStore();
  const [items, setItems] = useState<Spot[] | null>(null);
  const [parkingOnly, setParkingOnly] = useState(false);
  const [picked, setPicked] = useState<Spot[]>(selectedSpots);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!origin || !destination) return;
    setItems(null);
    setError(null);
    const qs = `origin_lat=${origin.lat}&origin_lon=${origin.lon}&dest_lat=${destination.lat}&dest_lon=${destination.lon}` +
      `&parking_only=${parkingOnly}`;
    api<{ items: Spot[] }>(`/spots?${qs}`, { timeoutMs: 40000 })
      .then((r) => setItems(r.items))
      .catch((e) => setError(e instanceof ApiError ? e.message : 'スポットを取得できませんでした。'));
  }, [origin, destination, parkingOnly]);

  const toggle = (s: Spot) => {
    setPicked((cur) =>
      cur.some((x) => x.spot_id === s.spot_id)
        ? cur.filter((x) => x.spot_id !== s.spot_id)
        : cur.length >= MAX
          ? cur
          : [...cur, s],
    );
  };

  const save = () => {
    setStore({ selectedSpots: picked, search: null });
    router.back();
  };

  const isPicked = (s: Spot) => picked.some((x) => x.spot_id === s.spot_id);

  return (
    <View style={{ flex: 1 }}>
      <RouteMap
        style={{ height: 220 }}
        markers={[
          ...(origin ? [{ id: 'o', lat: origin.lat, lon: origin.lon, label: '出発', color: '#1f7a5a' }] : []),
          ...(destination ? [{ id: 'd', lat: destination.lat, lon: destination.lon, label: '目的', color: '#b3261e' }] : []),
          ...(items ?? []).filter(isPicked).map((s) => ({ id: s.spot_id, lat: s.lat, lon: s.lon, label: s.name, color: '#c2551b' })),
        ]}
      />
      <View style={styles.bar}>
        <Text style={{ color: C.text, flex: 1 }}>駐輪場があるスポットだけ表示</Text>
        <Switch value={parkingOnly} onValueChange={setParkingOnly} trackColor={{ true: C.accent }} />
      </View>
      {error && <View style={{ padding: 12 }}><Note kind="error">{error}</Note></View>}
      {items === null && !error && <Text style={styles.sub}>周辺のスポットを探しています…</Text>}
      {items?.length === 0 && <Text style={styles.sub}>この範囲にスポットが見つかりませんでした。</Text>}
      <FlatList
        style={{ flex: 1 }}
        data={items ?? []}
        keyExtractor={(s) => s.spot_id}
        renderItem={({ item }) => (
          <Pressable style={[styles.item, isPicked(item) && styles.itemOn]} onPress={() => toggle(item)}>
            <View style={[styles.check, isPicked(item) && styles.checkOn]}>
              {isPicked(item) && <Text style={{ color: '#fff', fontWeight: '800' }}>✓</Text>}
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.name}>{item.name}</Text>
              <Text style={styles.meta}>
                {KIND_LABELS[item.kind] ?? 'スポット'} ・ {item.has_bicycle_parking ? '駐輪場あり' : '駐輪場の情報なし'}
                {item.off_route_m != null ? ` ・ 直線から${Math.round(item.off_route_m)}m` : ''}
              </Text>
            </View>
          </Pressable>
        )}
      />
      <View style={styles.footer}>
        <Text style={styles.count}>{picked.length} / {MAX} か所を選択(出発地から近い順に立ち寄ります)</Text>
        <Button title="この内容で決定" onPress={save} />
      </View>
      <Text style={styles.credit}>スポット情報: © OpenStreetMap contributors</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'center', padding: 12, backgroundColor: C.card, borderBottomWidth: 1, borderBottomColor: C.line },
  sub: { padding: 16, color: C.sub },
  item: { flexDirection: 'row', gap: 12, alignItems: 'center', padding: 12, borderBottomWidth: 1, borderBottomColor: C.line, backgroundColor: C.card },
  itemOn: { backgroundColor: C.accentSoft },
  check: { width: 26, height: 26, borderRadius: 6, borderWidth: 2, borderColor: C.line, alignItems: 'center', justifyContent: 'center' },
  checkOn: { backgroundColor: C.accent, borderColor: C.accent },
  name: { fontSize: 15, fontWeight: '600', color: C.text },
  meta: { fontSize: 12, color: C.sub, marginTop: 2 },
  footer: { padding: 12, gap: 8, backgroundColor: C.bg },
  count: { fontSize: 13, color: C.sub },
  credit: { fontSize: 10, color: C.sub, textAlign: 'center', paddingBottom: 6 },
});
