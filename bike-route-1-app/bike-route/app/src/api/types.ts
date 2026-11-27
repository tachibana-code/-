// サーバーAPI(/api/v1)の型。単位: 距離m・時間s・速度km/h・標高m。
export type RouteType = 'theoretical' | 'personal' | 'scenic';

export const ROUTE_LABELS: Record<RouteType, string> = {
  theoretical: '理論値ルート',
  personal: '個人最適ルート',
  scenic: '道中特化型ルート',
};

export const ROUTE_DESCRIPTIONS: Record<RouteType, string> = {
  theoretical: '標準的な自転車の速さで計算した最速の道',
  personal: 'あなたの走り方で、早さと疲れにくさのバランスが良い道',
  scenic: '選んだスポットに立ち寄る道',
};

export type GradeClass = 'downhill' | 'flat' | 'gentle_up' | 'medium_up' | 'steep_up';

export const GRADE_LABELS: Record<GradeClass, string> = {
  downhill: '下り(−1%未満)',
  flat: '平地(−1〜1%)',
  gentle_up: '緩い上り(1〜3%)',
  medium_up: '中程度の上り(3〜6%)',
  steep_up: '急坂(6%以上)',
};

export type LatLon = { lat: number; lon: number };

export type RouteCandidate = {
  route_id: string;
  geometry: { type: 'LineString'; coordinates: [number, number][] };
  distance_m: number;
  duration_s: number;
  moving_s: number;
  signal_wait_s: number;
  theoretical_duration_s: number;
  load_score: number | null;
  ascent_m: number | null;
  steep_m: number | null;
  expected_stops: number;
  signal_count: number;
  personal_weight: number;
  quality: 'high' | 'medium' | 'low';
  warnings: string[];
};

export type SelectionEntry = { route_id: string | null; status: 'ok' | 'unavailable'; note: string | null };

export type Spot = {
  spot_id: string;
  name: string;
  kind: string;
  has_bicycle_parking: boolean;
  lat: number;
  lon: number;
  off_route_m?: number;
};

export type RouteSearch = {
  search_id: string;
  expires_at: string;
  model_version: number;
  model_status: 'general' | 'partial' | 'personal';
  routes: RouteCandidate[];
  selections: Record<RouteType, SelectionEntry>;
  spots: Spot[];
  warnings: string[];
};

export type ModelClass = {
  grade_class: GradeClass;
  general_speed_kmh: number;
  personal_speed_kmh: number | null;
  effective_speed_kmh: number;
  valid_distance_m: number;
  valid_time_s: number;
  trip_count: number;
  weight: number;
};

export type PersonalModel = { version: number; updated_at: string; classes: ModelClass[] };

export type TripSummary = {
  trip_id: string;
  started_at: string;
  ended_at: string | null;
  state: string;
  distance_m: number | null;
  elapsed_s: number | null;
  pause_s: number | null;
  actual_duration_s: number | null;
  selected_type: RouteType | null;
  fatigue: number | null;
  processing: boolean;
};

export type TripEvaluation = {
  route_type: RouteType;
  predicted_duration_s: number;
  predicted_load: number | null;
  actual_duration_s: number | null;
  actual_load: number | null;
  selected: boolean;
  comparison_eligible: boolean;
  exclusion_reason: string | null;
};

export type TripDetail = TripSummary & {
  evaluations: TripEvaluation[];
  signals: { passages: number; stops: number; wait_s: number };
  missing_ranges: [number, number][];
  quality_flags: string[];
};

export type PointPayload = {
  seq: number;
  recorded_at: string;
  lat: number;
  lon: number;
  accuracy_m: number | null;
  gps_speed_kmh: number | null;
  meter_speed_kmh: number | null;
  meter_recorded_at: string | null;
  gps_alt_m: number | null;
  barometric_alt_m: number | null;
  accel_mean: number | null;
  accel_var: number | null;
  is_paused: boolean;
};

export const WARNING_LABELS: Record<string, string> = {
  elevation_insufficient: '標高データが足りないため、疲れにくさを評価できません',
  elevation_unavailable: '標高データを取得できませんでした',
  grade_unknown_sections: '坂の分からない区間は平地として計算しています',
  general_model: '一般的な速さで計算しています',
  signal_default_values: '信号待ちは初期値(1か所15秒)で計算しています',
  signal_positions_unavailable: '信号機の位置を取得できませんでした',
  no_route_via_spots: '選んだスポットを経由する経路が見つかりませんでした',
};
