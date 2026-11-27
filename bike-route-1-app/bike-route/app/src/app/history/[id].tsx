// 走行の詳細: 予測と実績、信号待ち、疲労度。削除もここから行う。
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Alert, ScrollView, StyleSheet, Text } from 'react-native';

import { ApiError, api } from '@/api/client';
import { ROUTE_LABELS, type TripDetail } from '@/api/types';
import { Button, C, Card, Note, Row } from '@/components/ui';
import { clock, dateTime, km, load as loadFmt, minutes } from '@/lib/format';
import { getTrip } from '@/storage/db';

const EXCLUSION_LABELS: Record<string, string> = {
  deviated: 'ルートから外れたため比較対象外',
  low_valid_ratio: 'GPSの品質が低いため比較対象外',
  not_ridden: '走っていないルート(予測のみ)',
};
const FLAG_LABELS: Record<string, string> = {
  elevation_insufficient: '標高データが足りず、坂の判定ができない区間がありました',
  signal_positions_from_cache: '信号機の位置は保存済みのデータで判定しました',
};

export default function TripDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [trip, setTrip] = useState<TripDetail | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setTrip(await api<TripDetail>(`/trips/${id}`));
    } catch (e) {
      setError(e instanceof ApiError && e.status === 404 ? 'この走行はまだ送信されていないか、削除されています。' : '読み込めませんでした。');
    }
    const local = await getTrip(id);
    setLocalError(local?.last_error ?? null);
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (!trip?.processing) return;
    const t = setTimeout(load, 3000);
    return () => clearTimeout(t);
  }, [trip, load]);

  const remove = () =>
    Alert.alert('この走行を削除しますか?', '個人モデルと信号待ちの集計からも外れます。元に戻せません。', [
      { text: 'キャンセル', style: 'cancel' },
      {
        text: '削除',
        style: 'destructive',
        onPress: async () => {
          try {
            await api(`/trips/${id}`, { method: 'DELETE' });
            router.back();
          } catch (e) {
            Alert.alert('削除できませんでした', e instanceof ApiError ? e.message : '');
          }
        },
      },
    ]);

  if (!trip) {
    return (
      <ScrollView contentContainerStyle={styles.wrap}>
        {error ? <Note kind="warn">{error}</Note> : <Text style={{ color: C.sub }}>読み込み中…</Text>}
        {localError && <Note kind="error">{localError}</Note>}
      </ScrollView>
    );
  }

  return (
    <ScrollView contentContainerStyle={styles.wrap}>
      {trip.processing && <Note>集計中です。少し待つと信号待ちと予測との比較が表示されます。</Note>}
      {localError && <Note kind="warn">{localError}</Note>}
      <Card>
        <Text style={styles.h2}>{dateTime(trip.started_at)} の走行</Text>
        <Row label="ルート" value={trip.selected_type ? ROUTE_LABELS[trip.selected_type] : '記録のみ'} />
        <Row label="距離" value={km(trip.distance_m)} />
        <Row label="経過時間" value={trip.elapsed_s != null ? clock(trip.elapsed_s) : '—'} />
        <Row label="一時停止" value={trip.pause_s != null ? clock(trip.pause_s) : '—'} />
        <Row label="走行時間" value={trip.actual_duration_s != null ? clock(trip.actual_duration_s) : '—'} />
        <Row label="疲労度" value={trip.fatigue ? `${trip.fatigue} / 10` : '未入力'} />
      </Card>

      <Card>
        <Text style={styles.h2}>信号</Text>
        <Row label="通過した信号" value={`${trip.signals.passages}か所`} />
        <Row label="止まった回数" value={`${trip.signals.stops}回`} />
        <Row label="待ち時間の合計(推定)" value={`${Math.round(trip.signals.wait_s)}秒`} />
        <Text style={styles.foot}>GPSから推定した値です。渋滞や歩行者待ちと区別できない場合があります。</Text>
      </Card>

      {trip.evaluations.length > 0 && (
        <Card>
          <Text style={styles.h2}>予測と実績</Text>
          {trip.evaluations.map((e) => (
            <Card key={e.route_type} style={{ marginTop: 8, borderColor: e.selected ? C.route[e.route_type] : C.line }}>
              <Text style={[styles.evTitle, { color: C.route[e.route_type] }]}>{ROUTE_LABELS[e.route_type]}</Text>
              <Row label="予測" value={minutes(e.predicted_duration_s)} />
              {e.actual_duration_s != null && <Row label="実績" value={minutes(e.actual_duration_s)} />}
              {e.actual_duration_s != null && (
                <Row label="差(予測−実績)" value={`${Math.round(e.predicted_duration_s - e.actual_duration_s)}秒`} />
              )}
              <Row label="負荷(予測/実績)" value={`${loadFmt(e.predicted_load)} / ${loadFmt(e.actual_load)}`} />
              {e.exclusion_reason && <Text style={styles.foot}>{EXCLUSION_LABELS[e.exclusion_reason] ?? e.exclusion_reason}</Text>}
            </Card>
          ))}
        </Card>
      )}

      {trip.quality_flags.map((f) => (
        <Note key={f} kind="warn">{FLAG_LABELS[f] ?? f}</Note>
      ))}
      <Button title="この走行を削除" kind="danger" onPress={remove} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  wrap: { padding: 16, gap: 12 },
  h2: { fontSize: 16, fontWeight: '800', color: C.text, marginBottom: 6 },
  evTitle: { fontSize: 14, fontWeight: '800', marginBottom: 4 },
  foot: { fontSize: 12, color: C.sub, marginTop: 6 },
});
