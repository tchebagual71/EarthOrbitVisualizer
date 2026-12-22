"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import * as satellite from "satellite.js";
import { useStore } from "@/hooks/useStore";
import { useAllTLEData } from "@/hooks/useTLEData";
import { latLonToScene } from "@/lib/coordinates";
import {
  compassPoint, formatObserver, isValidObserver, lookAngle, nextPass, MIN_ELEVATION_DEG, type Pass,
} from "@/lib/observer";
import { cn } from "@/lib/utils";

const ISS_NORAD_ID = 25544;
const BUTTON =
  "rounded-md border border-slate-700/60 bg-slate-800/60 px-2 min-h-[32px] text-xs text-slate-200 hover:bg-slate-700/60 active:scale-[0.98] transition-all";

const duration = (ms: number): string => {
  const min = Math.max(0, Math.round(ms / 60_000));
  return min >= 60 ? `${Math.floor(min / 60)} h ${min % 60} min` : `${min} min`;
};

// Next ISS pass for the observer, in sim time. Recomputed only when the
// clock leaves the window the cached answer covers (a 48 h search is ~6,000
// SGP4 calls — fine occasionally, not every tick).
function useNextIssPass(): { pass: Pass | null; known: boolean; riseAzimuth: number | null } {
  const observer = useStore((s) => s.observer);
  const simTime = useStore((s) => s.simTime);
  const enabledCategories = useStore((s) => s.enabledCategories);
  const { satellites } = useAllTLEData(enabledCategories);
  const iss = useMemo(() => satellites.find((s) => s.noradId === ISS_NORAD_ID) ?? null, [satellites]);
  const satrec = useMemo(() => (iss ? satellite.twoline2satrec(iss.line1, iss.line2) : null), [iss]);

  const cache = useRef<{ key: string; fromMs: number; untilMs: number } | null>(null);
  const [result, setResult] = useState<{ pass: Pass | null; riseAzimuth: number | null }>({ pass: null, riseAzimuth: null });

  useEffect(() => {
    if (!observer || !satrec || !iss) {
      cache.current = null;
      return;
    }
    const now = simTime.getTime();
    const key = `${observer.lat},${observer.lon},${iss.line1}`;
    const c = cache.current;
    if (c && c.key === key && now >= c.fromMs && now <= c.untilMs) return;
    const pass = nextPass(satrec, observer, now);
    cache.current = { key, fromMs: now, untilMs: pass ? pass.endMs : now + 3_600_000 };
    setResult({
      pass,
      riseAzimuth: pass ? lookAngle(satrec, observer, new Date(pass.startMs))?.azimuthDeg ?? null : null,
    });
  }, [observer, satrec, iss, simTime]);

  return { ...result, known: Boolean(observer && satrec) };
}

export function AboveMeSection() {
  const observer = useStore((s) => s.observer);
  const setObserver = useStore((s) => s.setObserver);
  const aboveMe = useStore((s) => s.aboveMe);
  const simTime = useStore((s) => s.simTime);
  const setSimTime = useStore((s) => s.setSimTime);
  const setSelectedSat = useStore((s) => s.setSelectedSat);
  const setJumpPosition = useStore((s) => s.setJumpPosition);
  const enabledCategories = useStore((s) => s.enabledCategories);
  const { satellites } = useAllTLEData(enabledCategories);
  const { pass, known, riseAzimuth } = useNextIssPass();

  const [locating, setLocating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [manual, setManual] = useState(false);
  const [lat, setLat] = useState("");
  const [lon, setLon] = useState("");

  const place = (o: { lat: number; lon: number }) => {
    setObserver(o);
    setError(null);
    setManual(false);
    setJumpPosition(latLonToScene(o.lat, o.lon));
  };

  const locate = () => {
    if (!("geolocation" in navigator)) {
      setError("This browser can't share a location — enter coordinates instead.");
      setManual(true);
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (p) => {
        setLocating(false);
        // Two decimals (~1 km) is plenty for pass prediction
        place({ lat: +p.coords.latitude.toFixed(2), lon: +p.coords.longitude.toFixed(2) });
      },
      () => {
        setLocating(false);
        setError("Couldn't get your location — enter coordinates instead.");
        setManual(true);
      },
      { timeout: 10_000, maximumAge: 600_000 }
    );
  };

  const submitManual = (e: React.FormEvent) => {
    e.preventDefault();
    const la = Number(lat);
    const lo = Number(lon);
    if (lat.trim() === "" || lon.trim() === "" || !isValidObserver(la, lo)) {
      setError("Latitude must be −90…90 and longitude −180…180.");
      return;
    }
    place({ lat: la, lon: lo });
  };

  const now = simTime.getTime();

  return (
    <div className="border-t border-slate-700/50 px-3 py-2">
      <div className="flex items-center justify-between mb-1.5 px-1">
        <p className="text-[10px] font-bold uppercase tracking-widest text-slate-500">Above Me</p>
        {observer && (
          <button
            onClick={() => setObserver(null)}
            className="text-[10px] text-slate-500 hover:text-slate-200 transition-colors"
          >
            clear
          </button>
        )}
      </div>

      {!observer && (
        <div className="space-y-1.5">
          <button onClick={locate} disabled={locating} className={cn(BUTTON, "w-full")}>
            {locating ? "Locating…" : "📍 Use my location"}
          </button>
          {!manual && (
            <button
              onClick={() => setManual(true)}
              className="block w-full text-center text-[10px] text-slate-500 hover:text-slate-300 transition-colors"
            >
              or enter coordinates
            </button>
          )}
          <p className="px-1 text-[10px] leading-snug text-slate-600">
            Stays in this browser — your location is never sent anywhere.
          </p>
        </div>
      )}

      {manual && !observer && (
        <form onSubmit={submitManual} className="mt-1.5 flex items-center gap-1.5">
          <input
            value={lat}
            onChange={(e) => setLat(e.target.value)}
            inputMode="decimal"
            placeholder="Lat"
            aria-label="Latitude in degrees"
            className="w-0 flex-1 rounded-md border border-slate-700 bg-slate-950/60 px-2 py-1.5 text-xs text-slate-100 placeholder:text-slate-600"
          />
          <input
            value={lon}
            onChange={(e) => setLon(e.target.value)}
            inputMode="decimal"
            placeholder="Lon"
            aria-label="Longitude in degrees"
            className="w-0 flex-1 rounded-md border border-slate-700 bg-slate-950/60 px-2 py-1.5 text-xs text-slate-100 placeholder:text-slate-600"
          />
          <button type="submit" className={BUTTON}>Set</button>
        </form>
      )}

      {error && !observer && <p role="alert" className="mt-1 px-1 text-[10px] text-amber-400">{error}</p>}

      {observer && (
        <div className="space-y-1.5">
          <div className="flex items-center gap-2 px-1">
            <span className="h-2 w-2 flex-shrink-0 rounded-full bg-green-400" />
            <span className="flex-1 text-xs tabular-nums text-slate-200">{formatObserver(observer)}</span>
            <button
              onClick={() => setJumpPosition(latLonToScene(observer.lat, observer.lon))}
              className="text-[10px] text-blue-400 hover:text-blue-200 transition-colors"
            >
              view
            </button>
          </div>

          <p className="px-1 text-xs text-slate-300">
            <span className="font-semibold tabular-nums text-green-300">
              {aboveMe ? aboveMe.count.toLocaleString() : "…"}
            </span>{" "}
            tracked objects above {MIN_ELEVATION_DEG}° right now
          </p>

          {/* Next ISS pass */}
          <div className="rounded-md bg-slate-800/50 px-2 py-1.5 text-[11px] leading-snug text-slate-300">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-amber-400">Next ISS pass</p>
            {!known && <p className="text-slate-500">Turn on “Space Stations” to predict passes.</p>}
            {known && !pass && <p className="text-slate-500">None in the next 48 hours.</p>}
            {known && pass && (
              <>
                <p className="tabular-nums">
                  {pass.startMs <= now ? "Overhead now" : `Rises in ${duration(pass.startMs - now)}`}
                  {riseAzimuth !== null && pass.startMs > now ? ` in the ${compassPoint(riseAzimuth)}` : ""}
                  {" · "}peaks at {Math.round(pass.maxElevationDeg)}°
                  {" · "}{duration(pass.endMs - pass.startMs)} long
                </p>
                {pass.startMs > now && (
                  <button
                    onClick={() => setSimTime(new Date(pass.startMs - 60_000))}
                    className="mt-0.5 text-[10px] text-blue-400 hover:text-blue-200 transition-colors"
                  >
                    ⏱ Set clock to 1 min before it rises
                  </button>
                )}
              </>
            )}
          </div>

          {/* Highest in the sky */}
          {aboveMe && aboveMe.top.length > 0 && (
            <div>
              <p className="px-1 text-[10px] text-slate-500">Highest in your sky</p>
              {aboveMe.top.map((e) => (
                <button
                  key={e.noradId}
                  onClick={() => {
                    const sat = satellites.find((s) => s.noradId === e.noradId);
                    if (sat) setSelectedSat(sat);
                  }}
                  className="flex w-full items-center gap-2 rounded-md px-2 min-h-[28px] text-left text-xs hover:bg-slate-800/40"
                >
                  <span className="flex-1 truncate text-slate-200">{e.name}</span>
                  <span className="flex-shrink-0 text-[10px] tabular-nums text-green-300">
                    {Math.round(e.elevationDeg)}°
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
