import { useFrame } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import {
  AdditiveBlending,
  BoxGeometry,
  CircleGeometry,
  Color,
  ConeGeometry,
  DataTexture,
  InstancedBufferAttribute,
  InstancedMesh,
  LinearFilter,
  LinearMipmapLinearFilter,
  Matrix4,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  RepeatWrapping,
  RGBAFormat,
  ShaderMaterial,
  UniformsLib,
  UniformsUtils,
} from "three";
import { mulberry } from "../../world/random";
import { owner, rig } from "../../world/lights";
import { AMBER } from "../../world/palette";
import { Floor, UNREFLECTED } from "../../world/Mirror";
import { frame } from "../../world/quality";
import { RoadEnd } from "../../world/Route";
import { clamp01, smooth } from "../../world/scroll";
import { beamMaterial } from "./Car";
import { AHEAD, along, KERB, PERIOD } from "./sim";

/** Lamps stand every LAMP_GAP metres, on alternating sides. */
const LAMP_GAP = 24;
const LAMPS = PERIOD / LAMP_GAP;
const LAMP_REACH = 5.4;
const LAMP_HEIGHT = 6.8;
const DASH_GAP = 8;
const DASHES = PERIOD / DASH_GAP;
const CROSSINGS = [-104, -24, 56];
const STRIPES = 10;

const dummy = new Object3D();
const lampZ: number[] = [];
const lampOrder: number[] = [];
const hidden = new Matrix4().makeScale(0, 0, 0);

/** Wet-asphalt detail: a fine normal map for sparkle, and a roughness map of wheel tracks and puddles. */
function asphalt() {
  const size = 256;
  const random = mulberry(3);
  const grain = new Float32Array(size * size);
  for (let i = 0; i < grain.length; i++) grain[i] = random();
  const normal = new Uint8Array(size * size * 4);
  const at = (x: number, y: number) =>
    grain[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const dx = (at(x + 1, y) - at(x - 1, y)) * 1.5;
      const dy = (at(x, y + 1) - at(x, y - 1)) * 1.5;
      const length = Math.hypot(dx, dy, 1);
      const i = (y * size + x) * 4;
      normal[i] = (-dx / length) * 127 + 128;
      normal[i + 1] = (-dy / length) * 127 + 128;
      normal[i + 2] = (1 / length) * 127 + 128;
      normal[i + 3] = 255;
    }
  // Where the road holds water. Smooth noise on a small grid that repeats seamlessly.
  const ease = (v: number) => v * v * (3 - 2 * v);
  const step = (from: number, to: number, v: number) =>
    ease(clamp01((v - from) / (to - from)));
  const lattice = (cells: number) => {
    const values = new Float32Array(cells * cells);
    for (let i = 0; i < values.length; i++) values[i] = random();
    return (u: number, v: number) => {
      const fx = u * cells;
      const fy = v * cells;
      const x0 = Math.floor(fx);
      const y0 = Math.floor(fy);
      const tx = ease(fx - x0);
      const ty = ease(fy - y0);
      const c = (cx: number, cy: number) =>
        values[(cy % cells) * cells + (cx % cells)];
      return (
        (c(x0, y0) * (1 - tx) + c(x0 + 1, y0) * tx) * (1 - ty) +
        (c(x0, y0 + 1) * (1 - tx) + c(x0 + 1, y0 + 1) * tx) * ty
      );
    };
  };
  const low = lattice(9);
  const worn = lattice(6);
  const tracks = [-2.9, -1.1, 1.1, 2.9];
  const rough = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      const across = (u - 0.5) * KERB * 2;
      // Tyres wear four shallow tracks that stay wet in long, broken streaks…
      let rut = 0;
      tracks.forEach((track, k) => {
        const band = Math.exp(-(((across - track) / 0.44) ** 2));
        rut = Math.max(rut, band * (0.35 + 0.65 * worn(0.11 + k * 0.23, v)));
      });
      // …and standing water gathers along the kerbs and in a few low spots.
      const gutter = step(4.4, 6.6, Math.abs(across));
      const pool = step(0.76 - gutter * 0.26, 0.92 - gutter * 0.26, low(u, v));
      const wet = Math.max(rut * 0.55, pool);
      const value =
        (0.52 - 0.4 * wet + (grain[y * size + x] - 0.5) * 0.07) * 255;
      const i = (y * size + x) * 4;
      rough[i] = rough[i + 1] = rough[i + 2] = value;
      rough[i + 3] = 255;
    }
  const texture = (data: Uint8Array, rx: number, ry: number) => {
    const map = new DataTexture(data, size, size, RGBAFormat);
    map.wrapS = map.wrapT = RepeatWrapping;
    map.repeat.set(rx, ry);
    map.generateMipmaps = true;
    map.minFilter = LinearMipmapLinearFilter;
    map.magFilter = LinearFilter;
    map.anisotropy = 4;
    map.needsUpdate = true;
    return map;
  };
  return {
    normalMap: texture(normal, 14, 260),
    roughnessMap: texture(rough, 1, 9),
  };
}

const buildingVertex = /* glsl */ `
  attribute vec3 aSize;
  attribute float aSeed;
  varying vec3 vLocal;
  varying vec3 vFace;
  varying vec3 vSize;
  varying float vSeed;
  #include <fog_pars_vertex>
  void main() {
    vLocal = position;
    vFace = normal;
    vSize = aSize;
    vSeed = aSeed;
    vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }
`;
const buildingFragment = /* glsl */ `
  uniform float uTime;
  varying vec3 vLocal;
  varying vec3 vFace;
  varying vec3 vSize;
  varying float vSeed;
  #include <fog_pars_fragment>
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  void main() {
    vec3 n = abs(vFace);
    vec3 col = vec3(0.01, 0.013, 0.022);
    if (n.y < 0.5) {
      float face = n.x > 0.5 ? 1.0 : 2.0;
      float width = n.x > 0.5 ? vSize.z : vSize.x;
      float u = (n.x > 0.5 ? vLocal.z : vLocal.x) + 0.5;
      float v = vLocal.y + 0.5;
      float metres = v * vSize.y;
      // Storeys are 3.2 m; the ground floor is taller and holds the shop fronts.
      float ground = 4.2;
      float storey = floor(max(0.0, metres - ground) / 3.2);
      float fy = fract(max(0.0, metres - ground) / 3.2);
      float bay = 1.55 + hash(vec2(vSeed, face)) * 0.9;
      float cols = max(2.0, floor(width / bay));
      float fx = fract(u * cols);
      float column = floor(u * cols);
      vec2 key = vec2(column, storey) + vSeed * 57.0 + face * 13.0;
      // Wall, with a paler band at each floor.
      col += vec3(0.012, 0.016, 0.028) * smoothstep(0.1, 0.0, fy);
      if (metres > ground) {
        float pane = smoothstep(0.1, 0.17, fx) * smoothstep(0.9, 0.83, fx)
                   * smoothstep(0.16, 0.22, fy) * smoothstep(0.84, 0.78, fy);
        // Some floors are busy, most are nearly dark.
        float busy = hash(vec2(storey, vSeed * 31.0 + face));
        float chance = mix(0.86, 0.38, smoothstep(0.55, 1.0, busy));
        float lit = step(chance, hash(key));
        float tv = step(0.97, hash(key + 4.2));
        float flicker = mix(1.0, 0.6 + 0.4 * sin(uTime * (5.0 + hash(key) * 9.0) + hash(key) * 50.0), tv);
        vec3 warm = vec3(1.0, 0.63, 0.32);
        vec3 cool = vec3(0.56, 0.78, 1.0);
        vec3 tint = mix(warm, cool, step(0.74, hash(key + 9.1)));
        tint = mix(tint, vec3(0.45, 0.9, 1.0), tv);
        float power = mix(0.1, 1.7, pow(hash(key + 2.3), 3.0));
        // A blind drawn part of the way down.
        float blind = smoothstep(0.0, 0.04, fy - 0.2 - 0.5 * step(0.6, hash(key + 5.5)) * hash(key + 8.8));
        col += vec3(0.02, 0.03, 0.055) * pane * (1.0 - lit);
        col += tint * pane * lit * power * flicker * mix(0.35, 1.0, blind);
      } else {
        // Shop fronts: wide glass, coloured light, a dark sill.
        float shops = max(1.0, floor(width / 5.5));
        float sx = fract(u * shops);
        float id = floor(u * shops) + vSeed * 19.0 + face;
        float glass = smoothstep(0.05, 0.08, sx) * smoothstep(0.95, 0.92, sx)
                    * smoothstep(0.5, 0.75, metres) * smoothstep(3.5, 3.25, metres);
        float open = step(0.42, hash(vec2(id, 1.7)));
        vec3 tint = mix(vec3(1.0, 0.52, 0.22), vec3(0.25, 0.82, 1.0), step(0.55, hash(vec2(id, 6.6))));
        tint = mix(tint, vec3(1.0, 0.32, 0.55), step(0.86, hash(vec2(id, 3.3))));
        col += tint * glass * open * (0.7 + 1.1 * hash(vec2(id, 2.2)));
        col += vec3(0.02, 0.03, 0.05) * glass * (1.0 - open);
        // The sign above the window.
        float sign = smoothstep(0.12, 0.16, sx) * smoothstep(0.88, 0.84, sx)
                   * smoothstep(3.62, 3.68, metres) * smoothstep(3.98, 3.92, metres);
        col += tint * sign * open * 2.4;
      }
      // Street light spilling up the wall.
      col += vec3(0.045, 0.028, 0.012) * exp(-metres / 6.0);
    }
    gl_FragColor = vec4(col, 1.0);
    #include <fog_fragment>
  }
`;

/**
 * The street the car drives down: road, pavements, lamps and two rows of buildings.
 * Nothing here moves through the world; each piece is redrawn where the distance
 * driven says it should be, so the street never ends.
 */
export function Street({ light }: { light: () => number }) {
  const lamps = useRef<InstancedMesh>(null);
  const heads = useRef<InstancedMesh>(null);
  const cones = useRef<InstancedMesh>(null);
  const pools = useRef<InstancedMesh>(null);
  const dashes = useRef<InstancedMesh>(null);
  const stripes = useRef<InstancedMesh>(null);
  const blocks = useRef<InstancedMesh>(null);

  const road = useMemo(asphalt, []);

  const buildings = useMemo(() => {
    const random = mulberry(11);
    const homes: {
      x: number;
      z: number;
      w: number;
      h: number;
      d: number;
      seed: number;
    }[] = [];
    for (const sign of [-1, 1]) {
      // Front row: shoulder to shoulder along the pavement.
      let z = AHEAD;
      while (z < AHEAD + PERIOD - 6) {
        const w = Math.min(AHEAD + PERIOD - z, 9 + random() * 9);
        const d = 12 + random() * 8;
        homes.push({
          x: sign * (KERB + 4 + d / 2),
          z: z + w / 2,
          w: w - 0.8,
          h: 9 + Math.pow(random(), 1.6) * 30,
          d,
          seed: random(),
        });
        z += w;
      }
      // Behind them, taller and further apart: the skyline.
      for (let i = 0; i < 9; i++)
        homes.push({
          x: sign * (40 + random() * 55),
          z: AHEAD + (i + random() * 0.8) * (PERIOD / 9),
          w: 14 + random() * 12,
          h: 38 + random() * 70,
          d: 14 + random() * 12,
          seed: random(),
        });
    }
    const geometry = new BoxGeometry(1, 1, 1);
    const sizes = new Float32Array(homes.length * 3);
    const seeds = new Float32Array(homes.length);
    homes.forEach((b, i) => {
      sizes.set([b.w, b.h, b.d], i * 3);
      seeds[i] = b.seed;
    });
    geometry.setAttribute("aSize", new InstancedBufferAttribute(sizes, 3));
    geometry.setAttribute("aSeed", new InstancedBufferAttribute(seeds, 1));
    const material = new ShaderMaterial({
      vertexShader: buildingVertex,
      fragmentShader: buildingFragment,
      uniforms: UniformsUtils.merge([UniformsLib.fog, { uTime: { value: 0 } }]),
      fog: true,
    });
    return { homes, geometry, material };
  }, []);

  const parts = useMemo(() => {
    const pole = new BoxGeometry(1, 1, 1);
    const head = new BoxGeometry(1.1, 0.09, 0.34);
    // A cone with its tip at the lamp, opening downward; uv.y runs 0 at the rim to 1 at the tip.
    const cone = new ConeGeometry(4.4, LAMP_HEIGHT, 28, 1, true);
    cone.translate(0, -LAMP_HEIGHT / 2, 0);
    const pool = new CircleGeometry(1, 40);
    pool.rotateX(-Math.PI / 2);
    return {
      pole,
      head,
      cone,
      pool,
      metal: new MeshStandardMaterial({
        color: "#161a22",
        roughness: 0.5,
        metalness: 0.6,
      }),
      glow: new MeshBasicMaterial({
        color: new Color(AMBER).multiplyScalar(5.5),
        toneMapped: false,
      }),
      beam: beamMaterial(AMBER, 0.16),
      puddle: new ShaderMaterial({
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          uniform vec3 uColor;
          varying vec2 vUv;
          void main() {
            float r = length(vUv - 0.5) * 2.0;
            gl_FragColor = vec4(uColor, pow(1.0 - min(r, 1.0), 2.2) * 0.2);
          }
        `,
        uniforms: { uColor: { value: new Color(AMBER) } },
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
        fog: false,
      }),
      paint: new MeshStandardMaterial({
        color: "#6f7786",
        roughness: 0.7,
        emissive: "#2a3140",
        emissiveIntensity: 0.1,
      }),
      pavement: new MeshStandardMaterial({
        color: "#12151c",
        roughness: 0.78,
        envMapIntensity: 0.25,
      }),
      kerb: new MeshStandardMaterial({ color: "#1c212b", roughness: 0.7 }),
      dash: new BoxGeometry(0.16, 0.012, 3),
      stripe: new BoxGeometry(0.62, 0.012, 3.4),
    };
  }, []);

  useFrame(() => {
    const a = light();
    buildings.material.uniforms.uTime.value = frame.time;

    // Lamps, their light cones and the pools they throw on the road.
    const l = lamps.current;
    const h = heads.current;
    const c = cones.current;
    const p = pools.current;
    if (l && h && c && p) {
      for (let i = 0; i < LAMPS; i++) {
        const sign = i % 2 === 0 ? -1 : 1;
        const z = along(AHEAD + 12 + i * LAMP_GAP);
        // Pole.
        dummy.rotation.set(0, 0, 0);
        dummy.position.set(sign * (KERB + 0.9), LAMP_HEIGHT / 2, z);
        dummy.scale.set(0.15, LAMP_HEIGHT, 0.15);
        dummy.updateMatrix();
        l.setMatrixAt(i * 2, dummy.matrix);
        // Arm reaching over the road.
        dummy.position.set(
          sign * (KERB + 0.9 - (KERB + 0.9 - LAMP_REACH) / 2),
          LAMP_HEIGHT,
          z,
        );
        dummy.scale.set(KERB + 0.9 - LAMP_REACH + 0.5, 0.1, 0.12);
        dummy.updateMatrix();
        l.setMatrixAt(i * 2 + 1, dummy.matrix);
        dummy.scale.set(1, 1, 1);
        dummy.position.set(sign * LAMP_REACH, LAMP_HEIGHT - 0.1, z);
        dummy.updateMatrix();
        h.setMatrixAt(i, dummy.matrix);
        dummy.position.set(sign * LAMP_REACH, LAMP_HEIGHT - 0.12, z);
        dummy.updateMatrix();
        c.setMatrixAt(i, dummy.matrix);
        dummy.position.set(sign * LAMP_REACH * 0.92, 0.02, z);
        dummy.scale.set(7.2, 1, 7.2);
        dummy.updateMatrix();
        p.setMatrixAt(i, dummy.matrix);
      }
      l.instanceMatrix.needsUpdate = true;
      h.instanceMatrix.needsUpdate = true;
      c.instanceMatrix.needsUpdate = true;
      p.instanceMatrix.needsUpdate = true;
    }

    // Real light from the lamps nearest the action: this is what slides over the car.
    // A lamp's light is at zero by the time it leaves the nearest six, so nothing pops.
    if (owner() <= 1) {
      const chase = smooth((frame.t - 0.35) / 0.6);
      const centre = 8 - 28 * chase;
      for (let i = 0; i < LAMPS; i++) {
        lampZ[i] = along(AHEAD + 12 + i * LAMP_GAP);
        lampOrder[i] = i;
      }
      lampOrder.sort(
        (x, y) => Math.abs(lampZ[x] - centre) - Math.abs(lampZ[y] - centre),
      );
      for (let k = 0; k < rig.points.length; k++) {
        const light = rig.points[k];
        const lamp = lampOrder[k];
        const sign = lamp % 2 === 0 ? -1 : 1;
        light.position.set(sign * LAMP_REACH, LAMP_HEIGHT - 0.4, lampZ[lamp]);
        light.color.set(AMBER);
        light.distance = 38;
        light.decay = 1.7;
        light.intensity =
          120 * a * smooth((74 - Math.abs(lampZ[lamp] - centre)) / 26);
      }
    }

    const d = dashes.current;
    if (d) {
      for (let i = 0; i < DASHES; i++) {
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.position.set(0, 0.012, along(AHEAD + i * DASH_GAP));
        dummy.updateMatrix();
        d.setMatrixAt(i, dummy.matrix);
      }
      d.instanceMatrix.needsUpdate = true;
    }
    const s = stripes.current;
    if (s) {
      CROSSINGS.forEach((home, c0) => {
        const z = along(home);
        for (let i = 0; i < STRIPES; i++) {
          dummy.position.set(
            -KERB + 1.0 + i * ((KERB * 2 - 2) / (STRIPES - 1)),
            0.012,
            z,
          );
          dummy.updateMatrix();
          s.setMatrixAt(c0 * STRIPES + i, dummy.matrix);
        }
      });
      s.instanceMatrix.needsUpdate = true;
    }
    const b = blocks.current;
    if (b) {
      buildings.homes.forEach((home, i) => {
        const z = along(home.z);
        // Hide a block for the instant it jumps from behind to the far end.
        if (z - home.w / 2 < AHEAD - 2 || z + home.w / 2 > AHEAD + PERIOD + 2) {
          b.setMatrixAt(i, hidden);
          return;
        }
        dummy.position.set(home.x, home.h / 2, z);
        dummy.scale.set(home.w, home.h, home.d);
        dummy.updateMatrix();
        b.setMatrixAt(i, dummy.matrix);
      });
      b.instanceMatrix.needsUpdate = true;
    }
  });

  const mid = AHEAD + PERIOD / 2;
  return (
    <group>
      <Floor
        width={KERB * 2}
        depth={PERIOD + 60}
        position={[0, 0, mid]}
        when={() => frame.t < 2.08}
        look={{
          color: "#0a0d14",
          roughnessMap: road.roughnessMap,
          normalMap: road.normalMap,
          normalScale: 0.22,
          strength: 0.8,
          base: 0.1,
          blur: 1.3,
          dry: 0.6,
          ripple: 0.006,
        }}
      />
      {[-1, 1].map((sign) => (
        <group key={sign}>
          <mesh
            material={parts.pavement}
            position={[sign * (KERB + 2.2), 0.08, mid]}
          >
            <boxGeometry args={[4.4, 0.16, PERIOD + 60]} />
          </mesh>
          <mesh
            material={parts.kerb}
            position={[sign * (KERB + 0.06), 0.09, mid]}
          >
            <boxGeometry args={[0.16, 0.18, PERIOD + 60]} />
          </mesh>
          <mesh
            material={parts.paint}
            position={[sign * (KERB - 0.55), 0.012, mid]}
          >
            <boxGeometry args={[0.13, 0.012, PERIOD + 60]} />
          </mesh>
        </group>
      ))}
      {/* Past the last buildings the road gives way to the open ground and the drawn road beyond. */}
      <RoadEnd from={AHEAD + 4} to={AHEAD - 31} width={KERB * 2 + 9.6} />
      <instancedMesh
        ref={dashes}
        args={[parts.dash, parts.paint, DASHES]}
        frustumCulled={false}
      />
      <instancedMesh
        ref={stripes}
        args={[parts.stripe, parts.paint, CROSSINGS.length * STRIPES]}
        frustumCulled={false}
      />
      <instancedMesh
        ref={lamps}
        args={[parts.pole, parts.metal, LAMPS * 2]}
        frustumCulled={false}
      />
      <instancedMesh
        ref={heads}
        args={[parts.head, parts.glow, LAMPS]}
        frustumCulled={false}
      />
      <instancedMesh
        ref={cones}
        args={[parts.cone, parts.beam, LAMPS]}
        frustumCulled={false}
        renderOrder={3}
        layers={UNREFLECTED}
      />
      <instancedMesh
        ref={pools}
        args={[parts.pool, parts.puddle, LAMPS]}
        frustumCulled={false}
        renderOrder={2}
        layers={UNREFLECTED}
      />
      <instancedMesh
        ref={blocks}
        args={[buildings.geometry, buildings.material, buildings.homes.length]}
        frustumCulled={false}
      />
    </group>
  );
}
