// Shareable view state, carried in the URL fragment so it never reaches the
// server: #sat=25544&t=2026-12-22T10:00:00Z&cam=12.1,8.4,-20.3
export interface ShareState {
  satId: number | null;                       // NORAD catalogue number
  timeMs: number | null;                      // sim time; null = live
  camera: [number, number, number] | null;    // scene units
}

const MAX_CAMERA_DISTANCE = 15000;
const MAX_TIME_OFFSET_MS = 100 * 365.25 * 86_400_000;

export function encodeShareHash(state: ShareState): string {
  const parts: string[] = [];
  if (state.satId !== null) parts.push(`sat=${state.satId}`);
  if (state.timeMs !== null) {
    parts.push(`t=${new Date(Math.round(state.timeMs / 1000) * 1000).toISOString().replace(".000Z", "Z")}`);
  }
  if (state.camera) parts.push(`cam=${state.camera.map((v) => +v.toFixed(2)).join(",")}`);
  return parts.length ? `#${parts.join("&")}` : "";
}

// Tolerant: anything malformed or out of range is dropped, never thrown on.
export function parseShareHash(hash: string, nowMs: number = Date.now()): ShareState {
  const params = new URLSearchParams(hash.replace(/^#/, ""));
  const state: ShareState = { satId: null, timeMs: null, camera: null };

  const sat = params.get("sat");
  if (sat && /^\d{1,9}$/.test(sat) && Number(sat) > 0) state.satId = Number(sat);

  const t = params.get("t");
  if (t) {
    const ms = Date.parse(t);
    if (Number.isFinite(ms) && Math.abs(ms - nowMs) <= MAX_TIME_OFFSET_MS) state.timeMs = ms;
  }

  const cam = params.get("cam");
  if (cam) {
    const v = cam.split(",").map(Number);
    const dist = Math.hypot(v[0], v[1], v[2]);
    if (v.length === 3 && v.every(Number.isFinite) && dist > 0.1 && dist <= MAX_CAMERA_DISTANCE) {
      state.camera = [v[0], v[1], v[2]];
    }
  }
  return state;
}
