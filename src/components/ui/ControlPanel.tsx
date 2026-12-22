"use client";
import { useEffect, useRef, useState, useCallback } from "react";
import { CategoryFilter } from "./CategoryFilter";
import { WatchSection } from "./WatchSection";
import { AboveMeSection } from "./AboveMeSection";
import { useStore } from "@/hooks/useStore";
import { useAllTLEData } from "@/hooks/useTLEData";
import {
  SITE_TYPE_COLOR,
  SITE_TYPE_LABEL,
  LAUNCH_SITES,
  type LaunchSiteType,
} from "@/lib/launchsites";
import { SHELL_DEFS } from "@/components/scene/OrbitalShells";
import { cn } from "@/lib/utils";

const SITE_TYPES: LaunchSiteType[] = ["gov", "commercial", "test", "planned", "historical"];

// Count sites per type
const SITE_COUNTS = SITE_TYPES.reduce<Record<string, number>>((acc, t) => {
  acc[t] = LAUNCH_SITES.filter((s) => s.type === t).length;
  return acc;
}, {});

export function ControlPanel() {
  const enabledCategories = useStore((s) => s.enabledCategories);
  const showLaunchSites = useStore((s) => s.showLaunchSites);
  const setShowLaunchSites = useStore((s) => s.setShowLaunchSites);
  const enabledSiteTypes = useStore((s) => s.enabledSiteTypes);
  const toggleSiteType = useStore((s) => s.toggleSiteType);
  const setShowSearch = useStore((s) => s.setShowSearch);
  const learningShell = useStore((s) => s.learningShell);
  const setLearningShell = useStore((s) => s.setLearningShell);
  const { satellites, isLoading, error, retry } = useAllTLEData(enabledCategories);
  const [collapsed, setCollapsed] = useState(false);
  const [sitesOpen, setSitesOpen] = useState(true);
  const [shellsOpen, setShellsOpen] = useState(true);

  // Start collapsed on phones so the globe is unobstructed on first load.
  // Runs once after mount (no SSR/hydration mismatch).
  useEffect(() => {
    if (window.matchMedia("(max-width: 767px)").matches) setCollapsed(true);
  }, []);

  const panelRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const dragOrigin = useRef<{
    clientX: number; clientY: number; panelX: number; panelY: number;
  } | null>(null);

  const onPointerDown = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if (!panelRef.current) return;
    const rect = panelRef.current.getBoundingClientRect();
    dragOrigin.current = { clientX: e.clientX, clientY: e.clientY, panelX: rect.left, panelY: rect.top };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    e.preventDefault();
  }, []);

  const onPointerMove = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragOrigin.current) return;
    setPos({
      x: dragOrigin.current.panelX + (e.clientX - dragOrigin.current.clientX),
      y: dragOrigin.current.panelY + (e.clientY - dragOrigin.current.clientY),
    });
  }, []);

  const onPointerUp = useCallback(() => { dragOrigin.current = null; }, []);

  if (collapsed) {
    // Keep search reachable while collapsed — otherwise it's buried behind the
    // menu on phones, where the panel starts collapsed.
    return (
      <div
        className="absolute z-20 flex flex-col gap-2"
        style={{ left: "calc(env(safe-area-inset-left, 0px) + 1rem)", top: "50%", transform: "translateY(-50%)" }}
      >
        <button
          onClick={() => setCollapsed(false)}
          className="flex h-11 w-11 items-center justify-center rounded-full bg-slate-900/90 backdrop-blur-md border border-slate-700/50 shadow-xl text-white text-lg transition-colors hover:bg-slate-800/90 active:scale-95"
          aria-label="Open controls"
        >
          ☰
        </button>
        <button
          onClick={() => setShowSearch(true)}
          className="flex h-11 w-11 items-center justify-center rounded-full bg-slate-900/90 backdrop-blur-md border border-slate-700/50 shadow-xl text-base transition-colors hover:bg-slate-800/90 active:scale-95"
          aria-label="Search satellites or launch sites"
          title="Search  ( / )"
        >
          🔍
        </button>
      </div>
    );
  }

  const panelStyle: React.CSSProperties = pos
    ? { position: "fixed", left: pos.x, top: pos.y }
    : { marginLeft: "env(safe-area-inset-left, 0px)" };

  // max-height + scroll so a fully-expanded panel never runs past a short
  // phone screen; overflow-x hidden keeps the rounded corners clean.
  const panelClass = pos
    ? "z-20 w-56 max-h-[calc(100dvh-2rem)] overflow-y-auto overflow-x-hidden scrollbar-thin rounded-xl bg-slate-900/92 backdrop-blur-md border border-slate-700/50 shadow-2xl"
    : "absolute left-4 top-1/2 -translate-y-1/2 z-20 w-56 max-h-[calc(100dvh-2rem)] overflow-y-auto overflow-x-hidden scrollbar-thin rounded-xl bg-slate-900/92 backdrop-blur-md border border-slate-700/50 shadow-2xl";

  return (
    <div ref={panelRef} style={panelStyle} className={panelClass}>
      {/* Drag handle */}
      <div
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        className="flex items-center justify-between px-4 pt-4 pb-2 cursor-grab active:cursor-grabbing select-none touch-none"
      >
        <h1 className="text-base font-bold text-white tracking-tight">Earth Orbit</h1>
        <div className="flex items-center gap-1">
          {/* Search shortcut */}
          <button
            onPointerDown={(e) => e.stopPropagation()}
            onClick={() => setShowSearch(true)}
            className="flex h-7 w-7 items-center justify-center rounded text-slate-500 hover:text-slate-200 hover:bg-slate-700/50 transition-colors text-xs"
            title="Search satellites or launch sites  ( / )"
            aria-label="Search satellites or launch sites"
          >
            🔍
          </button>
          <button
            onPointerDown={(e) => e.stopPropagation()}
            onClick={() => setCollapsed(true)}
            className="flex h-7 w-7 items-center justify-center rounded text-slate-500 hover:text-slate-200 hover:bg-slate-700/50 transition-colors text-sm"
            aria-label="Collapse panel"
          >
            ‹
          </button>
        </div>
      </div>

      {/* Satellite count */}
      <div className="flex items-center justify-between px-4 pb-3">
        <span className="text-xs text-slate-500">
          {isLoading
            ? <span className="text-blue-400 animate-pulse">loading TLE data…</span>
            : <><span className="text-slate-200 font-semibold tabular-nums">{satellites.length.toLocaleString()}</span> objects tracked</>
          }
        </span>
      </div>

      {/* Data fetch failure banner */}
      {error && !isLoading && (
        <div className="px-4 pb-2 -mt-2">
          <button
            onClick={retry}
            className="text-[10px] text-red-400 hover:text-red-200 transition-colors text-left"
          >
            ⚠ some satellite data failed to load — tap to retry
          </button>
        </div>
      )}

      {/* Satellite categories */}
      <div className="px-3 pb-2">
        <p className="text-[10px] font-bold uppercase tracking-widest text-slate-500 mb-1.5 px-1">
          Satellites
        </p>
        <CategoryFilter />
      </div>

      {/* Reentries and asteroid flybys */}
      <WatchSection />

      {/* Observer on the ground: what is overhead, next ISS pass */}
      <AboveMeSection />

      {/* Launch sites section */}
      <div className="border-t border-slate-700/50 px-3 py-2">
        {/* Section header: collapse button + separate master toggle (no nested
            interactive elements — the toggle is a real, keyboard-reachable switch) */}
        <div className="flex items-center justify-between w-full mb-1.5 gap-1.5">
          <button
            onClick={() => setSitesOpen((o) => !o)}
            aria-expanded={sitesOpen}
            className="flex flex-1 items-center gap-2 group text-left"
          >
            <span className="text-[10px] font-bold uppercase tracking-widest text-slate-500 group-hover:text-slate-300 transition-colors">
              Launch Sites
            </span>
            <span className="text-[10px] text-slate-600 tabular-nums">
              ({LAUNCH_SITES.filter((s) => enabledSiteTypes.has(s.type)).length})
            </span>
            <span className="text-slate-600 text-xs ml-auto">{sitesOpen ? "▾" : "▸"}</span>
          </button>
          <button
            role="switch"
            aria-checked={showLaunchSites}
            aria-label="Show launch sites on the globe"
            onClick={() => setShowLaunchSites(!showLaunchSites)}
            className={cn(
              "w-7 h-4 rounded-full transition-colors relative cursor-pointer flex-shrink-0",
              showLaunchSites ? "bg-amber-500" : "bg-slate-700"
            )}
          >
            <span className={cn(
              "absolute top-0.5 w-3 h-3 rounded-full bg-white transition-transform shadow",
              showLaunchSites ? "translate-x-3.5" : "translate-x-0.5"
            )} />
          </button>
        </div>

        {sitesOpen && showLaunchSites && (
          <div className="space-y-0.5">
            {SITE_TYPES.map((type) => {
              const color = SITE_TYPE_COLOR[type];
              const label = SITE_TYPE_LABEL[type];
              const count = SITE_COUNTS[type];
              const enabled = enabledSiteTypes.has(type);
              return (
                <button
                  key={type}
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={() => toggleSiteType(type)}
                  className={cn(
                    "flex items-center gap-2 rounded-md px-2 min-h-[36px] text-xs w-full text-left transition-colors",
                    enabled
                      ? "bg-slate-800/50 text-slate-200"
                      : "text-slate-600 hover:bg-slate-800/30 hover:text-slate-400"
                  )}
                >
                  <span
                    className="h-2 w-2 flex-shrink-0 rounded-full"
                    style={{ background: enabled ? color : "#334155" }}
                  />
                  <span className="flex-1">{label}</span>
                  <span className={cn(
                    "tabular-nums text-[10px]",
                    enabled ? "text-slate-500" : "text-slate-700"
                  )}>
                    {count}
                  </span>
                </button>
              );
            })}
            <p className="text-[10px] text-slate-600 px-2 pt-1">
              Zoom in close to see site labels
            </p>
          </div>
        )}
      </div>

      {/* Orbital shells section */}
      <div className="border-t border-slate-700/50 px-3 py-2">
        <button
          onPointerDown={(e) => e.stopPropagation()}
          onClick={() => setShellsOpen((o) => !o)}
          className="flex items-center justify-between w-full mb-1.5 group"
        >
          <span className="text-[10px] font-bold uppercase tracking-widest text-slate-500 group-hover:text-slate-300 transition-colors">
            Orbital Shells
          </span>
          <span className="text-slate-600 text-xs">{shellsOpen ? "▾" : "▸"}</span>
        </button>

        {shellsOpen && (
          <div className="space-y-0.5">
            {SHELL_DEFS.map((shell, idx) => {
              const isActive = learningShell === idx;
              return (
                <div
                  key={shell.altKm}
                  className={cn(
                    "flex items-center gap-2 rounded-md pl-2 min-h-[44px]",
                    isActive ? "bg-slate-800/70" : "hover:bg-slate-800/30"
                  )}
                >
                  <span
                    className="h-2 w-2 flex-shrink-0 rounded-full"
                    style={{ background: shell.color }}
                  />
                  <span className="flex-1 text-xs text-slate-300 leading-tight">{shell.shortLabel}</span>
                  <button
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={() => setLearningShell(isActive ? null : idx)}
                    className={cn(
                      "flex h-11 w-11 items-center justify-center rounded text-sm font-bold transition-colors flex-shrink-0",
                      isActive
                        ? "text-white"
                        : "text-slate-500 hover:text-slate-200 hover:bg-slate-700/50"
                    )}
                    style={isActive ? { color: shell.color } : undefined}
                    title={`Learn about ${shell.shortLabel}`}
                    aria-label={`Info: ${shell.shortLabel}`}
                  >
                    ⓘ
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Tips */}
      <div className="border-t border-slate-700/50 px-4 py-3 hidden sm:block">
        <div className="text-[10px] text-slate-600 space-y-0.5 leading-relaxed">
          <p>Click satellite or launch site to inspect</p>
          <p>Click <span className="text-slate-500">ⓘ</span> next to a shell for orbit facts</p>
          <p>Press <kbd className="bg-slate-800 rounded px-1 font-mono">/</kbd> to search</p>
        </div>
      </div>
    </div>
  );
}
