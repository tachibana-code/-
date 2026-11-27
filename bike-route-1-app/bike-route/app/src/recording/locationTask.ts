// バックグラウンド位置情報タスク。受け取った位置をまず端末DBに保存する(サーバー同期を待たない)。
import * as TaskManager from 'expo-task-manager';
import type { LocationObject } from 'expo-location';

import { getActiveTrip, getDb } from '@/storage/db';
import type { PointPayload } from '@/api/types';
import { latestMeter } from './meter';
import { latestBarometricAltitude, takeAccelSummary } from './sensors';
import { notifyPoint } from './live';

export const LOCATION_TASK = 'bike-route-location';

let chain: Promise<void> = Promise.resolve();

export async function storeLocations(locations: LocationObject[]): Promise<void> {
  const trip = await getActiveTrip();
  if (!trip || (trip.state !== 'recording' && trip.state !== 'paused')) return;
  const db = await getDb();
  let seq = trip.next_seq;
  let lastPoint: PointPayload | null = null;
  const sorted = [...locations].sort((a, b) => a.timestamp - b.timestamp);
  for (const loc of sorted) {
    if (new Date(loc.timestamp).toISOString() < trip.started_at) continue;
    const now = loc.timestamp;
    const meter = latestMeter(now);
    const accel = takeAccelSummary();
    const speed = loc.coords.speed;
    const p: PointPayload = {
      seq,
      recorded_at: new Date(loc.timestamp).toISOString(),
      lat: loc.coords.latitude,
      lon: loc.coords.longitude,
      accuracy_m: loc.coords.accuracy ?? null,
      gps_speed_kmh: speed !== null && speed !== undefined && speed >= 0 ? Math.min(100, speed * 3.6) : null,
      meter_speed_kmh: meter ? Math.min(100, meter.speedKmh) : null,
      meter_recorded_at: meter ? new Date(meter.at).toISOString() : null,
      gps_alt_m: loc.coords.altitude ?? null,
      barometric_alt_m: latestBarometricAltitude(now),
      accel_mean: accel?.mean ?? null,
      accel_var: accel?.variance ?? null,
      is_paused: trip.state === 'paused',
    };
    await db.runAsync('INSERT OR IGNORE INTO points (trip_id, seq, json, sent) VALUES (?, ?, ?, 0)', [
      trip.trip_id,
      seq,
      JSON.stringify(p),
    ]);
    seq += 1;
    lastPoint = p;
  }
  await db.runAsync('UPDATE local_trips SET next_seq = ? WHERE trip_id = ?', [seq, trip.trip_id]);
  if (lastPoint) notifyPoint(lastPoint);
}

TaskManager.defineTask<{ locations: LocationObject[] }>(LOCATION_TASK, async ({ data, error }) => {
  if (error || !data?.locations?.length) return;
  // 連番が飛ばないよう、保存は1件ずつ直列に行う
  chain = chain.then(() => storeLocations(data.locations)).catch(() => undefined);
  await chain;
});
