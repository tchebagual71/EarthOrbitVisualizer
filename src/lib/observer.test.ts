import { describe, expect, it } from "vitest";
import * as satellite from "satellite.js";
import { latLonToScene, propagateAt } from "./coordinates";
import {
  compassPoint, elevationDeg, footprintRadiusDeg, formatObserver, isValidObserver, lookAngle, nextPass,
} from "./observer";

const ISS_L1 = "1 25544U 98067A   08264.51782528 -.00002182  00000-0 -11606-4 0  2927";
const ISS_L2 = "2 25544  51.6416 247.4627 0006703 130.5360 325.0288 15.72125391563537";
const ISS_EPOCH = Date.UTC(2008, 0, 1) + (264.51782528 - 1) * 86400000;
const satrec = satellite.twoline2satrec(ISS_L1, ISS_L2);
const BERLIN = { lat: 52.52, lon: 13.4 };

describe("elevationDeg", () => {
  const obs = latLonToScene(10, 20);
  it("is 90° straight overhead and negative on the far side", () => {
    expect(elevationDeg(obs, latLonToScene(10, 20, 7))).toBeCloseTo(90, 5);
    expect(elevationDeg(obs, latLonToScene(-10, -160, 7))).toBeLessThan(-80);
  });

  it("agrees with satellite.js look angles to within half a degree", () => {
    for (const minutes of [0, 7, 23, 55, 91]) {
      const date = new Date(ISS_EPOCH + minutes * 60_000);
      const pos = propagateAt(satrec, date);
      const look = lookAngle(satrec, BERLIN, date);
      expect(pos).not.toBeNull();
      expect(look).not.toBeNull();
      expect(Math.abs(elevationDeg(latLonToScene(BERLIN.lat, BERLIN.lon), pos!) - look!.elevationDeg)).toBeLessThan(0.5);
    }
  });
});

describe("nextPass", () => {
  it("finds an ISS pass that starts below and peaks above the threshold", () => {
    const pass = nextPass(satrec, BERLIN, ISS_EPOCH);
    expect(pass).not.toBeNull();
    const p = pass!;
    expect(p.startMs).toBeGreaterThanOrEqual(ISS_EPOCH);
    expect(p.maxMs).toBeGreaterThanOrEqual(p.startMs);
    expect(p.endMs).toBeGreaterThan(p.maxMs);
    expect(p.maxElevationDeg).toBeGreaterThanOrEqual(10);
    expect((p.endMs - p.startMs) / 60_000).toBeLessThan(12); // LEO passes are minutes long
    expect(lookAngle(satrec, BERLIN, new Date(p.startMs - 5000))!.elevationDeg).toBeLessThan(10);
    expect(lookAngle(satrec, BERLIN, new Date(p.startMs + 5000))!.elevationDeg).toBeGreaterThan(10);
    expect(lookAngle(satrec, BERLIN, new Date(p.endMs + 5000))!.elevationDeg).toBeLessThan(10);
  });

  it("reports a pass already in progress as starting now", () => {
    const p = nextPass(satrec, BERLIN, ISS_EPOCH)!;
    const mid = nextPass(satrec, BERLIN, p.maxMs)!;
    expect(mid.startMs).toBe(p.maxMs);
    expect(Math.abs(mid.endMs - p.endMs)).toBeLessThan(2000);
  });

  it("returns null when the satellite never rises (ISS from the pole)", () => {
    expect(nextPass(satrec, { lat: 89.9, lon: 0 }, ISS_EPOCH, { horizonHours: 6 })).toBeNull();
  });
});

describe("helpers", () => {
  it("footprint for a 550 km shell is roughly 1,500 km across the ground", () => {
    const deg = footprintRadiusDeg(550);
    expect((deg * Math.PI / 180) * 6371).toBeGreaterThan(1300);
    expect((deg * Math.PI / 180) * 6371).toBeLessThan(1700);
  });
  it("names compass points", () => {
    expect(compassPoint(0)).toBe("N");
    expect(compassPoint(100)).toBe("E");
    expect(compassPoint(359)).toBe("N");
    expect(compassPoint(-90)).toBe("W");
  });
  it("formats and validates coordinates", () => {
    expect(formatObserver({ lat: -33.87, lon: 151.21 })).toBe("33.87°S 151.21°E");
    expect(isValidObserver(91, 0)).toBe(false);
    expect(isValidObserver(Number.NaN, 0)).toBe(false);
    expect(isValidObserver(45, -120)).toBe(true);
  });
});
