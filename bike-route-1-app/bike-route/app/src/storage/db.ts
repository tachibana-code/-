// 端末内の永続キュー(詳細設計書 4.1)。点はまずここに書き、あとでサーバーへ送る。
import * as SQLite from 'expo-sqlite';

let dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;

export function getDb(): Promise<SQLite.SQLiteDatabase> {
  if (!dbPromise) {
    dbPromise = (async () => {
      const db = await SQLite.openDatabaseAsync('bike-route.db');
      await db.execAsync(`
        PRAGMA journal_mode = WAL;
        CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS local_trips (
          trip_id TEXT PRIMARY KEY NOT NULL,
          started_at TEXT NOT NULL,
          ended_at TEXT,
          device_mode TEXT NOT NULL,
          device_json TEXT,
          search_id TEXT,
          route_id TEXT,
          route_type TEXT,
          route_json TEXT,
          prediction_json TEXT,
          state TEXT NOT NULL,
          next_seq INTEGER NOT NULL DEFAULT 0,
          final_seq INTEGER,
          created_synced INTEGER NOT NULL DEFAULT 0,
          finished_synced INTEGER NOT NULL DEFAULT 0,
          job_id TEXT,
          last_error TEXT
        );
        CREATE TABLE IF NOT EXISTS points (
          trip_id TEXT NOT NULL,
          seq INTEGER NOT NULL,
          json TEXT NOT NULL,
          sent INTEGER NOT NULL DEFAULT 0,
          PRIMARY KEY (trip_id, seq)
        );
        CREATE INDEX IF NOT EXISTS points_unsent ON points (trip_id, sent, seq);
        CREATE TABLE IF NOT EXISTS events (
          event_id TEXT PRIMARY KEY NOT NULL,
          trip_id TEXT NOT NULL,
          type TEXT NOT NULL,
          occurred_at TEXT NOT NULL,
          sent INTEGER NOT NULL DEFAULT 0
        );
        CREATE TABLE IF NOT EXISTS feedback (
          trip_id TEXT PRIMARY KEY NOT NULL,
          fatigue INTEGER NOT NULL,
          spot_ratings_json TEXT NOT NULL DEFAULT '[]',
          sent INTEGER NOT NULL DEFAULT 0
        );
      `);
      return db;
    })();
  }
  return dbPromise;
}

export async function kvGet(key: string): Promise<string | null> {
  const db = await getDb();
  const row = await db.getFirstAsync<{ value: string }>('SELECT value FROM kv WHERE key = ?', [key]);
  return row?.value ?? null;
}

export async function kvSet(key: string, value: string): Promise<void> {
  const db = await getDb();
  await db.runAsync('INSERT INTO kv (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', [
    key,
    value,
  ]);
}

export type LocalTrip = {
  trip_id: string;
  started_at: string;
  ended_at: string | null;
  device_mode: 'gps_only' | 'research_meter';
  device_json: string | null;
  search_id: string | null;
  route_id: string | null;
  route_type: string | null;
  route_json: string | null;
  prediction_json: string | null;
  state: 'recording' | 'paused' | 'finishing' | 'completed' | 'interrupted';
  next_seq: number;
  final_seq: number | null;
  created_synced: number;
  finished_synced: number;
  job_id: string | null;
  last_error: string | null;
};

export async function getActiveTrip(): Promise<LocalTrip | null> {
  const db = await getDb();
  return db.getFirstAsync<LocalTrip>(
    "SELECT * FROM local_trips WHERE state IN ('recording','paused','interrupted') ORDER BY started_at DESC LIMIT 1",
  );
}

export async function getTrip(tripId: string): Promise<LocalTrip | null> {
  const db = await getDb();
  return db.getFirstAsync<LocalTrip>('SELECT * FROM local_trips WHERE trip_id = ?', [tripId]);
}

export async function unsyncedTrips(): Promise<LocalTrip[]> {
  const db = await getDb();
  return db.getAllAsync<LocalTrip>(
    `SELECT * FROM local_trips t WHERE created_synced = 0 OR finished_synced = 0
       OR EXISTS (SELECT 1 FROM points p WHERE p.trip_id = t.trip_id AND p.sent = 0)
       OR EXISTS (SELECT 1 FROM events e WHERE e.trip_id = t.trip_id AND e.sent = 0)
       OR EXISTS (SELECT 1 FROM feedback f WHERE f.trip_id = t.trip_id AND f.sent = 0)
     ORDER BY started_at`,
  );
}

export async function pendingCounts(): Promise<{ points: number; trips: number }> {
  const db = await getDb();
  const p = await db.getFirstAsync<{ n: number }>('SELECT count(*) AS n FROM points WHERE sent = 0');
  const t = await db.getFirstAsync<{ n: number }>(
    'SELECT count(*) AS n FROM local_trips WHERE created_synced = 0 OR finished_synced = 0',
  );
  return { points: p?.n ?? 0, trips: t?.n ?? 0 };
}
