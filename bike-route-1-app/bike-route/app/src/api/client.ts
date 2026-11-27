// APIクライアント。エラーは { error: { code, message, ... } } 形式で返る。
import Constants from 'expo-constants';
import * as Crypto from 'expo-crypto';

import { kvGet, kvSet } from '@/storage/db';

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public body: any = null,
  ) {
    super(message);
  }
  /** 通信断・タイムアウト・サーバー側の一時的失敗(再送してよい) */
  get transient(): boolean {
    return this.status === 0 || this.status === 429 || this.status >= 500;
  }
}

const DEFAULT_URL: string =
  process.env.EXPO_PUBLIC_API_URL ?? (Constants.expoConfig?.extra as any)?.apiUrl ?? 'http://localhost:8000';

export async function getApiUrl(): Promise<string> {
  return (await kvGet('api_url')) ?? DEFAULT_URL;
}

export async function setApiUrl(url: string): Promise<void> {
  await kvSet('api_url', url.replace(/\/+$/, ''));
}

/** 開発用認証(サーバーの AUTH_MODE=dev): 端末ごとに作った識別子をそのまま使う */
export async function getToken(): Promise<string> {
  let t = await kvGet('auth_token');
  if (!t) {
    t = `dev-${Crypto.randomUUID()}`;
    await kvSet('auth_token', t);
  }
  return t;
}

type Options = { method?: string; body?: unknown; idempotencyKey?: string; timeoutMs?: number };

export async function api<T>(path: string, opts: Options = {}): Promise<T> {
  const base = await getApiUrl();
  const headers: Record<string, string> = {
    Authorization: `Bearer ${await getToken()}`,
    Accept: 'application/json',
  };
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  if (opts.idempotencyKey) headers['Idempotency-Key'] = opts.idempotencyKey;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), opts.timeoutMs ?? 20000);
  let res: Response;
  try {
    res = await fetch(`${base}/api/v1${path}`, {
      method: opts.method ?? 'GET',
      headers,
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
      signal: ctrl.signal,
    });
  } catch {
    throw new ApiError(0, 'NETWORK', 'サーバーに接続できません。');
  } finally {
    clearTimeout(timer);
  }
  const text = await res.text();
  let json: any = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  if (!res.ok) {
    const err = json?.error ?? {};
    throw new ApiError(res.status, err.code ?? 'HTTP_ERROR', err.message ?? `エラー (${res.status})`, json);
  }
  return json as T;
}

export const newId = () => Crypto.randomUUID();
