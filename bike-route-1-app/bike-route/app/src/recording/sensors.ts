// 任意センサー(加速度・気圧)。ない端末でも記録は続ける(詳細設計書 3.5)。
import { Accelerometer, Barometer } from 'expo-sensors';

const G = 9.80665;
let accelSub: { remove(): void } | null = null;
let baroSub: { remove(): void } | null = null;
let window: number[] = [];
let baroAlt: { value: number; at: number } | null = null;

export async function startSensors(): Promise<void> {
  stopSensors();
  try {
    if (await Accelerometer.isAvailableAsync()) {
      Accelerometer.setUpdateInterval(100);
      accelSub = Accelerometer.addListener(({ x, y, z }) => {
        // 重力を除いた加速度の大きさ [m/s²]
        const mag = Math.abs(Math.sqrt(x * x + y * y + z * z) - 1) * G;
        window.push(mag);
        if (window.length > 600) window = window.slice(-600);
      });
    }
  } catch {
    accelSub = null;
  }
  try {
    if (await Barometer.isAvailableAsync()) {
      Barometer.setUpdateInterval(1000);
      baroSub = Barometer.addListener(({ pressure, relativeAltitude }) => {
        // iOSは相対高度、Androidは気圧(hPa)から標準大気で換算
        const alt = relativeAltitude ?? 44330 * (1 - Math.pow(pressure / 1013.25, 1 / 5.255));
        baroAlt = { value: alt, at: Date.now() };
      });
    }
  } catch {
    baroSub = null;
  }
}

export function stopSensors(): void {
  accelSub?.remove();
  baroSub?.remove();
  accelSub = null;
  baroSub = null;
  window = [];
  baroAlt = null;
}

/** 前回の点から今回までの加速度の平均と分散。データがなければ null */
export function takeAccelSummary(): { mean: number; variance: number } | null {
  if (window.length === 0) return null;
  const n = window.length;
  const mean = window.reduce((a, b) => a + b, 0) / n;
  const variance = window.reduce((a, b) => a + (b - mean) ** 2, 0) / n;
  window = [];
  return { mean, variance };
}

export function latestBarometricAltitude(now = Date.now()): number | null {
  if (!baroAlt || now - baroAlt.at > 3000) return null;
  return baroAlt.value;
}
