// 画面間で受け渡す検索条件と結果(メモリ上のみ)。
import { useSyncExternalStore } from 'react';

import type { LatLon, RouteSearch, Spot } from '@/api/types';

export type Place = LatLon & { label: string };

type State = {
  origin: Place | null;
  destination: Place | null;
  selectedSpots: Spot[];
  search: RouteSearch | null;
  searchedAt: number | null;
};

let state: State = { origin: null, destination: null, selectedSpots: [], search: null, searchedAt: null };
const listeners = new Set<() => void>();

export function setStore(patch: Partial<State>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

export function getStore(): State {
  return state;
}

export function useStore(): State {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
  );
}
