// 表示ルール(詳細設計書 3.2): 距離はkm小数1桁、時間は秒を切り上げた分、負荷は小数1桁。
export const km = (m: number | null | undefined) => (m == null ? '—' : `${(m / 1000).toFixed(1)} km`);

export const minutes = (s: number | null | undefined) => (s == null ? '—' : `${Math.ceil(s / 60)} 分`);

export const load = (v: number | null | undefined) => (v == null ? '評価不可' : v.toFixed(1));

export const speed = (v: number | null | undefined) => (v == null ? '—' : `${v.toFixed(1)} km/h`);

export const clock = (s: number) => {
  const t = Math.max(0, Math.floor(s));
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const sec = t % 60;
  return h > 0
    ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`
    : `${m}:${String(sec).padStart(2, '0')}`;
};

export const dateTime = (iso: string) => {
  const d = new Date(iso);
  return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

export const MODEL_STATUS_LABELS = {
  general: '一般モデル',
  partial: '個人モデルを一部使用',
  personal: '個人モデル中心',
} as const;
