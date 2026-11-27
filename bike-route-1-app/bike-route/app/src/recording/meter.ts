// 研究用の外付け速度メーター(Bluetooth Cycling Speed and Cadence, 0x1816)。
// 速度 = 車輪周長[m] × 回転数 ÷ 経過時間[s] × 3.6(詳細設計書 18.2)。
// ANT+ は別方式なので対象外。開発ビルド(Expo Goではない)で動く。
import { BleManager, type Device, type Subscription } from 'react-native-ble-plx';
import { Platform, PermissionsAndroid } from 'react-native';

const CSC_SERVICE = '00001816-0000-1000-8000-00805f9b34fb';
const CSC_MEASUREMENT = '00002a5b-0000-1000-8000-00805f9b34fb';

export type MeterReading = { speedKmh: number; at: number };

let manager: BleManager | null = null;
let device: Device | null = null;
let monitor: Subscription | null = null;
let last: { revs: number; time: number; at: number } | null = null;
let latest: MeterReading | null = null;
let circumferenceM = 2.105; // 700x25C の目安
const listeners = new Set<(r: MeterReading | null, connected: boolean) => void>();

function ble(): BleManager {
  if (!manager) manager = new BleManager();
  return manager;
}

function emit() {
  listeners.forEach((l) => l(latest, device !== null));
}

export function onMeter(l: (r: MeterReading | null, connected: boolean) => void): () => void {
  listeners.add(l);
  l(latest, device !== null);
  return () => listeners.delete(l);
}

export function setWheelCircumference(mm: number) {
  circumferenceM = mm / 1000;
}

/** 記録時に添付する最新値。2秒より古い値は使わない(時刻差0.5秒以内の判定はサーバー側) */
export function latestMeter(now = Date.now()): MeterReading | null {
  if (!latest || now - latest.at > 2000) return null;
  return latest;
}

export function isMeterConnected(): boolean {
  return device !== null;
}

function decodeBase64(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** CSC Measurement の解析。車輪回転データがなければ null */
export function parseCsc(bytes: Uint8Array): { revs: number; time: number } | null {
  const flags = bytes[0];
  if (!(flags & 0x01) || bytes.length < 7) return null;
  const revs = (bytes[1] | (bytes[2] << 8) | (bytes[3] << 16) | (bytes[4] << 24)) >>> 0;
  const time = bytes[5] | (bytes[6] << 8); // 1/1024秒単位
  return { revs, time };
}

export function speedFrom(prev: { revs: number; time: number }, cur: { revs: number; time: number }, circM: number) {
  const dRevs = (cur.revs - prev.revs + 2 ** 32) % 2 ** 32;
  const dTime = ((cur.time - prev.time + 65536) % 65536) / 1024;
  if (dTime <= 0) return null;
  return ((dRevs * circM) / dTime) * 3.6;
}

async function ensurePermissions(): Promise<boolean> {
  if (Platform.OS !== 'android') return true;
  const res = await PermissionsAndroid.requestMultiple([
    PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN,
    PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT,
  ]);
  return Object.values(res).every((v) => v === PermissionsAndroid.RESULTS.GRANTED);
}

export async function scanMeters(onFound: (d: { id: string; name: string }) => void): Promise<() => void> {
  if (!(await ensurePermissions())) throw new Error('Bluetoothの権限がありません。');
  const seen = new Set<string>();
  await ble().startDeviceScan([CSC_SERVICE], null, (error, d) => {
    if (error || !d || seen.has(d.id)) return;
    seen.add(d.id);
    onFound({ id: d.id, name: d.name ?? d.localName ?? '名前なし' });
  });
  const stop = () => {
    ble().stopDeviceScan();
  };
  setTimeout(stop, 15000);
  return stop;
}

export async function connectMeter(id: string): Promise<string> {
  await disconnectMeter();
  await ble().stopDeviceScan();
  const d = await ble().connectToDevice(id, { timeout: 10000 });
  await d.discoverAllServicesAndCharacteristics();
  device = d;
  last = null;
  monitor = d.monitorCharacteristicForService(CSC_SERVICE, CSC_MEASUREMENT, (error, ch) => {
    if (error || !ch?.value) return;
    const cur = parseCsc(decodeBase64(ch.value));
    if (!cur) return;
    const now = Date.now();
    if (last) {
      const v = speedFrom(last, cur, circumferenceM);
      if (v !== null) latest = { speedKmh: v, at: now };
      else if (now - last.at > 3000) latest = { speedKmh: 0, at: now }; // 回転が止まった
      else return;
    }
    if (!last || cur.time !== last.time) last = { ...cur, at: now };
    emit();
  });
  d.onDisconnected(() => {
    device = null;
    monitor = null;
    emit();
  });
  emit();
  return d.name ?? d.id;
}

export async function disconnectMeter(): Promise<void> {
  monitor?.remove();
  monitor = null;
  if (device) {
    const id = device.id;
    device = null;
    try {
      await ble().cancelDeviceConnection(id);
    } catch {
      // 既に切断済み
    }
  }
  latest = null;
  emit();
}
