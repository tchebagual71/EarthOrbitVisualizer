"use client";
import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { Line } from "@react-three/drei";
import * as THREE from "three";
import { useStore, type AboveMeEntry } from "@/hooks/useStore";
import { latLonToScene } from "@/lib/coordinates";
import { elevationDeg, footprintRadiusDeg, MIN_ELEVATION_DEG, type Observer } from "@/lib/observer";
import { EARTH_RADIUS_SCENE } from "@/lib/constants";
import type { SatelliteRecord } from "@/types/satellite";

const SIGHT_LINES = 10;       // lines drawn to the highest satellites
const SCAN_INTERVAL_MS = 1000;
const FOOTPRINT_ALT_KM = 550; // the busiest shell (Starlink)
const COLOR = "#4ade80";

interface Props {
  observer: Observer;
  satellites: SatelliteRecord[];
  positionsRef: React.MutableRefObject<Float32Array>;
  posValidRef: React.MutableRefObject<Uint8Array>;
}

// Marks where the observer stands, rings the patch of sky-traffic they can
// see, and draws sight lines to the satellites highest in their sky.
export function ObserverOverlay({ observer, satellites, positionsRef, posValidRef }: Props) {
  const setAboveMe = useStore((s) => s.setAboveMe);
  const site = useMemo(() => latLonToScene(observer.lat, observer.lon), [observer]);
  const markerPos = useMemo(
    () => latLonToScene(observer.lat, observer.lon, EARTH_RADIUS_SCENE * 1.003),
    [observer]
  );

  // Ground circle inside which a 550 km satellite is above the threshold
  const footprint = useMemo(() => {
    const up = new THREE.Vector3(site.x, site.y, site.z).normalize();
    const east = new THREE.Vector3(0, 1, 0).cross(up);
    if (east.lengthSq() < 1e-6) east.set(1, 0, 0);
    east.normalize();
    const north = up.clone().cross(east);
    const a = (footprintRadiusDeg(FOOTPRINT_ALT_KM) * Math.PI) / 180;
    const r = EARTH_RADIUS_SCENE * 1.004;
    const pts: [number, number, number][] = [];
    for (let i = 0; i <= 96; i++) {
      const t = (i / 96) * 2 * Math.PI;
      const v = up.clone().multiplyScalar(Math.cos(a))
        .addScaledVector(east, Math.sin(a) * Math.cos(t))
        .addScaledVector(north, Math.sin(a) * Math.sin(t))
        .multiplyScalar(r);
      pts.push([v.x, v.y, v.z]);
    }
    return pts;
  }, [site]);

  const lineGeometry = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(SIGHT_LINES * 6), 3));
    g.setDrawRange(0, 0);
    return g;
  }, []);
  useEffect(() => () => lineGeometry.dispose(), [lineGeometry]);

  const topIdx = useRef<number[]>([]);
  const lastScan = useRef(0);

  // A new catalogue invalidates the indices from the previous scan
  useEffect(() => {
    topIdx.current = [];
    lastScan.current = 0;
  }, [satellites, observer]);

  useEffect(() => () => setAboveMe(null), [setAboveMe]);

  useFrame(() => {
    const pos = positionsRef.current;
    const valid = posValidRef.current;
    if (valid.length !== satellites.length) return;

    const now = performance.now();
    if (now - lastScan.current >= SCAN_INTERVAL_MS) {
      lastScan.current = now;
      const target = { x: 0, y: 0, z: 0 };
      const best: { i: number; el: number }[] = [];
      let count = 0;
      for (let i = 0; i < valid.length; i++) {
        if (!valid[i]) continue;
        target.x = pos[i * 3];
        target.y = pos[i * 3 + 1];
        target.z = pos[i * 3 + 2];
        const el = elevationDeg(site, target);
        if (el < MIN_ELEVATION_DEG) continue;
        count++;
        if (best.length < SIGHT_LINES || el > best[best.length - 1].el) {
          best.push({ i, el });
          best.sort((a, b) => b.el - a.el);
          if (best.length > SIGHT_LINES) best.pop();
        }
      }
      topIdx.current = best.map((b) => b.i);
      const top: AboveMeEntry[] = best.map((b) => ({
        noradId: satellites[b.i].noradId,
        name: satellites[b.i].name,
        elevationDeg: b.el,
      }));
      setAboveMe({ count, top });
    }

    // Sight lines follow the satellites every frame
    const attr = lineGeometry.getAttribute("position") as THREE.BufferAttribute;
    const arr = attr.array as Float32Array;
    let n = 0;
    for (const i of topIdx.current) {
      if (!valid[i]) continue;
      arr.set([markerPos.x, markerPos.y, markerPos.z, pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]], n * 6);
      n++;
    }
    attr.needsUpdate = true;
    lineGeometry.setDrawRange(0, n * 2);
  });

  return (
    <group>
      <mesh position={[markerPos.x, markerPos.y, markerPos.z]}>
        <sphereGeometry args={[0.035, 12, 12]} />
        <meshBasicMaterial color={COLOR} />
      </mesh>
      <mesh position={[markerPos.x, markerPos.y, markerPos.z]}>
        <sphereGeometry args={[0.085, 12, 12]} />
        <meshBasicMaterial color={COLOR} transparent opacity={0.25} depthWrite={false} />
      </mesh>
      <Line points={footprint} color={COLOR} lineWidth={1.2} transparent opacity={0.7} />
      <lineSegments geometry={lineGeometry} frustumCulled={false}>
        <lineBasicMaterial color={COLOR} transparent opacity={0.55} depthWrite={false} />
      </lineSegments>
    </group>
  );
}
