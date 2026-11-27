// 記録中の最新点を画面に知らせるための小さな通知口。
import type { PointPayload } from '@/api/types';

const listeners = new Set<(p: PointPayload) => void>();

export function onPoint(l: (p: PointPayload) => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function notifyPoint(p: PointPayload): void {
  listeners.forEach((l) => l(p));
}
