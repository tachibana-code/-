// 記録の状態管理(詳細設計書 4.1): idle → recording ⇄ paused → finishing → completed / interrupted
import * as Location from 'expo-location';

import { newId } from '@/api/client';
import type { RouteCandidate, RouteType } from '@/api/types';
import { getActiveTrip, getDb, kvGet } from '@/storage/db';
import { LOCATION_TASK } from './locationTask';
import { isMeterConnected } from './meter';
import { startSensors, stopSensors } from './sensors';
import { requestSync } from './sync';

export type StartOptions = {
  searchId?: string;
  routeType?: RouteType;
  route?: RouteCandidate;
  predictedDurationS?: number;
};

export async function ensureLocationPermission(): Promise<boolean> {
  const fg = await Location.requestForegroundPermissionsAsync();
  if (fg.status !== 'granted') return false;
  // バックグラウンドは任意。拒否されても画面表示中は記録できる
  try {
    await Location.requestBackgroundPermissionsAsync();
  } catch {
    // 端末によっては設定画面が開くだけ
  }
  return true;
}

async function startUpdates(): Promise<void> {
  if (await Location.hasStartedLocationUpdatesAsync(LOCATION_TASK)) return;
  await Location.startLocationUpdatesAsync(LOCATION_TASK, {
    accuracy: Location.Accuracy.BestForNavigation,
    timeInterval: 1000, // 目標1秒周期(Android)
    distanceInterval: 0,
    activityType: Location.ActivityType.Fitness,
    pausesUpdatesAutomatically: false,
    showsBackgroundLocationIndicator: true,
    foregroundService: {
      notificationTitle: '走行を記録中',
      notificationBody: 'アプリを開くと記録を終了できます。',
      killServiceOnDestroy: false,
    },
  });
}

async function stopUpdates(): Promise<void> {
  if (await Location.hasStartedLocationUpdatesAsync(LOCATION_TASK)) {
    await Location.stopLocationUpdatesAsync(LOCATION_TASK);
  }
}

export async function startTrip(opts: StartOptions): Promise<string> {
  const existing = await getActiveTrip();
  if (existing) throw new Error('記録中の走行があります。先に終了してください。');
  if (!(await ensureLocationPermission())) throw new Error('位置情報の利用が許可されていません。');
  const researchMode = (await kvGet('research_mode')) === '1';
  const wheel = Number((await kvGet('wheel_mm')) ?? '0') || null;
  const deviceMode = researchMode && isMeterConnected() ? 'research_meter' : 'gps_only';
  const tripId = newId();
  const db = await getDb();
  await db.runAsync(
    `INSERT INTO local_trips (trip_id, started_at, device_mode, device_json, search_id, route_id, route_type,
       route_json, prediction_json, state) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'recording')`,
    [
      tripId,
      new Date().toISOString(),
      deviceMode,
      JSON.stringify({
        meter_id: deviceMode === 'research_meter' ? ((await kvGet('meter_id')) ?? null) : null,
        wheel_circumference_mm: deviceMode === 'research_meter' ? wheel : null,
        calibrated_at: deviceMode === 'research_meter' ? ((await kvGet('wheel_calibrated_at')) ?? null) : null,
      }),
      opts.searchId ?? null,
      opts.route?.route_id ?? null,
      opts.routeType ?? null,
      opts.route ? JSON.stringify(opts.route.geometry) : null,
      opts.predictedDurationS !== undefined ? JSON.stringify({ duration_s: opts.predictedDurationS }) : null,
    ],
  );
  await startSensors();
  try {
    await startUpdates();
  } catch (e) {
    await db.runAsync("UPDATE local_trips SET state = 'interrupted' WHERE trip_id = ?", [tripId]);
    throw e;
  }
  requestSync();
  return tripId;
}

async function addEvent(tripId: string, type: 'pause' | 'resume') {
  const db = await getDb();
  await db.runAsync('INSERT INTO events (event_id, trip_id, type, occurred_at) VALUES (?, ?, ?, ?)', [
    newId(),
    tripId,
    type,
    new Date().toISOString(),
  ]);
}

export async function pauseTrip(tripId: string): Promise<void> {
  const db = await getDb();
  await addEvent(tripId, 'pause');
  await db.runAsync("UPDATE local_trips SET state = 'paused' WHERE trip_id = ? AND state = 'recording'", [tripId]);
}

export async function resumeTrip(tripId: string): Promise<void> {
  const db = await getDb();
  const t = await db.getFirstAsync<{ state: string }>('SELECT state FROM local_trips WHERE trip_id = ?', [tripId]);
  if (t?.state === 'paused') await addEvent(tripId, 'resume');
  await db.runAsync("UPDATE local_trips SET state = 'recording' WHERE trip_id = ?", [tripId]);
  await startSensors();
  await startUpdates();
}

/** 終了を確定する。計測を止めて final_seq と ended_at を固定し、同期に回す */
export async function finishTrip(tripId: string): Promise<void> {
  await stopUpdates();
  stopSensors();
  const db = await getDb();
  const t = await db.getFirstAsync<{ next_seq: number }>('SELECT next_seq FROM local_trips WHERE trip_id = ?', [
    tripId,
  ]);
  await db.runAsync("UPDATE local_trips SET state = 'finishing', final_seq = ?, ended_at = ? WHERE trip_id = ?", [
    (t?.next_seq ?? 0) - 1,
    new Date().toISOString(),
    tripId,
  ]);
  requestSync();
}

/** アプリ再起動時: 記録中なのに位置更新が止まっていれば「中断」にする */
export async function detectInterrupted(): Promise<string | null> {
  const t = await getActiveTrip();
  if (!t) return null;
  if (t.state === 'interrupted') return t.trip_id;
  const running = await Location.hasStartedLocationUpdatesAsync(LOCATION_TASK).catch(() => false);
  if (!running) {
    const db = await getDb();
    await db.runAsync("UPDATE local_trips SET state = 'interrupted' WHERE trip_id = ?", [t.trip_id]);
    return t.trip_id;
  }
  return null;
}

/** 中断した走行を再開する。中断区間は補間しない(欠測のまま) */
export async function continueInterrupted(tripId: string): Promise<void> {
  if (!(await ensureLocationPermission())) throw new Error('位置情報の利用が許可されていません。');
  const db = await getDb();
  await db.runAsync("UPDATE local_trips SET state = 'recording' WHERE trip_id = ?", [tripId]);
  await startSensors();
  await startUpdates();
}
