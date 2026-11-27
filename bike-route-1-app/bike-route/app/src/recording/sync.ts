// 端末キューからサーバーへの同期(詳細設計書 4.2)。
// 30秒ごと、または未送信が30点たまったら送る。1バッチ最大300点。
// 通信断は 2,4,8…秒と倍増させ最大60秒(乱数を加える)。入力不正は自動再送しない。
import { ApiError, api, newId } from '@/api/client';
import { getDb, unsyncedTrips, type LocalTrip } from '@/storage/db';

const BATCH = 300;
let running = false;
let again = false;
let backoffS = 0;
let timer: ReturnType<typeof setTimeout> | null = null;
const statusListeners = new Set<(s: SyncStatus) => void>();

export type SyncStatus = { state: 'idle' | 'syncing' | 'waiting' | 'error'; message?: string; retryInS?: number };
let status: SyncStatus = { state: 'idle' };

function setStatus(s: SyncStatus) {
  status = s;
  statusListeners.forEach((l) => l(s));
}

export function onSyncStatus(l: (s: SyncStatus) => void): () => void {
  statusListeners.add(l);
  l(status);
  return () => statusListeners.delete(l);
}

export function requestSync(): void {
  if (running) {
    again = true;
    return;
  }
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
  void runSync();
}

/** 定期同期の開始(アプリ起動中のみ)。戻り値で停止 */
export function startSyncLoop(): () => void {
  const id = setInterval(async () => {
    const db = await getDb();
    const n = await db.getFirstAsync<{ n: number }>('SELECT count(*) AS n FROM points WHERE sent = 0');
    if ((n?.n ?? 0) > 0 && backoffS === 0) requestSync();
  }, 30000);
  const quick = setInterval(async () => {
    const db = await getDb();
    const n = await db.getFirstAsync<{ n: number }>('SELECT count(*) AS n FROM points WHERE sent = 0');
    if ((n?.n ?? 0) >= 30 && backoffS === 0) requestSync();
  }, 5000);
  requestSync();
  return () => {
    clearInterval(id);
    clearInterval(quick);
  };
}

async function runSync(): Promise<void> {
  running = true;
  setStatus({ state: 'syncing' });
  try {
    let rounds = 0;
    do {
      again = false;
      for (const trip of await unsyncedTrips()) {
        await syncTrip(trip);
      }
      rounds += 1;
    } while (again && rounds < 3);
    backoffS = 0;
    setStatus({ state: 'idle' });
  } catch (e) {
    if (e instanceof ApiError && !e.transient && e.status !== 401) {
      setStatus({ state: 'error', message: e.message });
    } else {
      backoffS = Math.min(60, backoffS === 0 ? 2 : backoffS * 2);
      const wait = backoffS + Math.random() * Math.min(5, backoffS);
      setStatus({ state: 'waiting', message: e instanceof Error ? e.message : '通信エラー', retryInS: Math.round(wait) });
      timer = setTimeout(() => {
        timer = null;
        requestSync();
      }, wait * 1000);
    }
  } finally {
    running = false;
  }
}

async function markError(tripId: string, message: string) {
  const db = await getDb();
  await db.runAsync('UPDATE local_trips SET last_error = ? WHERE trip_id = ?', [message, tripId]);
}

async function createOnServer(trip: LocalTrip): Promise<void> {
  const db = await getDb();
  const base = {
    trip_id: trip.trip_id,
    started_at: trip.started_at,
    device_mode: trip.device_mode,
    device: trip.device_json ? JSON.parse(trip.device_json) : null,
  };
  const withRoute =
    trip.search_id && trip.route_id && trip.route_type
      ? { ...base, search_id: trip.search_id, route_id: trip.route_id, route_type: trip.route_type }
      : base;
  try {
    await api('/trips', { method: 'POST', body: withRoute, idempotencyKey: `create-${trip.trip_id}` });
  } catch (e) {
    if (e instanceof ApiError && e.code === 'SEARCH_EXPIRED' && withRoute !== base) {
      // 検索期限切れは予測なしの記録として登録し直す
      await api('/trips', { method: 'POST', body: base, idempotencyKey: `create-plain-${trip.trip_id}` });
      await db.runAsync('UPDATE local_trips SET last_error = ? WHERE trip_id = ?', [
        '検索結果の期限が切れたため、予測との比較なしで保存しました。',
        trip.trip_id,
      ]);
    } else {
      throw e;
    }
  }
  await db.runAsync('UPDATE local_trips SET created_synced = 1 WHERE trip_id = ?', [trip.trip_id]);
}

type BatchResult = { accepted_count: number; duplicate_count: number; ack_seq: number; missing_ranges: number[][] };

async function sendPoints(trip: LocalTrip): Promise<void> {
  const db = await getDb();
  for (;;) {
    const rows = await db.getAllAsync<{ seq: number; json: string }>(
      'SELECT seq, json FROM points WHERE trip_id = ? AND sent = 0 ORDER BY seq LIMIT ?',
      [trip.trip_id, BATCH],
    );
    if (rows.length === 0) return;
    const res = await api<BatchResult>(`/trips/${trip.trip_id}/point-batches/${newId()}`, {
      method: 'PUT',
      body: { points: rows.map((r) => JSON.parse(r.json)) },
    });
    await db.withTransactionAsync(async () => {
      for (const r of rows) {
        await db.runAsync('UPDATE points SET sent = 1 WHERE trip_id = ? AND seq = ?', [trip.trip_id, r.seq]);
      }
    });
    await reopenMissing(trip.trip_id, res.missing_ranges);
  }
}

async function reopenMissing(tripId: string, ranges: number[][]): Promise<void> {
  const db = await getDb();
  for (const [a, b] of ranges) {
    await db.runAsync('UPDATE points SET sent = 0 WHERE trip_id = ? AND seq BETWEEN ? AND ?', [tripId, a, b]);
  }
}

async function sendEvents(trip: LocalTrip): Promise<void> {
  const db = await getDb();
  const rows = await db.getAllAsync<{ event_id: string; type: string; occurred_at: string }>(
    'SELECT event_id, type, occurred_at FROM events WHERE trip_id = ? AND sent = 0 ORDER BY occurred_at',
    [trip.trip_id],
  );
  for (const e of rows) {
    await api(`/trips/${trip.trip_id}/events/${e.event_id}`, {
      method: 'PUT',
      body: { type: e.type, occurred_at: e.occurred_at },
    });
    await db.runAsync('UPDATE events SET sent = 1 WHERE event_id = ?', [e.event_id]);
  }
}

async function finishOnServer(trip: LocalTrip): Promise<void> {
  const db = await getDb();
  const events = await db.getAllAsync<{ event_id: string }>('SELECT event_id FROM events WHERE trip_id = ?', [
    trip.trip_id,
  ]);
  try {
    const res = await api<{ job_id: string }>(`/trips/${trip.trip_id}/finish`, {
      method: 'POST',
      idempotencyKey: `finish-${trip.trip_id}`,
      body: { ended_at: trip.ended_at, final_seq: trip.final_seq ?? -1, event_ids: events.map((e) => e.event_id) },
    });
    await db.runAsync(
      "UPDATE local_trips SET finished_synced = 1, state = 'completed', job_id = ? WHERE trip_id = ?",
      [res.job_id, trip.trip_id],
    );
  } catch (e) {
    if (e instanceof ApiError && e.code === 'UPLOAD_INCOMPLETE') {
      await reopenMissing(trip.trip_id, e.body?.error?.missing_ranges ?? []);
      for (const id of e.body?.error?.missing_event_ids ?? []) {
        await db.runAsync('UPDATE events SET sent = 0 WHERE event_id = ?', [id]);
      }
      again = true;
      return;
    }
    throw e;
  }
}

async function sendFeedback(trip: LocalTrip): Promise<void> {
  const db = await getDb();
  const f = await db.getFirstAsync<{ fatigue: number; spot_ratings_json: string }>(
    'SELECT fatigue, spot_ratings_json FROM feedback WHERE trip_id = ? AND sent = 0',
    [trip.trip_id],
  );
  if (!f) return;
  await api(`/trips/${trip.trip_id}/feedback`, {
    method: 'PUT',
    body: { fatigue: f.fatigue, spot_ratings: JSON.parse(f.spot_ratings_json) },
  });
  await db.runAsync('UPDATE feedback SET sent = 1 WHERE trip_id = ?', [trip.trip_id]);
}

async function syncTrip(trip: LocalTrip): Promise<void> {
  try {
    if (!trip.created_synced) await createOnServer(trip);
    await sendPoints(trip);
    await sendEvents(trip);
    if (trip.state === 'finishing' && !trip.finished_synced) await finishOnServer(trip);
    const fresh = await getDb().then((db) =>
      db.getFirstAsync<{ finished_synced: number }>('SELECT finished_synced FROM local_trips WHERE trip_id = ?', [
        trip.trip_id,
      ]),
    );
    if (fresh?.finished_synced) await sendFeedback(trip);
  } catch (e) {
    // 入力不正などは自動再送せず、その走行に理由を残して他の走行の同期を続ける
    if (e instanceof ApiError && !e.transient && e.status !== 401) {
      await markError(trip.trip_id, e.message);
      return;
    }
    throw e;
  }
}
