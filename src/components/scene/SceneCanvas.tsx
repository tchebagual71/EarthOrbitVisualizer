"use client";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useThree, useFrame } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import * as THREE from "three";
import * as satellite from "satellite.js";
import { Earth } from "./Earth";
import { OrbitalShells } from "./OrbitalShells";
import { SatelliteCloud } from "./SatelliteCloud";
import { SatelliteSelector } from "./SatelliteSelector";
import { OrbitalPath } from "./OrbitalPath";
import { GroundTrack } from "./GroundTrack";
import { SatelliteTrail } from "./SatelliteTrail";
import { SelectedSatelliteMarker } from "./SelectedSatelliteMarker";
import { LaunchSites } from "./LaunchSites";
import { SunLight } from "./SunLight";
import { Sky } from "./Sky";
import { CameraFrameDriver } from "./CameraFrameDriver";
import { DeepSpace } from "./DeepSpace";
import { ObserverOverlay } from "./ObserverOverlay";
import { cameraPosition } from "@/lib/cameraState";
import { useFlybys } from "@/hooks/useFlybys";
import { atmosphereWatch } from "@/lib/tle";
import { useStore } from "@/hooks/useStore";
import { useAllTLEData } from "@/hooks/useTLEData";
import { propagateAt } from "@/lib/coordinates";
import { advanceSimMs, getSimMs, getSimTime } from "@/lib/simClock";
import type { SatelliteRecord } from "@/types/satellite";

// Advances the sim clock once per rendered frame, outside React state.
// Publishes a snapshot to the store only when the displayed second changes
// (throttled to ≥200 ms real time at high speeds) so UI clocks stay current
// without per-frame re-renders across the app.
function SimClockDriver() {
  const lastPubSec = useRef(Math.floor(getSimMs() / 1000));
  const lastPubReal = useRef(0);

  useFrame((_, delta) => {
    const { playing, timeSpeed, setSimTime } = useStore.getState();
    if (playing && timeSpeed !== 0) {
      // Cap delta so a backgrounded tab doesn't fast-forward on refocus
      advanceSimMs(Math.min(delta, 0.1) * 1000 * timeSpeed);
    }
    const sec = Math.floor(getSimMs() / 1000);
    const real = performance.now();
    if (sec !== lastPubSec.current && real - lastPubReal.current >= 200) {
      lastPubSec.current = sec;
      lastPubReal.current = real;
      setSimTime(getSimTime());
    }
  });

  return null;
}

// Smooth camera animator — handles both satellite and fixed-position jumps
function CameraJumper() {
  const jumpTarget = useStore((s) => s.jumpTarget);
  const setJumpTarget = useStore((s) => s.setJumpTarget);
  const jumpPosition = useStore((s) => s.jumpPosition);
  const setJumpPosition = useStore((s) => s.setJumpPosition);
  const zoomRequest = useStore((s) => s.zoomRequest);
  const requestZoom = useStore((s) => s.requestZoom);
  const cameraRequest = useStore((s) => s.cameraRequest);
  const setCameraRequest = useStore((s) => s.setCameraRequest);
  const { camera } = useThree();
  const targetVec   = useRef(new THREE.Vector3());
  const startPos    = useRef(new THREE.Vector3());
  const endPos      = useRef(new THREE.Vector3());
  const jumping     = useRef(false);
  const progress    = useRef(0);

  const startJump = useCallback((scenePos: { x: number; y: number; z: number }, orbitDist: number) => {
    const dir = new THREE.Vector3(scenePos.x, scenePos.y, scenePos.z).normalize();
    startPos.current.copy(camera.position);
    endPos.current.copy(dir.multiplyScalar(orbitDist));
    targetVec.current.set(scenePos.x, scenePos.y, scenePos.z);
    progress.current = 0;
    jumping.current = true;
  }, [camera]);

  // Jump to satellite's position at the current *sim* time, so the camera
  // lands on the satellite even when the user has scrubbed the clock.
  useEffect(() => {
    if (!jumpTarget) return;
    try {
      const satrec = satellite.twoline2satrec(jumpTarget.line1, jumpTarget.line2);
      const pos = propagateAt(satrec, getSimTime());
      if (pos) {
        // End outside the satellite's own radius, otherwise a high orbit
        // (MEO/GEO) leaves the camera between the Earth and the satellite
        // with the target behind it.
        const satDist = Math.hypot(pos.x, pos.y, pos.z);
        startJump(pos, Math.min(Math.max(camera.position.length() * 0.5, satDist * 1.8, 20), 200));
      }
    } catch { /* ignore */ }
    setJumpTarget(null);
  }, [jumpTarget, camera, setJumpTarget, startJump]);

  // Jump to a fixed scene position (e.g. launch site on Earth surface)
  useEffect(() => {
    if (!jumpPosition) return;
    // A launch site is on the ground — stop riding along with a satellite
    useStore.getState().setFollowSat(false);
    startJump(jumpPosition, 9); // zoom in close to Earth surface
    setJumpPosition(null);
  }, [jumpPosition, setJumpPosition, startJump]);

  // Zoom straight in or out along the current view direction, looking at the
  // Earth (used to pull back to lunar distances and to come home again)
  useEffect(() => {
    if (zoomRequest === null) return;
    startPos.current.copy(camera.position);
    endPos.current.copy(camera.position).setLength(zoomRequest);
    targetVec.current.set(0, 0, 0);
    progress.current = 0;
    jumping.current = true;
    requestZoom(null);
  }, [zoomRequest, camera, requestZoom]);

  // Camera position restored from a shared link — placed directly, no flight
  useEffect(() => {
    if (!cameraRequest) return;
    jumping.current = false;
    camera.position.set(cameraRequest[0], cameraRequest[1], cameraRequest[2]);
    camera.lookAt(0, 0, 0);
    setCameraRequest(null);
  }, [cameraRequest, camera, setCameraRequest]);

  useFrame(() => {
    cameraPosition.x = camera.position.x;
    cameraPosition.y = camera.position.y;
    cameraPosition.z = camera.position.z;
    if (!jumping.current) return;
    // While following, CameraFrameDriver owns the camera
    const { followSat, selectedSat } = useStore.getState();
    if (followSat && selectedSat) {
      jumping.current = false;
      return;
    }
    progress.current = Math.min(progress.current + 0.035, 1);
    const t = 1 - Math.pow(1 - progress.current, 3); // cubic ease-out
    camera.position.lerpVectors(startPos.current, endPos.current, t);
    camera.lookAt(targetVec.current);
    if (progress.current >= 1) jumping.current = false;
  });

  return null;
}

export function SceneCanvas() {
  const selectedSat = useStore((s) => s.selectedSat);
  const setSelectedSat = useStore((s) => s.setSelectedSat);
  const showOrbitPath = useStore((s) => s.showOrbitPath);
  const showGroundTrack = useStore((s) => s.showGroundTrack);
  const showSatTrail = useStore((s) => s.showSatTrail);
  const enabledCategories = useStore((s) => s.enabledCategories);
  const showLaunchSites = useStore((s) => s.showLaunchSites);
  const showSearch = useStore((s) => s.showSearch);
  const setShowSearch = useStore((s) => s.setShowSearch);
  const following = useStore((s) => s.followSat && s.selectedSat !== null);
  const showReentryWatch = useStore((s) => s.showReentryWatch);
  const showFlybys = useStore((s) => s.showFlybys);
  const observer = useStore((s) => s.observer);
  const pendingSatId = useStore((s) => s.pendingSatId);
  const setPendingSatId = useStore((s) => s.setPendingSatId);

  const positionsRef = useRef(new Float32Array(0));
  const posValidRef  = useRef(new Uint8Array(0));

  const [tapPos, setTapPos] = useState<{ x: number; y: number } | null>(null);
  const pointerDownRef = useRef<{ x: number; y: number } | null>(null);

  // '/' key opens search from anywhere
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      // Typing "/" into a text field is just typing; the time scrubber is
      // an <input> too, but not one you type into
      const typing = e.target instanceof HTMLInputElement && e.target.type !== "range";
      if (e.key === "/" && !showSearch && !typing) {
        e.preventDefault();
        setShowSearch(true);
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [showSearch, setShowSearch]);

  const { satellites } = useAllTLEData(enabledCategories);
  const { flybys } = useFlybys(showFlybys);

  // A shared link names a satellite before the catalogue has loaded
  useEffect(() => {
    if (pendingSatId === null) return;
    const sat = satellites.find((s) => s.noradId === pendingSatId);
    if (sat) {
      setSelectedSat(sat);
      setPendingSatId(null);
    }
  }, [pendingSatId, satellites, setSelectedSat, setPendingSatId]);

  const highlightIds = useMemo(
    () =>
      showReentryWatch
        ? new Set(atmosphereWatch(satellites).map((w) => w.sat.noradId))
        : null,
    [showReentryWatch, satellites]
  );

  const handleSelect = useCallback(
    (sat: SatelliteRecord | null) => setSelectedSat(sat),
    [setSelectedSat]
  );

  const handlePointerDown = useCallback((e: React.PointerEvent) => {
    pointerDownRef.current = { x: e.clientX, y: e.clientY };
  }, []);

  const handlePointerUp = useCallback((e: React.PointerEvent) => {
    const start = pointerDownRef.current;
    pointerDownRef.current = null;
    if (!start) return;
    if (Math.hypot(e.clientX - start.x, e.clientY - start.y) > 8) return;
    setTapPos({ x: e.clientX, y: e.clientY });
  }, []);

  return (
    <div className="h-full w-full" onPointerDown={handlePointerDown} onPointerUp={handlePointerUp}>
      <Canvas
        // far plane reaches past the asteroid flybys (tens of lunar distances)
        camera={{ position: [0, 0, 25], fov: 45, near: 0.1, far: 60000 }}
        gl={{ antialias: true, alpha: false }}
        style={{ background: "#000008", touchAction: "none" }}
      >
        <SimClockDriver />
        <ambientLight intensity={0.1} />
        <SunLight />
        <Sky />

        <Suspense fallback={null}>
          <Earth />
        </Suspense>

        <OrbitalShells />

        {showLaunchSites && (
          <Suspense fallback={null}>
            <LaunchSites />
          </Suspense>
        )}

        <Suspense fallback={null}>
          <SatelliteCloud
            satellites={satellites}
            positionsRef={positionsRef}
            posValidRef={posValidRef}
            highlightIds={highlightIds}
          />
        </Suspense>

        {showFlybys && <DeepSpace flybys={flybys} />}

        {observer && (
          <ObserverOverlay
            observer={observer}
            satellites={satellites}
            positionsRef={positionsRef}
            posValidRef={posValidRef}
          />
        )}

        <SatelliteSelector
          satellites={satellites}
          positionsRef={positionsRef}
          posValidRef={posValidRef}
          tapPos={tapPos}
          onSelect={handleSelect}
          onClearTap={() => setTapPos(null)}
        />

        {/* Selection reticle always shows (independent of overlay toggles) */}
        {selectedSat && <SelectedSatelliteMarker sat={selectedSat} />}
        {selectedSat && showSatTrail && <SatelliteTrail sat={selectedSat} />}
        {selectedSat && showOrbitPath && <OrbitalPath sat={selectedSat} />}
        {selectedSat && showGroundTrack && <GroundTrack sat={selectedSat} />}

        <CameraJumper />
        <CameraFrameDriver />

        <OrbitControls
          enablePan={false}
          // Pivot is the Earth's center normally, the satellite when following
          minDistance={following ? 0.4 : 7}
          maxDistance={showFlybys ? 15000 : 200}
          rotateSpeed={0.5}
          zoomSpeed={0.8}
          enableDamping
          dampingFactor={0.1}
          makeDefault
        />
      </Canvas>
    </div>
  );
}
