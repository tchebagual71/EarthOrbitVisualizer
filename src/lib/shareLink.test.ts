import { describe, expect, it } from "vitest";
import { encodeShareHash, parseShareHash } from "./shareLink";

const NOW = Date.UTC(2026, 11, 22, 12, 0, 0);

describe("shareLink", () => {
  it("round-trips satellite, time and camera", () => {
    const state = { satId: 25544, timeMs: NOW - 3600_000, camera: [12.125, -8.4, 20] as [number, number, number] };
    const hash = encodeShareHash(state);
    expect(hash).toBe("#sat=25544&t=2026-12-22T11:00:00Z&cam=12.13,-8.4,20");
    expect(parseShareHash(hash, NOW)).toEqual({ ...state, camera: [12.13, -8.4, 20] });
  });

  it("encodes an empty state as no fragment", () => {
    expect(encodeShareHash({ satId: null, timeMs: null, camera: null })).toBe("");
    expect(parseShareHash("", NOW)).toEqual({ satId: null, timeMs: null, camera: null });
  });

  it("drops malformed or out-of-range values", () => {
    expect(parseShareHash("#sat=abc&t=notadate&cam=1,2", NOW)).toEqual({ satId: null, timeMs: null, camera: null });
    expect(parseShareHash("#sat=-5&cam=0,0,0", NOW).satId).toBeNull();
    expect(parseShareHash("#cam=0,0,0", NOW).camera).toBeNull();
    expect(parseShareHash("#cam=1e9,0,0", NOW).camera).toBeNull();
    expect(parseShareHash("#cam=NaN,1,2", NOW).camera).toBeNull();
    expect(parseShareHash("#t=1500-01-01T00:00:00Z", NOW).timeMs).toBeNull();
  });
});
