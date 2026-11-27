// S02 検索: 出発地と目的地を住所検索または地図タップで確定する。両地点が決まってから検索できる。
import * as Location from 'expo-location';
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { ApiError, api, newId } from '@/api/client';
import type { RouteSearch } from '@/api/types';
import { RouteMap } from '@/components/RouteMap';
import { Button, C, Note } from '@/components/ui';
import { haversineM } from '@/lib/geo';
import { setStore, useStore, type Place } from '@/lib/store';

type Field = 'origin' | 'destination';
type Hit = { name: string; lat: number; lon: number };

export default function Search() {
  const { origin, destination, selectedSpots } = useStore();
  const [field, setField] = useState<Field>('destination');
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<Hit[]>([]);
  const [message, setMessage] = useState<{ kind: 'warn' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const inflight = useRef(false);

  useEffect(() => {
    if (origin) return;
    (async () => {
      const perm = await Location.requestForegroundPermissionsAsync();
      if (perm.status !== 'granted') {
        setMessage({ kind: 'warn', text: '現在地を取得できません。地図で出発地を指定してください。' });
        return;
      }
      try {
        const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
        setStore({ origin: { lat: pos.coords.latitude, lon: pos.coords.longitude, label: '現在地' } });
      } catch {
        setMessage({ kind: 'warn', text: '現在地を取得できません。地図で出発地を指定してください。' });
      }
    })();
  }, [origin]);

  const setPlace = (p: Place) => {
    setStore({ [field]: p, search: null } as any);
    setHits([]);
    setQuery('');
    if (field === 'origin' && !destination) setField('destination');
  };

  const geocode = async () => {
    const q = query.trim();
    if (q.length < 1 || q.length > 200) return;
    try {
      const near = origin ?? destination;
      const qs = `q=${encodeURIComponent(q)}${near ? `&lat=${near.lat}&lon=${near.lon}` : ''}`;
      const res = await api<{ items: Hit[] }>(`/geocode?${qs}`);
      setHits(res.items);
      if (res.items.length === 0) setMessage({ kind: 'warn', text: '見つかりませんでした。地図で指定もできます。' });
    } catch (e) {
      setMessage({ kind: 'error', text: e instanceof ApiError ? e.message : '検索できませんでした。' });
    }
  };

  const tooClose = origin && destination && haversineM(origin.lat, origin.lon, destination.lat, destination.lon) < 20;

  const runSearch = async () => {
    if (!origin || !destination || inflight.current) return;
    inflight.current = true; // 二重送信防止
    setBusy(true);
    setMessage(null);
    try {
      const res = await api<RouteSearch>('/route-searches', {
        method: 'POST',
        idempotencyKey: newId(),
        timeoutMs: 40000,
        body: {
          origin: { lat: origin.lat, lon: origin.lon },
          destination: { lat: destination.lat, lon: destination.lon },
          spot_ids: selectedSpots.map((s) => s.spot_id),
          client_request_id: newId(),
        },
      });
      setStore({ search: res, searchedAt: Date.now() });
      router.push('/compare');
    } catch (e) {
      if (e instanceof ApiError && (e.code === 'NO_ROUTE' || e.code === 'TOO_CLOSE' || e.code === 'OUT_OF_AREA')) {
        setMessage({ kind: 'error', text: e.message });
      } else {
        setMessage({ kind: 'error', text: '経路を取得できませんでした。入力はそのままなので、再試行してください。' });
      }
    } finally {
      inflight.current = false;
      setBusy(false);
    }
  };

  const markers = [
    ...(origin ? [{ id: 'o', lat: origin.lat, lon: origin.lon, label: `出発: ${origin.label}`, color: '#1f7a5a' }] : []),
    ...(destination
      ? [{ id: 'd', lat: destination.lat, lon: destination.lon, label: `目的: ${destination.label}`, color: '#b3261e' }]
      : []),
    ...selectedSpots.map((s) => ({ id: s.spot_id, lat: s.lat, lon: s.lon, label: s.name, color: '#c2551b' })),
  ];

  return (
    <View style={{ flex: 1 }}>
      <View style={styles.form}>
        <View style={styles.tabs}>
          {(['origin', 'destination'] as Field[]).map((f) => (
            <Pressable key={f} style={[styles.tab, field === f && styles.tabOn]} onPress={() => setField(f)}>
              <Text style={[styles.tabLabel, field === f && { color: '#fff' }]}>{f === 'origin' ? '出発地' : '目的地'}</Text>
              <Text numberOfLines={1} style={[styles.tabValue, field === f && { color: '#fff' }]}>
                {(f === 'origin' ? origin : destination)?.label ?? '未指定'}
              </Text>
            </Pressable>
          ))}
        </View>
        <TextInput
          style={styles.input}
          value={query}
          onChangeText={setQuery}
          onSubmitEditing={geocode}
          returnKeyType="search"
          maxLength={200}
          placeholder={`${field === 'origin' ? '出発地' : '目的地'}を住所・施設名で検索、または地図をタップ`}
        />
        {hits.length > 0 && (
          <FlatList
            style={styles.hits}
            data={hits}
            keyExtractor={(h, i) => `${i}-${h.lat}`}
            renderItem={({ item }) => (
              <Pressable style={styles.hit} onPress={() => setPlace({ lat: item.lat, lon: item.lon, label: item.name.split(',')[0] })}>
                <Text numberOfLines={2} style={{ color: C.text }}>{item.name}</Text>
              </Pressable>
            )}
          />
        )}
        {message && <Note kind={message.kind}>{message.text}</Note>}
        {tooClose && <Note kind="warn">出発地と目的地が近すぎます(20m未満)。</Note>}
      </View>
      <RouteMap
        style={{ flex: 1 }}
        markers={markers}
        onPress={(lat, lon) => setPlace({ lat, lon, label: '地図で指定' })}
      />
      <View style={styles.footer}>
        <Button
          title={selectedSpots.length ? `立ち寄りスポット(${selectedSpots.length})` : '立ち寄りスポットを選ぶ'}
          kind="secondary"
          disabled={!origin || !destination}
          onPress={() => router.push('/spots')}
          style={{ flex: 1 }}
        />
        <Button title="検索" onPress={runSearch} loading={busy} disabled={!origin || !destination || !!tooClose}
          style={{ flex: 1 }} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  form: { padding: 12, gap: 8, backgroundColor: C.bg },
  tabs: { flexDirection: 'row', gap: 8 },
  tab: { flex: 1, borderWidth: 1, borderColor: C.line, borderRadius: 10, padding: 8, backgroundColor: C.card },
  tabOn: { backgroundColor: C.accent, borderColor: C.accent },
  tabLabel: { fontSize: 11, color: C.sub },
  tabValue: { fontSize: 14, color: C.text, fontWeight: '600' },
  input: { borderWidth: 1, borderColor: C.line, borderRadius: 8, padding: 10, fontSize: 15, backgroundColor: C.card, color: C.text },
  hits: { maxHeight: 180, backgroundColor: C.card, borderRadius: 8, borderWidth: 1, borderColor: C.line },
  hit: { padding: 10, borderBottomWidth: 1, borderBottomColor: C.line },
  footer: { flexDirection: 'row', gap: 8, padding: 12, backgroundColor: C.bg },
});
