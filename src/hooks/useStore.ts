"use client";
import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import type { OrbitCategory, SatelliteRecord } from "@/types/satellite";
import { ORBIT_CATEGORIES } from "@/lib/categories";
import type { TimeSpeed } from "@/lib/constants";
import type { LaunchSiteType } from "@/lib/launchsites";
import { setSimMs } from "@/lib/simClock";
import type { Observer } from "@/lib/observer";

interface SceneVec3 { x: number; y: number; z: number; }

export interface AboveMeEntry {
  noradId: number;
  name: string;
  elevationDeg: number;
}

interface AppState {
  // Time
  simTime: Date;
  timeSpeed: TimeSpeed;
  playing: boolean;
  setSimTime: (t: Date) => void;
  setTimeSpeed: (s: TimeSpeed) => void;
  setPlaying: (p: boolean) => void;

  // Satellite selection
  selectedSat: SatelliteRecord | null;
  setSelectedSat: (s: SatelliteRecord | null) => void;
  showOrbitPath: boolean;
  setShowOrbitPath: (v: boolean) => void;
  showGroundTrack: boolean;
  setShowGroundTrack: (v: boolean) => void;
  showSatTrail: boolean;
  setShowSatTrail: (v: boolean) => void;

  // Camera reference frame
  followSat: boolean;          // ride along with the selected satellite
  setFollowSat: (v: boolean) => void;
  inertialView: boolean;       // hold the stars still, let the Earth turn
  setInertialView: (v: boolean) => void;

  // Watch: things coming down or passing by
  showReentryWatch: boolean;   // highlight objects dipping into the atmosphere
  setShowReentryWatch: (v: boolean) => void;
  showFlybys: boolean;         // asteroid close approaches + Moon, deep-space zoom
  setShowFlybys: (v: boolean) => void;
  selectedFlyby: string | null; // designation
  setSelectedFlyby: (des: string | null) => void;
  zoomRequest: number | null;  // fly the camera to this distance from the Earth
  requestZoom: (distance: number | null) => void;

  // "What's above me?" — the observer's place on the ground
  observer: Observer | null;
  setObserver: (o: Observer | null) => void;
  // Published about once a second by the scene (ObserverOverlay)
  aboveMe: { count: number; top: AboveMeEntry[] } | null;
  setAboveMe: (a: { count: number; top: AboveMeEntry[] } | null) => void;

  // View restored from a shared link
  pendingSatId: number | null; // select once the catalogue has it
  setPendingSatId: (id: number | null) => void;
  cameraRequest: [number, number, number] | null;
  setCameraRequest: (p: [number, number, number] | null) => void;

  // Satellite filters
  enabledCategories: Set<OrbitCategory>;
  toggleCategory: (c: OrbitCategory) => void;
  setAllCategories: (cats: OrbitCategory[], enabled: boolean) => void;

  // Launch sites
  showLaunchSites: boolean;
  setShowLaunchSites: (v: boolean) => void;
  enabledSiteTypes: Set<LaunchSiteType>;
  toggleSiteType: (t: LaunchSiteType) => void;

  // Learning mode (orbital shell info)
  learningShell: number | null;
  setLearningShell: (v: number | null) => void;

  // Search
  searchQuery: string;
  setSearchQuery: (q: string) => void;
  showSearch: boolean;
  setShowSearch: (v: boolean) => void;

  // Camera animation targets
  jumpTarget: SatelliteRecord | null;          // jump to propagated satellite position
  setJumpTarget: (s: SatelliteRecord | null) => void;
  jumpPosition: SceneVec3 | null;              // jump to fixed scene position (e.g. launch site)
  setJumpPosition: (p: SceneVec3 | null) => void;
}

// Subset of state persisted to localStorage across sessions
type PersistedPrefs = Pick<
  AppState,
  | "enabledCategories"
  | "enabledSiteTypes"
  | "showLaunchSites"
  | "showOrbitPath"
  | "showGroundTrack"
  | "showSatTrail"
  | "inertialView"
  | "showReentryWatch"
  | "showFlybys"
  | "observer"
>;

// JSON can't encode Sets — round-trip them through a tagged array
const prefsStorage = createJSONStorage<PersistedPrefs>(() => localStorage, {
  replacer: (_key, value) =>
    value instanceof Set ? { __set: Array.from(value) } : value,
  reviver: (_key, value) =>
    value && typeof value === "object" && "__set" in value
      ? new Set((value as { __set: unknown[] }).__set)
      : value,
});

export const useStore = create<AppState>()(
  persist(
    (set) => ({
  simTime: new Date(),
  timeSpeed: 1,
  playing: true,
  // Write-through: keeps the module-level sim clock (read per-frame by the
  // scene) in sync whether this is a user scrub or a driver publish.
  setSimTime: (simTime) => {
    setSimMs(simTime.getTime());
    set({ simTime });
  },
  setTimeSpeed: (timeSpeed) => set({ timeSpeed }),
  setPlaying: (playing) => set({ playing }),

  selectedSat: null,
  // Deselecting also releases the follow camera, so the next selection
  // doesn't unexpectedly grab the view.
  setSelectedSat: (selectedSat) =>
    set(selectedSat ? { selectedSat } : { selectedSat: null, followSat: false }),
  showOrbitPath: true,
  setShowOrbitPath: (showOrbitPath) => set({ showOrbitPath }),
  showGroundTrack: true,
  setShowGroundTrack: (showGroundTrack) => set({ showGroundTrack }),
  showSatTrail: true,
  setShowSatTrail: (showSatTrail) => set({ showSatTrail }),

  followSat: false,
  setFollowSat: (followSat) => set({ followSat }),
  inertialView: false,
  setInertialView: (inertialView) => set({ inertialView }),

  showReentryWatch: false,
  setShowReentryWatch: (showReentryWatch) => set({ showReentryWatch }),
  showFlybys: false,
  setShowFlybys: (showFlybys) =>
    set(showFlybys ? { showFlybys } : { showFlybys, selectedFlyby: null }),
  selectedFlyby: null,
  setSelectedFlyby: (selectedFlyby) => set({ selectedFlyby }),
  zoomRequest: null,
  // Zooming to a whole-system view and riding along with one satellite are
  // mutually exclusive
  requestZoom: (zoomRequest) =>
    set(zoomRequest === null ? { zoomRequest } : { zoomRequest, followSat: false }),

  observer: null,
  setObserver: (observer) => set(observer ? { observer } : { observer: null, aboveMe: null }),
  aboveMe: null,
  setAboveMe: (aboveMe) => set({ aboveMe }),

  pendingSatId: null,
  setPendingSatId: (pendingSatId) => set({ pendingSatId }),
  cameraRequest: null,
  setCameraRequest: (cameraRequest) => set({ cameraRequest }),

  enabledCategories: new Set<OrbitCategory>(ORBIT_CATEGORIES),
  toggleCategory: (c) =>
    set((s) => {
      const next = new Set(s.enabledCategories);
      if (next.has(c)) next.delete(c); else next.add(c);
      return { enabledCategories: next };
    }),
  setAllCategories: (cats, enabled) =>
    set((s) => {
      const next = new Set(s.enabledCategories);
      cats.forEach((c) => (enabled ? next.add(c) : next.delete(c)));
      return { enabledCategories: next };
    }),

  showLaunchSites: true,
  setShowLaunchSites: (showLaunchSites) => set({ showLaunchSites }),
  enabledSiteTypes: new Set<LaunchSiteType>(["gov", "commercial", "test", "planned", "historical"]),
  toggleSiteType: (t) =>
    set((s) => {
      const next = new Set(s.enabledSiteTypes);
      if (next.has(t)) next.delete(t); else next.add(t);
      return { enabledSiteTypes: next };
    }),

  learningShell: null,
  setLearningShell: (learningShell) => set({ learningShell }),

  searchQuery: "",
  setSearchQuery: (searchQuery) => set({ searchQuery }),
  showSearch: false,
  setShowSearch: (showSearch) => set({ showSearch }),

  jumpTarget: null,
  setJumpTarget: (jumpTarget) => set({ jumpTarget }),
  jumpPosition: null,
  setJumpPosition: (jumpPosition) => set({ jumpPosition }),
    }),
    {
      name: "eov-preferences",
      version: 3,
      // v2 added the "oneweb" and "other" categories, v3 "decaying" — switch
      // them on for people whose saved set predates them.
      migrate: (persisted, version) => {
        const prefs = persisted as PersistedPrefs;
        if (prefs.enabledCategories instanceof Set) {
          if (version < 2) prefs.enabledCategories.add("oneweb").add("other");
          if (version < 3) prefs.enabledCategories.add("decaying");
        }
        return prefs;
      },
      storage: prefsStorage,
      partialize: (s): PersistedPrefs => ({
        enabledCategories: s.enabledCategories,
        enabledSiteTypes: s.enabledSiteTypes,
        showLaunchSites: s.showLaunchSites,
        showOrbitPath: s.showOrbitPath,
        showGroundTrack: s.showGroundTrack,
        showSatTrail: s.showSatTrail,
        inertialView: s.inertialView,
        showReentryWatch: s.showReentryWatch,
        showFlybys: s.showFlybys,
        observer: s.observer,
      }),
      // Rehydrated manually after mount (see page.tsx) to avoid SSR/client
      // markup mismatches from reading localStorage during initial render.
      skipHydration: true,
    }
  )
);
