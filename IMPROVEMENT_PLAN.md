# EarthOrbitVisualizer — Codebase Analysis & Improvement Plan

*Analysis date: 2026-06-10. Build status at time of analysis: `tsc --noEmit`, `next lint`, and `next build` all pass cleanly.*

This document catalogs weaknesses found in a full read of the codebase (all source, config, and markdown files) and lays out a phased plan to address them. Items are ordered by severity within each section.

---

## 1. What's already good

Worth stating so the plan doesn't throw it away:

- Clean separation of pure orbital math (`src/lib/`) from React components.
- Correct ECI→ECEF→scene transform pipeline, consistent across satellites, ground tracks, and the sun vector (`solar.ts` matches `eciToEcf` conventions).
- Instanced mesh for the satellite cloud (single draw call), shared `Float32Array` position buffer reused by the screen-space tap selector — a smart, allocation-free picking approach.
- Server-side TLE proxy with CDN caching headers, custom User-Agent for CelesTrak.
- Thoughtful mobile UX: safe-area insets, 44 px tap targets, collapsible/draggable panel.
- The learning-mode content (shell cards) is genuinely good educational material.

---

## 2. Critical issues (correctness & performance)

### C1. Simulation clock runs at ~half speed and churns the rAF loop
`SceneCanvas.tsx:88-102` — the clock effect lists `simTime` in its dependency array and calls `setSimTime` inside the rAF tick. Every tick therefore tears the effect down and re-creates it; the cleanup resets `lastTs` to `null`, so the next tick only records a timestamp without advancing time. The result alternates record/advance frames: **at "1×" the sim clock actually advances at roughly 0.5× real time**, and the rAF loop is cancelled and rescheduled every frame.

**Fix:** advance time inside a single stable rAF loop (or R3F `useFrame`) using refs; read `timeSpeed`/`playing` from refs or `useStore.getState()`. Publish `simTime` to the store at a low rate (see C2).

### C2. Every UI component re-renders at animation-frame rate
`setSimTime` updates the Zustand store ~60×/s, and **every consumer calls `useStore()` with no selector**, subscribing to the whole store. So `ControlPanel`, `InfoPanel`, `TimeControl`, `SearchPanel`, `LearningCard`, `OrbitalShells`, and `SceneCanvas` itself all re-render every frame, whether or not they display the clock. `InfoPanel`'s `useMemo` depends on `simTime`, so it also re-runs `twoline2satrec` every frame.

**Fix (two parts):**
1. Keep the high-frequency clock out of React state entirely: store it in a ref/external object that `useFrame` consumers read directly, and push a store update only ~1×/s for the UI clock display.
2. Use Zustand selectors everywhere (`useStore((s) => s.selectedSat)` etc.) so components subscribe only to what they render.

### C3. All satrecs are re-parsed every frame
`useAllTLEData` returns a fresh array from `flatMap` on every call. Because `SceneCanvas` re-renders every frame (C1/C2), `SatelliteCloud` receives a new `satellites` array identity each frame, which invalidates the `satrecCache` and `colors` `useMemo`s — **`twoline2satrec` runs for every satellite (potentially ~3,000) on every render**. This is likely the single largest CPU sink in the app.

**Fix:** memoize the merged array inside `useAllTLEData` (`useMemo` keyed on the seven per-category results + enabled set). Fixing C1/C2 removes the per-frame trigger; the memo makes it robust regardless.

### C4. GroundTrack recomputes 120 SGP4 propagations every frame
`GroundTrack.tsx:14-23` depends on raw `simTime`, unlike `OrbitalPath` (throttled to 1 min via `simMinute`) and `SatelliteTrail` (throttled to 20 s via `simSlice`). While a satellite is selected with ground track on, that's ~120 propagations × 60 fps on the main thread.

**Fix:** apply the same time-slicing throttle used by its siblings (per-minute is fine for a ground track).

### C5. `classifyAltitude` misclassifies half the GEO band, and eccentric orbits entirely
`tle.ts:50-55` — the `altitudeKm < MEO_MAX` (35,786) check runs *before* the GEO tolerance check (±500 km), so a satellite at 35,500 km returns `"MEO"` even though it's inside the intended GEO band. Only altitudes in [35,786, 36,286) can ever reach the GEO branch. Separately, classification uses a single instantaneous altitude snapshot, so a Molniya-type HEO satellite sampled near perigee is labeled "LEO" — the `"HEO"` label is nearly unreachable.

**Fix:** check GEO tolerance first; classify from orbital elements (`satrec.no` → semi-major axis, `satrec.ecco` for eccentricity) rather than instantaneous altitude, with HEO defined by eccentricity threshold.

### C6. Web Worker propagation (stated target) is not implemented
CLAUDE.md lists "Web Worker for SGP4 propagation (keeps main thread free)" as a key optimization and 60 fps with 5,000 satellites as a target. All propagation currently runs on the main thread inside `useFrame`. After C1–C4 land, this is the next ceiling-raiser: move batch propagation to a worker that fills a transferable `Float32Array` (or `SharedArrayBuffer`), with the render thread just consuming positions.

---

## 3. High-value functional gaps

### F1. PWA is half-built
The manifest, icons, and meta tags exist, but **there is no service worker** — `next-pwa` (promised in CLAUDE.md) isn't in `package.json`. The app is not installable-with-offline and caches nothing. Either add `next-pwa`/`serwist` with a Workbox config (cache shell, textures, last-good TLE response), or update CLAUDE.md to descope offline support.

### F2. Disabled categories are still fetched
`useAllTLEData` always runs all seven SWR hooks with active keys, so all seven CelesTrak categories download even when the user has them toggled off. Keep the fixed hook count (rules of hooks) but pass a conditional key: `useSWR(enabled ? url : null, …)`.

### F3. No error boundaries or meaningful error UX
A fetch failure surfaces only as a tiny "err" string in `CategoryFilter`; there's no retry affordance, no toast, and no React error boundary around the `Canvas` (a WebGL context loss or shader error currently white-screens the page). Add an error boundary wrapping `SceneCanvas`, and a visible "category failed to load — retry" state.

### F4. Time travel silently exceeds TLE validity
The "−1y" preset propagates TLEs a full year from epoch; SGP4 is meaningless at that range (CLAUDE.md itself notes ~days of validity). The InfoPanel already has a TLE-age warning — extend the same concept to the time controls: warn (or clamp) when |simTime − epoch| exceeds ~7 days. Also: `TIME_SPEEDS` has no reverse speeds; a "−10×" option is cheap and useful for an educational tool.

### F5. Camera jump uses wall-clock time, not sim time
`CameraJumper` (`SceneCanvas.tsx:45`) propagates the jump target at `new Date()` while the rest of the scene renders at `simTime`. If the user has scrubbed time, the camera flies to where the satellite *isn't*. Use the sim clock. Also, the jump animates `camera.lookAt` without updating the `OrbitControls` target, so the first drag after a jump snaps the view back toward Earth center — set `controls.target` at jump end.

### F6. Day/night rendering is incorrect
`Earth.tsx` applies the night-lights texture as a uniform `emissiveMap`, so city lights glow on the daylit side too. CLAUDE.md promises a sun-angle day/night blend. This needs a small custom shader (or `onBeforeCompile` patch) mixing day/night maps by `dot(normal, sunDir)`. Cloud layer could also rotate slowly for life.

### F7. User preferences don't persist
Enabled categories, launch-site toggles, and trail/orbit/track switches reset on every load. Zustand's `persist` middleware + a Set⇄array serializer is ~20 lines.

---

## 4. Code quality, conventions & project hygiene

- **Q1. Zero tests.** CLAUDE.md mandates co-located `*.test.ts`, and `src/lib/` is pure-function and ideal for it — yet no test runner is even installed. Add Vitest; first targets: `parseTLEText` (malformed input, 2-line format, blank lines), `parseTLEEpoch` (century rollover at 57), `classifyAltitude` (boundary cases — would have caught C5), `latLonToScene`/`eciToScene` (known fixtures), `solar.ts` (solstice/equinox sun direction sanity).
- **Q2. No CI.** No `.github/workflows`. Add a workflow running `type-check`, lint, tests, and build on PRs (Phase 6 in CLAUDE.md).
- **Q3. CLAUDE.md has drifted badly from reality.** It describes files that don't exist (`Atmosphere.tsx`, `useSatellitePositions.ts`, `CategoryBadge.tsx`, `tailwind.config.ts`), outdated CelesTrak URLs (SOCRATES/SATCAT vs. the actual `gp.php`), Next 14 (actual: 15), and a phase checklist frozen at "Phase 1 — current" while Phases 2–4 are essentially done. Stale agent/developer docs actively mislead future work — rewrite to match the code.
- **Q4. Adding a category touches four hand-synced places:** the `OrbitCategory` union, `CELESTRAK_GROUPS`, the seven hard-coded hooks in `useAllTLEData`, and the initial Set in `useStore`. Derive the union from `CELESTRAK_GROUPS` (`as const` + `typeof`), derive the default Set from it, and drive `useAllTLEData` from the list (fixed-length, so hook order stays stable).
- **Q5. Convention violations vs. CLAUDE.md:** heavy inline `style` objects in `LaunchSites.tsx` and `LearningCard.tsx` ("No inline styles — Tailwind classes only"); `SearchPanel.tsx` re-implements a local `cn()` instead of importing `@/lib/utils`.
- **Q6. Dead/incorrect constants:** `CELESTRAK_BASE` in `constants.ts` is unused and points at the wrong endpoint; `orbitalVelocityKms` hardcodes `6371` instead of `EARTH_RADIUS_KM`.
- **Q7. Typing nit:** in `route.ts`, `.filter(Boolean)` doesn't narrow `(SatelliteRecord | null)[]`; use a type-guard filter so the response type is honest.
- **Q8. `next lint` is deprecated** (warns at runtime, removed in Next 16) — migrate to the ESLint CLI per the codemod. Also set `metadataBase` to silence the build warning and fix OG image URLs in production.
- **Q9. Accessibility:** the launch-sites master toggle is a `role="checkbox"` span nested *inside* a `<button>` (nested interactive controls — invalid and unreachable by keyboard); icon buttons rely on emoji glyphs; satellites can only be selected by pointer (search partially compensates). Fix the nesting, add `aria-label`s, and ensure all toggles are tabbable.
- **Q10. README is two lines.** No setup steps, screenshot, feature list, or link to live deployment. For a portfolio-grade project this is the first thing visitors see.
- **Q11. `vercel.json` is entirely redundant** (restates Vercel's Next.js defaults) — delete or leave; zero risk either way.
- **Q12. SWR retry/cache asymmetry:** dev-server requests hit CelesTrak directly on every reload (the CDN `s-maxage` only helps deployed environments). Consider an in-memory/server cache in the route handler so local dev doesn't hammer CelesTrak.

---

## 5. Phased plan

### Phase A — Correctness & frame-rate fixes (small diffs, biggest payoff) ✅ DONE
1. ~~Rework the sim clock~~ — `src/lib/simClock.ts` holds time outside React; `SimClockDriver` (useFrame) advances it and publishes to the store only when the displayed second changes, throttled to ≥200 ms real time (fixes C1, half of C2).
2. ~~Convert all `useStore()` calls to selector form~~ (C2).
3. ~~Memoize the merged satellite array in `useAllTLEData`; conditional SWR keys for disabled categories~~ (C3, F2).
4. ~~Throttle `GroundTrack` recomputation~~ — per-sim-minute, matching `OrbitalPath` (C4).
5. ~~Fix orbit classification~~ — `classifyAltitude` ordering fixed; new `classifyOrbit(satrec)` classifies from mean elements (semi-major axis + eccentricity, HEO when e > 0.25), used by InfoPanel (C5). Camera jump now propagates at sim time (F5). *Correction to the F5 write-up: the predicted post-jump "snap back" doesn't actually occur — the jump path is collinear with Earth center, so looking at the satellite and at the origin are the same direction; the OrbitControls target was therefore left at the origin.*

### Phase B — Test & CI safety net ✅ DONE
6. ~~Add Vitest + first test suite over `src/lib/`~~ — 30 tests across `tle.test.ts`, `coordinates.test.ts`, `solar.test.ts`, including the C5 boundary regressions (Q1). *The suite immediately caught a new bug: `twoline2satrec` doesn't throw on malformed lines, so `tleToSatelliteRecord` emitted NaN records instead of null — now rejected explicitly.* `tleToSatelliteRecord` gained an injectable `at` date for deterministic tests.
7. ~~GitHub Actions workflow~~ — `.github/workflows/ci.yml`: type-check → lint → test → build on PRs and pushes to `main`; `lint` script migrated from deprecated `next lint` to the ESLint CLI with flat-config ignores (Q2, Q8).
8. ~~Rewrite CLAUDE.md to match reality; flesh out README~~ (Q3, Q10).

### Phase C — Visual & UX correctness ✅ DONE
9. ~~Day/night terminator shader~~ — `onBeforeCompile` patch on the Phong material gates the night-lights emissive map by view-space sun angle (smoothstep across the terminator), keeping the stock lighting/normal-map pipeline; cloud layer drifts deterministically with sim time (F6).
10. ~~Error boundary + retry UI~~ — `ErrorBoundary` wraps the canvas with a reload fallback; `useTLEData` exposes `retry()` (SWR mutate); per-category "⟳ retry" buttons in `CategoryFilter` and a failed-load banner in `ControlPanel` (F3).
11. ~~TLE-validity warning~~ — TimeControl shows an amber banner when |simTime − now| > 7 days; added a −1 min/s rewind speed (F4).
12. ~~Persist preferences~~ — Zustand `persist` (localStorage) for category/site-type sets and overlay toggles, with Set⇄array serialization and `skipHydration` + post-mount rehydrate to avoid SSR mismatches (F7).
13. ~~Accessibility + inline styles~~ — launch-sites master toggle is now a real keyboard-reachable `role="switch"` button (was a checkbox-span nested inside a button); aria labels/pressed/expanded added; static inline styles in `LaunchSites`/`LearningCard` converted to Tailwind — only per-type dynamic colors remain inline, by necessity (Q9, Q5).

### Phase D — Scale & PWA ✅ DONE
14. ~~Web Worker SGP4 propagation with transferable position buffers~~ — `src/workers/propagator.worker.ts` propagates off the main thread; position/valid `ArrayBuffer`s ping-pong via transfer (zero-copy). A shared `propagateBatch()` in `coordinates.ts` is used by both the worker and a main-thread fallback (when `Worker` is unavailable or errors), and is unit-tested. A generation guard discards stale responses after the satellite list changes (C6).
15. ~~Service worker / PWA~~ — Serwist (`@serwist/next`) with `src/app/sw.ts`: precaches the app shell, cache-first for `/textures/*`, network-first with a 7-day fallback for `/api/satellites*` (last-good TLE offline). Disabled in dev to preserve hot reload; generated `public/sw.js` is gitignored (F1).
16. ~~Category-config consolidation + hygiene~~ — `CELESTRAK_GROUPS` is now the single source of truth: `OrbitCategory` is derived from it (`typeof … [number]["id"]`), the default enabled set comes from `ORBIT_CATEGORIES`, and the per-category hooks in `useAllTLEData` are exhaustiveness-checked against the union (Q4). Removed the dead/incorrect `CELESTRAK_BASE` constant and fixed `orbitalVelocityKms` to use `EARTH_RADIUS_KM` (Q6); the API route now uses a type-guard filter (Q7), gained a module-level cache that spares CelesTrak on dev reloads and serves stale data when upstream is down (Q12); deleted the redundant `vercel.json` and set `metadataBase` to fix the build warning and OG image URLs (Q11, Q8).

Each phase is independently shippable; Phase A alone should roughly double effective frame budget and fix the user-visible clock-speed bug.

### Phase E — Mobile friendliness ✅ DONE
A focused pass after the deploy fix, prioritising small-screen usability:
- **Safe-area insets now actually work** — added `viewportFit: "cover"` to the viewport export. Without it, every existing `env(safe-area-inset-*)` rule resolved to 0 on notched phones.
- **Dynamic viewport height** — the root uses `h-dvh` (with a `100dvh` CSS fallback on `main`) so the bottom time controls are never trapped behind the mobile URL bar (`100vh` overshoots the visible area).
- **No iOS focus-zoom** — the search input moved to 16px (`text-base`); iOS auto-zooms inputs below 16px. Also disabled autocorrect/-capitalize on it.
- **InfoPanel no longer covers the time controls** — on phones it's top-anchored and scrollable (was bottom-anchored at `5rem`, overlapping the taller TimeControl); desktop keeps the right-center placement.
- **ControlPanel** starts collapsed on phones (globe unobstructed on first load) and gained `max-height` + scroll so a fully-expanded panel can't run off a short screen.
- **TimeControl** no longer overflows narrow screens — the warning banner wraps/clamps to `92vw`, and the speed row (which now actually includes the −1m/s rewind that Phase C added to the model but never rendered) scrolls horizontally instead of pushing the bar off-page.
- **Touch targets & feel** — enlarged the shell ⓘ buttons, modal close/nav, and search-clear to ≥44px; added `enableDamping` to OrbitControls for smoother touch camera momentum; killed tap-highlight flash, long-press callout, and overscroll bounce globally.

### Phase F — Intuitiveness & delight ✅ DONE
- **Selection reticle** — `SelectedSatelliteMarker` locks a pulsing halo + wireframe shell to the selected satellite's live position so it's findable among thousands of dots; always shown when a satellite is selected, independent of the trail/orbit/track toggles.
- **Search reachable on phones** — the collapsed control panel (now the phone default) gained its own search button beside the menu, so search isn't buried one tap deep behind the hamburger.
- **First-run gesture hint** — a one-time, non-blocking pill ("drag to rotate · scroll or pinch to zoom · tap a satellite to inspect") that auto-dismisses on first interaction or after 8s and never returns (localStorage `eov-hint-seen`).

### Phase G — Truthfulness pass ✅ DONE
What the app shows, rather than how it is built:
- **Picking respects the globe** — `SatelliteSelector` skips satellites hidden behind the Earth (`isOccludedByEarth`) and ones behind the camera; a tap on empty space deselects.
- **The orbit line is the orbit** — `getOrbitPath` used to convert every point to the Earth-fixed frame at its own timestamp, drawing LEO orbits as open spirals and GEO orbits as a dot. It now returns the closed inertial ellipse, which `OrbitalPath` rotates westward each frame (`orbitFrameRotationY`).
- **Live info panel** — altitude, speed and sub-satellite point are propagated at the sim clock (`getLiveState`); perigee/apogee come from mean elements. Previously altitude was a fetch-time snapshot and speed assumed a circular orbit at that altitude.
- **Full catalogue** — Starlink is no longer the first 2,000 lines of its file; added OneWeb and an "Other Active" category (CelesTrak `active` minus the mega-constellations); GPS widened to all GNSS; debris merges the four largest fragmentation events. Objects listed in several groups are de-duplicated. To carry ~20k objects the cloud writes instance matrices directly and uses 20-triangle markers.
- Also: the camera jump for MEO/GEO targets ended *inside* the satellite's orbit with the target behind the camera; the clock's unavoidable hydration text mismatch is now suppressed.

Verified in headless Chromium against a production build with a synthetic 19k-object catalogue (CelesTrak was unreachable from the sandbox): near-side-only picking, deselect, live values ticking, closed LEO/GEO/Molniya orbit lines, cross-category de-duplication. **Not verified:** the new CelesTrak group names against the live API, and frame rate on real GPU hardware.

### Phase H — Camera reference frames ✅ DONE
- **Follow camera** — "Follow with camera" in the info panel flies to a chase view (above, behind and slightly out of plane; steeper for high orbits so the Earth stays in shot) and then rides along with the satellite, horizon-locked. Drag and zoom keep working, pivoting on the satellite. Selecting another satellite retargets; deselecting or jumping to a launch site releases.
- **Inertial view** — a toggle beside the time presets holds the stars (and orbit planes) still while the Earth turns underneath. Persisted with the other preferences.
- **Star field rotates with the inertial frame** — it used to be bolted to the Earth while the sun moved.
- **Distance-scaled markers** — the 40 km marker spheres became boulders in the chase view; they now keep roughly their default on-screen size.

Verified in headless Chromium (same synthetic catalogue): the followed satellite stays centred while time runs at 1 min/s for LEO and GEO targets, release returns the pivot to the Earth, and in inertial view at 1 h/s the Earth rotates under a fixed sky.

### Phase I — Incoming: reentries and flybys ✅ DONE
A new "Incoming" section in the control panel answers "what is coming down, and what is passing by":
- **Entering the atmosphere** — lists tracked objects whose perigee is below 300 km (reentering / decaying / skimming past on an eccentric orbit), lowest first, and draws them red and enlarged. Clicking one selects and jumps to it; the info panel carries a matching warning. Derived from the loaded catalogue, so it only covers enabled categories.
- **Asteroid flybys** — fetches the closest asteroid passes of the next 60 days from NASA/JPL with real trajectories, and zooms the camera out to lunar distances: Moon and its orbit for scale, each asteroid's track, a label at closest approach and a live marker when the clock is inside its ±3-day window. Selecting one frames its pass; a button sets the clock to 6 h before closest approach.
- The star field now travels with the camera, and the far view is always inertial.

Verified in headless Chromium with the flybys route running against the live JPL APIs (20 asteroids, all with trajectories, sampled miss distances matching JPL's published ones). Satellite data was still synthetic — CelesTrak resets connections from the sandbox.

### Phase J — Above me, scrubbing, sharing, polish ✅ DONE
- **Above Me** — give a location (browser geolocation or typed coordinates; it stays in localStorage) and the globe marks the spot, rings the ground footprint of the 550 km shell and draws sight lines to the ten satellites highest in your sky. The panel counts everything above 10°, lists the highest, and predicts the next ISS pass (rise direction, peak elevation, duration) with a button that sets the clock to just before it.
- **Time scrubber** — a slider across ±3 days around the present, relative step buttons (−1d/−1h/+1h/+1d) replacing the meaningless "−1y" preset, a "Now" button that returns to live, and a −1 h/s rewind speed.
- **Shareable links** — "Share" writes the selected satellite, sim time and camera position into the URL fragment and copies it; opening the link restores the view.
- **Atmosphere** — the flat 6 % blue sphere became an additive rim-glow shader lit on the sunward side with a warm terminator; the sun light was raised so the day side reads as day.
- **Textures** — JPEG → WebP (2.4 MB → 1.1 MB) with an 11 kB preview painted first.
- **"Reentering Soon" category** — CelesTrak's own decay list (rocket bodies and debris no other group carries), which also feeds the atmosphere watch.
- **Housekeeping** — API routes moved off the deprecated Edge runtime, one retry per CelesTrak file, `SearchPanel`'s duplicate `cn()` removed, `/` opens search even while the scrubber has focus, Playwright smoke test (`npm run e2e`) plus CI job.

Verified against the **live CelesTrak API** (Dec 2026): every group name resolves, 18,436 unique objects load, and the app runs with the full catalogue in headless Chromium at desktop and phone sizes. **Still not verified:** frame rate on real GPU hardware (software rendering only here) and PWA install/offline on a real device.

---

## 6. Status

All phases (A–J) are complete. Every catalogued item (C1–C6, F1–F7, Q1–Q12) has been addressed, except the deliberately-deferred taste/visual passes noted inline (e.g. night-light color tuning), which need a browser to evaluate. `type-check`, `lint`, the 33-test Vitest suite, and `next build` all pass; a production-server smoke test confirms the page, generated `sw.js`, manifest, and API route all serve correctly.

Remaining follow-ups worth tracking separately (out of original scope):
- **Worker propagation is verified by build + unit tests, not in a live browser** — the transfer/ping-pong path and fallback should get a visual confirmation on a deployed preview, ideally with the full Starlink set enabled to validate the 5k-satellite/60fps target.
- **PWA install + offline behaviour** likewise needs a real device/browser check (service workers don't run in the dev server).
- **`npm audit`** reports a few advisories pulled in transitively by the Serwist toolchain — worth a periodic review.
