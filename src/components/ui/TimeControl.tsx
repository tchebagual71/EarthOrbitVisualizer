"use client";
import { useEffect, useRef, useState } from "react";
import { useStore } from "@/hooks/useStore";
import { TIME_SPEEDS, type TimeSpeed } from "@/lib/constants";
import { cn } from "@/lib/utils";
import { getSimMs } from "@/lib/simClock";
import { cameraPosition } from "@/lib/cameraState";
import { encodeShareHash } from "@/lib/shareLink";

const SPEED_LABELS: Record<TimeSpeed, string> = {
  [-3600]: "−1h/s",
  [-60]: "−1m/s",
  0: "⏸",
  1: "1×",
  10: "10×",
  60: "1m/s",
  300: "5m/s",
  3600: "1h/s",
};

const SPEED_LABELS_SHORT: Record<TimeSpeed, string> = {
  [-3600]: "−1h",
  [-60]: "−1m",
  0: "⏸",
  1: "1×",
  10: "10×",
  60: "1m",
  300: "5m",
  3600: "1h",
};

// TLEs are fetched fresh, so their epochs cluster around the present;
// SGP4 accuracy degrades meaningfully beyond about a week from epoch.
const TLE_VALID_DAYS = 7;

// Steps relative to the current sim time
const STEPS = [
  { label: "−1d", delta: -86400 * 1000 },
  { label: "−1h", delta: -3600 * 1000 },
  { label: "+1h", delta: 3600 * 1000 },
  { label: "+1d", delta: 86400 * 1000 },
];

// The scrubber covers the window in which SGP4 from today's TLEs is still
// trustworthy enough to be worth looking at
const SCRUB_RANGE_MIN = 3 * 24 * 60;
// Within this of the wall clock a shared link is treated as "live"
const LIVE_TOLERANCE_MS = 90_000;

const PILL =
  "rounded-lg px-2.5 py-1 text-xs font-mono backdrop-blur-sm border active:scale-95 transition-all";
const PILL_IDLE =
  "text-slate-400 bg-slate-900/80 border-slate-700/40 hover:text-slate-100 hover:bg-slate-800/80";

export function TimeControl() {
  const simTime = useStore((s) => s.simTime);
  const playing = useStore((s) => s.playing);
  const timeSpeed = useStore((s) => s.timeSpeed);
  const setPlaying = useStore((s) => s.setPlaying);
  const setTimeSpeed = useStore((s) => s.setTimeSpeed);
  const setSimTime = useStore((s) => s.setSimTime);
  const inertialView = useStore((s) => s.inertialView);
  const setInertialView = useStore((s) => s.setInertialView);

  const [copied, setCopied] = useState(false);
  const copiedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (copiedTimer.current) clearTimeout(copiedTimer.current); }, []);

  const dateStr = simTime.toISOString().replace("T", " ").slice(0, 19) + " UTC";

  const offsetMs = simTime.getTime() - Date.now();
  const offsetDays = Math.abs(offsetMs) / 86_400_000;
  const beyondTLEValidity = offsetDays > TLE_VALID_DAYS;
  const offsetMin = Math.round(offsetMs / 60_000);
  const scrubValue = Math.max(-SCRUB_RANGE_MIN, Math.min(SCRUB_RANGE_MIN, offsetMin));
  const isLive = Math.abs(offsetMs) < LIVE_TOLERANCE_MS;

  const goLive = () => {
    setSimTime(new Date());
    setTimeSpeed(1);
    setPlaying(true);
  };

  const describeOffset = (): string => {
    if (isLive) return "live";
    const abs = Math.abs(offsetMin);
    const text = abs >= 1440 ? `${(abs / 1440).toFixed(1)} d` : abs >= 60 ? `${(abs / 60).toFixed(1)} h` : `${abs} min`;
    return offsetMin < 0 ? `${text} ago` : `in ${text}`;
  };

  // Puts the current view in the address bar and on the clipboard
  const share = () => {
    const { selectedSat } = useStore.getState();
    const simMs = getSimMs();
    const hash = encodeShareHash({
      satId: selectedSat?.noradId ?? null,
      timeMs: Math.abs(simMs - Date.now()) < LIVE_TOLERANCE_MS ? null : simMs,
      camera: [cameraPosition.x, cameraPosition.y, cameraPosition.z],
    });
    const url = `${window.location.origin}${window.location.pathname}${hash}`;
    window.history.replaceState(null, "", url);
    void navigator.clipboard?.writeText(url).catch(() => undefined);
    setCopied(true);
    if (copiedTimer.current) clearTimeout(copiedTimer.current);
    copiedTimer.current = setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div
      className="absolute left-1/2 -translate-x-1/2 z-20"
      style={{ bottom: "calc(env(safe-area-inset-bottom, 0px) + 1rem)" }}
    >
      {/* TLE validity warning */}
      {beyondTLEValidity && (
        <div className="flex justify-center px-2 mb-1.5">
          <span
            role="status"
            className="max-w-[92vw] text-center leading-snug rounded-lg bg-amber-900/70 border border-amber-700/40 px-2.5 py-1 text-[10px] text-amber-300 backdrop-blur-sm"
          >
            ⚠ {Math.round(offsetDays).toLocaleString()} days from present — satellite positions are extrapolated beyond TLE accuracy
          </span>
        </div>
      )}

      {/* Time presets row */}
      <div className="flex flex-wrap justify-center gap-1 mb-1.5 max-w-[96vw]">
        <button
          onClick={goLive}
          title="Jump to the present and run in real time"
          className={cn(PILL, isLive && playing && timeSpeed === 1 ? "text-emerald-300 bg-emerald-900/50 border-emerald-500/40" : PILL_IDLE)}
        >
          {isLive ? "● Now" : "Now"}
        </button>
        {STEPS.map(({ label, delta }) => (
          <button
            key={label}
            onClick={() => setSimTime(new Date(getSimMs() + delta))}
            aria-label={`Step time ${label}`}
            className={cn(PILL, PILL_IDLE, "px-2")}
          >
            {label}
          </button>
        ))}
        {/* Camera reference frame */}
        <button
          onClick={() => setInertialView(!inertialView)}
          aria-pressed={inertialView}
          title={
            inertialView
              ? "Inertial view: the stars hold still and the Earth turns. Click for Earth-fixed."
              : "Earth-fixed view: the camera turns with the Earth. Click to hold the stars still instead."
          }
          className={cn(PILL, "ml-1.5", inertialView ? "text-white bg-blue-600/80 border-blue-400/40" : PILL_IDLE)}
        >
          {inertialView ? "✓ Inertial" : "Inertial"}
        </button>
        <button
          onClick={share}
          title="Copy a link to this view: selected satellite, time and camera"
          aria-live="polite"
          className={cn(PILL, copied ? "text-emerald-300 bg-emerald-900/50 border-emerald-500/40" : PILL_IDLE)}
        >
          {copied ? "✓ Link copied" : "Share"}
        </button>
      </div>

      {/* Scrubber: drag through ±3 days around the present */}
      <div className="flex items-center gap-2 mb-1.5 rounded-xl bg-slate-900/80 backdrop-blur-sm border border-slate-700/40 px-3 py-1">
        <span className="text-[10px] font-mono text-slate-500 flex-shrink-0">−3d</span>
        <input
          type="range"
          min={-SCRUB_RANGE_MIN}
          max={SCRUB_RANGE_MIN}
          step={1}
          value={scrubValue}
          onChange={(e) => setSimTime(new Date(Date.now() + Number(e.target.value) * 60_000))}
          aria-label="Scrub simulation time, minutes from now"
          aria-valuetext={describeOffset()}
          suppressHydrationWarning
          className="flex-1 min-w-0 h-6 accent-blue-500 cursor-pointer"
        />
        <span className="text-[10px] font-mono text-slate-500 flex-shrink-0">+3d</span>
        <span suppressHydrationWarning className="text-[10px] font-mono text-slate-300 tabular-nums w-16 text-right flex-shrink-0">
          {describeOffset()}
        </span>
      </div>

      {/* Main control bar */}
      <div className="flex items-center gap-2 sm:gap-3 max-w-[96vw] rounded-xl bg-slate-900/90 backdrop-blur-md border border-slate-700/50 px-3 sm:px-4 shadow-2xl py-2">
        {/* Play/Pause */}
        <button
          onClick={() => setPlaying(!playing)}
          className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-lg text-white hover:text-blue-400 hover:bg-slate-700/50 active:bg-slate-700 transition-colors text-lg"
          title={playing ? "Pause" : "Play"}
          aria-label={playing ? "Pause" : "Play"}
        >
          {playing ? "⏸" : "▶"}
        </button>

        {/* Speed buttons — includes rewind; scrolls horizontally if the row
            is wider than a narrow phone rather than overflowing the page */}
        <div className="flex items-center gap-0.5 sm:gap-1 flex-1 min-w-0 overflow-x-auto scrollbar-thin">
          {(TIME_SPEEDS.filter((s) => s !== 0) as TimeSpeed[]).map((speed) => (
            <button
              key={speed}
              onClick={() => { setTimeSpeed(speed); setPlaying(true); }}
              className={cn(
                "rounded px-1.5 sm:px-2 py-2.5 text-xs transition-colors font-mono min-h-[44px] min-w-[34px] sm:min-w-[40px] flex-shrink-0",
                timeSpeed === speed && playing
                  ? "bg-blue-600 text-white"
                  : "text-slate-400 hover:text-slate-100 hover:bg-slate-700/50 active:bg-slate-700"
              )}
              aria-label={`Speed ${SPEED_LABELS[speed]}`}
            >
              <span className="sm:hidden">{SPEED_LABELS_SHORT[speed]}</span>
              <span className="hidden sm:inline">{SPEED_LABELS[speed]}</span>
            </button>
          ))}
        </div>

        <div className="h-4 w-px bg-slate-700 flex-shrink-0" />

        {/* Clock — the prerendered HTML carries the build-time clock, so the
            text legitimately differs on hydration */}
        <span suppressHydrationWarning className="font-mono text-xs text-slate-300 select-none tabular-nums flex-shrink-0 hidden sm:block">
          {dateStr}
        </span>
        <span suppressHydrationWarning className="font-mono text-xs text-slate-300 select-none tabular-nums flex-shrink-0 sm:hidden">
          {dateStr.slice(11)}
        </span>
      </div>
    </div>
  );
}
