"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useFrame, useLoader } from "@react-three/fiber";
import { TextureLoader } from "three";
import * as THREE from "three";
import { EARTH_RADIUS_SCENE } from "@/lib/constants";
import { getSunDirectionScene } from "@/lib/solar";
import { getSimTime } from "@/lib/simClock";

// Cloud layer drift relative to the surface, radians per sim-hour.
// Deterministic in sim time so scrubbing/rewind stay consistent.
const CLOUD_DRIFT_RAD_PER_SIM_HOUR = 0.01;

const ATMOSPHERE_RADIUS = EARTH_RADIUS_SCENE * 1.12;

const ATMOSPHERE_VERTEX = /* glsl */ `
  varying vec3 vWorldPos;
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorldPos = world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

// Rim glow: brightness depends on how close the line of sight passes to the
// surface (1 at the limb, 0 at the top of the shell), so it reads correctly
// from any camera position — including from inside the shell, where a plain
// fresnel term would light the whole sky. Lit only on the sunward side.
const ATMOSPHERE_FRAGMENT = /* glsl */ `
  uniform vec3 uSunDir;
  uniform float uInner;
  uniform float uOuter;
  varying vec3 vWorldPos;
  void main() {
    vec3 ray = normalize(vWorldPos - cameraPosition);
    float along = dot(-cameraPosition, ray);       // distance to closest approach
    if (along <= 0.0) discard;                     // looking away from the Earth
    vec3 closest = cameraPosition + ray * along;
    float h = clamp((length(closest) - uInner) / (uOuter - uInner), 0.0, 1.0);
    float glow = pow(1.0 - h, 3.0);
    float day = smoothstep(-0.25, 0.35, dot(normalize(closest), uSunDir));
    vec3 color = mix(vec3(1.0, 0.45, 0.2), vec3(0.3, 0.6, 1.0), smoothstep(0.0, 0.6, day));
    gl_FragColor = vec4(color * glow * (0.04 + 0.96 * day), 1.0);
  }
`;

interface FullTextures {
  day: THREE.Texture;
  night: THREE.Texture;
  clouds: THREE.Texture;
  normal: THREE.Texture;
}

export function Earth() {
  // A 11 kB preview paints the globe at once; the full set (~0.9 MB) swaps in
  // when it has arrived instead of holding the scene back.
  const preview = useLoader(TextureLoader, "/textures/earth-day-preview.webp");
  const [full, setFull] = useState<FullTextures | null>(null);

  useEffect(() => {
    let cancelled = false;
    const loader = new TextureLoader();
    const loaded: THREE.Texture[] = [];
    const load = async (name: string, srgb: boolean): Promise<THREE.Texture> => {
      const t = await loader.loadAsync(`/textures/${name}.webp`);
      if (srgb) t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 4;
      loaded.push(t);
      return t;
    };
    Promise.all([
      load("earth-day", true),
      load("earth-night", true),
      load("earth-clouds", true),
      load("earth-normal", false),
    ])
      .then(([day, night, clouds, normal]) => {
        if (!cancelled) setFull({ day, night, clouds, normal });
      })
      // Offline or blocked: the preview globe simply stays
      .catch(() => undefined);
    return () => {
      cancelled = true;
      loaded.forEach((t) => t.dispose());
    };
  }, []);

  const cloudsRef = useRef<THREE.Mesh>(null);
  // Sun direction in *view* space, shared with the shader uniform by reference
  const sunDirView = useRef(new THREE.Vector3(1, 0, 0));

  // Gate the night-lights emissive map to the dark side of the terminator.
  // Patching Phong keeps its lighting + normal-map pipeline intact.
  const onBeforeCompile = useCallback((shader: THREE.WebGLProgramParametersWithUniforms) => {
    shader.uniforms.uSunDirView = { value: sunDirView.current };
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform vec3 uSunDirView;")
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
        // City lights fade in across the terminator and vanish on the day side
        totalEmissiveRadiance *= smoothstep(0.05, -0.18, dot(normalize(normal), uSunDirView));`
      );
  }, []);

  const atmosphereUniforms = useMemo(
    () => ({
      uSunDir: { value: new THREE.Vector3(1, 0, 0) },
      uInner: { value: EARTH_RADIUS_SCENE },
      uOuter: { value: ATMOSPHERE_RADIUS },
    }),
    []
  );

  useFrame(({ camera }) => {
    const simTime = getSimTime();
    const dir = getSunDirectionScene(simTime);
    // World → view space; the shader's `normal` is in view space
    sunDirView.current.set(dir.x, dir.y, dir.z).transformDirection(camera.matrixWorldInverse);
    atmosphereUniforms.uSunDir.value.set(dir.x, dir.y, dir.z);

    if (cloudsRef.current) {
      cloudsRef.current.rotation.y =
        ((simTime.getTime() / 3_600_000) * CLOUD_DRIFT_RAD_PER_SIM_HOUR) % (2 * Math.PI);
    }
  });

  return (
    <group>
      {/* Earth surface — stationary in ECEF/scene space; sun light moves around it */}
      <mesh castShadow receiveShadow>
        <sphereGeometry args={[EARTH_RADIUS_SCENE, 64, 64]} />
        {/* Re-created when the full textures arrive: adding the emissive and
            normal maps changes the compiled shader */}
        <meshPhongMaterial
          key={full ? "full" : "preview"}
          map={full?.day ?? preview}
          emissiveMap={full?.night ?? null}
          emissive={new THREE.Color(0xffe0b3)}
          emissiveIntensity={full ? 1.0 : 0.0}
          normalMap={full?.normal ?? null}
          normalScale={new THREE.Vector2(0.5, 0.5)}
          specular={new THREE.Color(0x333333)}
          shininess={15}
          onBeforeCompile={onBeforeCompile}
        />
      </mesh>

      {/* Cloud layer */}
      {full && (
        <mesh ref={cloudsRef}>
          <sphereGeometry args={[EARTH_RADIUS_SCENE * 1.005, 64, 64]} />
          <meshPhongMaterial map={full.clouds} transparent opacity={0.35} depthWrite={false} />
        </mesh>
      )}

      {/* Atmosphere: additive rim glow on the inside of a shell ~760 km up */}
      <mesh>
        <sphereGeometry args={[ATMOSPHERE_RADIUS, 64, 64]} />
        <shaderMaterial
          vertexShader={ATMOSPHERE_VERTEX}
          fragmentShader={ATMOSPHERE_FRAGMENT}
          uniforms={atmosphereUniforms}
          side={THREE.BackSide}
          blending={THREE.AdditiveBlending}
          transparent
          depthWrite={false}
        />
      </mesh>
    </group>
  );
}
