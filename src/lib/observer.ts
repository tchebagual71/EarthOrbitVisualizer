import * as satellite from "satellite.js";
import { EARTH_RADIUS_KM } from "./constants";
import type { ScenePosition } from "./coordinates";

export interface Observer {
  lat: number; // degrees, north positive
  lon: number; // degrees, east positive
}

// A satellite counts as "above you" once it clears trees and rooftops
export const MIN_ELEVATION_DEG = 10;

const DEG = Math.PI / 180;

// Elevation of a point above the observer's horizon, both in scene (ECEF)
// coordinates. Spherical-Earth approximation — good to a fraction of a
// degree, and cheap enough to run over the whole catalogue.
export function elevationDeg(observer: ScenePosition, target: ScenePosition): number {
  const dx = target.x - observer.x;
  const dy = target.y - observer.y;
  const dz = target.z - observer.z;
  const range = Math.hypot(dx, dy, dz);
  const r = Math.hypot(observer.x, observer.y, observer.z);
  if (range === 0 || r === 0) return 90;
  const sin = (dx * observer.x + dy * observer.y + dz * observer.z) / (range * r);
  return Math.asin(Math.max(-1, Math.min(1, sin))) / DEG;
}

export interface LookAngle {
  elevationDeg: number;
  azimuthDeg: number; // clockwise from north
  rangeKm: number;
}

export function lookAngle(satrec: satellite.SatRec, observer: Observer, date: Date): LookAngle | null {
  const pv = satellite.propagate(satrec, date);
  const pos = pv.position;
  if (!pos || typeof pos === "boolean" || !Number.isFinite(pos.x)) return null;
  const ecf = satellite.eciToEcf(pos, satellite.gstime(date));
  const look = satellite.ecfToLookAngles(
    { latitude: observer.lat * DEG, longitude: observer.lon * DEG, height: 0 },
    ecf
  );
  return {
    elevationDeg: look.elevation / DEG,
    azimuthDeg: ((look.azimuth / DEG) % 360 + 360) % 360,
    rangeKm: look.rangeSat,
  };
}

export interface Pass {
  startMs: number;
  maxMs: number;
  endMs: number;
  maxElevationDeg: number;
}

interface PassOptions {
  horizonHours?: number;
  stepSec?: number;
  minElevationDeg?: number;
}

// The next time the satellite rises above `minElevationDeg` for this
// observer — or the pass already in progress at `fromMs`. Coarse scan, with
// the rise and set times then bisected to about a second.
export function nextPass(
  satrec: satellite.SatRec,
  observer: Observer,
  fromMs: number,
  { horizonHours = 48, stepSec = 30, minElevationDeg = MIN_ELEVATION_DEG }: PassOptions = {}
): Pass | null {
  const el = (ms: number): number => lookAngle(satrec, observer, new Date(ms))?.elevationDeg ?? -90;
  const crossing = (below: number, above: number): number => {
    let lo = below;
    let hi = above;
    while (Math.abs(hi - lo) > 1000) {
      const mid = (lo + hi) / 2;
      if (el(mid) >= minElevationDeg) hi = mid; else lo = mid;
    }
    return hi;
  };

  const stepMs = stepSec * 1000;
  const endMs = fromMs + horizonHours * 3_600_000;
  let prev = fromMs;
  let start: number | null = el(fromMs) >= minElevationDeg ? fromMs : null;
  let maxMs = fromMs;
  let maxEl = start === null ? -90 : el(fromMs);

  for (let t = fromMs + stepMs; t <= endMs; t += stepMs) {
    const e = el(t);
    if (start === null) {
      if (e >= minElevationDeg) {
        start = crossing(prev, t);
        maxMs = t;
        maxEl = e;
      }
    } else if (e >= minElevationDeg) {
      if (e > maxEl) { maxEl = e; maxMs = t; }
    } else {
      return { startMs: start, maxMs, endMs: crossing(t, prev), maxElevationDeg: maxEl };
    }
    prev = t;
  }
  return null;
}

// Earth-central angle (degrees) of the circle on the ground inside which a
// satellite at `altitudeKm` appears above `minElevationDeg`.
export function footprintRadiusDeg(altitudeKm: number, minElevationDeg = MIN_ELEVATION_DEG): number {
  const el = minElevationDeg * DEG;
  return (Math.acos((EARTH_RADIUS_KM * Math.cos(el)) / (EARTH_RADIUS_KM + altitudeKm)) - el) / DEG;
}

const COMPASS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"] as const;

export function compassPoint(azimuthDeg: number): string {
  return COMPASS[Math.round((((azimuthDeg % 360) + 360) % 360) / 45) % 8];
}

export function formatObserver(o: Observer): string {
  const lat = `${Math.abs(o.lat).toFixed(2)}°${o.lat >= 0 ? "N" : "S"}`;
  const lon = `${Math.abs(o.lon).toFixed(2)}°${o.lon >= 0 ? "E" : "W"}`;
  return `${lat} ${lon}`;
}

export function isValidObserver(lat: number, lon: number): boolean {
  return Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180;
}
