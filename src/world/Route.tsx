import { useFrame } from "@react-three/fiber";
import { useMemo } from "react";
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  ShaderMaterial,
  UniformsLib,
  UniformsUtils,
} from "three";
import { air } from "./Atmosphere";
import { UNREFLECTED } from "./Mirror";
import { ICE } from "./palette";
import { frame } from "./quality";

type P = [x: number, z: number];
type Leg = {
  /** A cubic Bézier on the ground: start, two handles, end. */
  curve: [P, P, P, P];
  /** Half the road's width at the start and at the end, in metres. */
  half: [number, number];
  /** Metres over which the road appears at its start and dissolves at its end. */
  fade: [number, number];
};

/** Half the width of the drawn road: the same as the market's street, which it runs into. */
const HALF = 3.1;

/**
 * The road between the stations, drawn in light: two kerb lines and a broken centre line.
 * It leaves the end of the street, calls at each station and runs on towards first light,
 * so the flights between stations always have something to follow.
 */
const LEGS: Leg[] = [
  // Off the end of the street, narrowing from its kerb lines, to the gateway's platform.
  {
    curve: [
      [0, -128],
      [0, -150],
      [1.5, -158],
      [1.5, -179.4],
    ],
    half: [6.85, HALF],
    fade: [26, 5],
  },
  // Gateway to the server hall.
  {
    curve: [
      [1.5, -212.6],
      [1.5, -250],
      [-20, -262],
      [-20, -302.4],
    ],
    half: [HALF, HALF],
    fade: [5, 5],
  },
  // Server hall to the head of the market's street.
  {
    curve: [
      [-20, -337.6],
      [-20, -384],
      [0, -398],
      [0, -447.5],
    ],
    half: [HALF, HALF],
    fade: [5, 4],
  },
  // Out of the market and on to the horizon.
  {
    curve: [
      [0, -546.5],
      [0, -760],
      [0, -980],
      [0, -1200],
    ],
    half: [HALF, HALF],
    fade: [4, 1],
  },
];

const bezier = (a: number, b: number, c: number, d: number, u: number) => {
  const k = 1 - u;
  return k * k * k * a + 3 * k * k * u * b + 3 * k * u * u * c + u * u * u * d;
};

function build() {
  const position: number[] = [];
  const uv: number[] = [];
  const fade: number[] = [];
  const half: number[] = [];
  const index: number[] = [];
  let travelled = 0;
  for (const leg of LEGS) {
    const [a, b, c, d] = leg.curve;
    // Sample finely first to measure the leg, then lay a rung about every two metres.
    const fine = 400;
    const points: P[] = [];
    const lengths = [0];
    for (let i = 0; i <= fine; i++) {
      const u = i / fine;
      points.push([
        bezier(a[0], b[0], c[0], d[0], u),
        bezier(a[1], b[1], c[1], d[1], u),
      ]);
      if (i)
        lengths.push(
          lengths[i - 1] +
            Math.hypot(
              points[i][0] - points[i - 1][0],
              points[i][1] - points[i - 1][1],
            ),
        );
    }
    const total = lengths[fine];
    const rungs = Math.max(2, Math.ceil(total / 2));
    const first = position.length / 3;
    let at = 0;
    for (let r = 0; r <= rungs; r++) {
      const along = (r / rungs) * total;
      while (at < fine - 1 && lengths[at + 1] < along) at++;
      const span = lengths[at + 1] - lengths[at] || 1;
      const u = (along - lengths[at]) / span;
      const x = points[at][0] + (points[at + 1][0] - points[at][0]) * u;
      const z = points[at][1] + (points[at + 1][1] - points[at][1]) * u;
      const dx = (points[at + 1][0] - points[at][0]) / span;
      const dz = (points[at + 1][1] - points[at][1]) / span;
      const width =
        leg.half[0] +
        (leg.half[1] - leg.half[0]) * Math.min(1, along / Math.min(total, 44));
      const shown = Math.min(
        1,
        along / leg.fade[0],
        (total - along) / leg.fade[1],
      );
      // Left and right of the direction of travel.
      for (const side of [-1, 1]) {
        position.push(x + side * -dz * width, 0.03, z + side * dx * width);
        // Metres from the centre line and metres travelled: both stay true where the road narrows.
        uv.push(side * width, travelled + along);
        fade.push(Math.max(0, shown));
        half.push(width);
      }
      if (r) {
        const i = first + r * 2;
        index.push(i - 2, i - 1, i, i, i - 1, i + 1);
      }
    }
    travelled += total;
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute(
    "position",
    new BufferAttribute(new Float32Array(position), 3),
  );
  geometry.setAttribute("uv", new BufferAttribute(new Float32Array(uv), 2));
  geometry.setAttribute(
    "aFade",
    new BufferAttribute(new Float32Array(fade), 1),
  );
  geometry.setAttribute(
    "aHalf",
    new BufferAttribute(new Float32Array(half), 1),
  );
  geometry.setIndex(index);
  return geometry;
}

const vertex = /* glsl */ `
  attribute float aFade;
  attribute float aHalf;
  varying vec2 vUv;
  varying float vFade;
  varying float vHalf;
  varying vec3 vWorld;
  #include <fog_pars_vertex>
  void main() {
    vUv = uv;
    vFade = aFade;
    vHalf = aHalf;
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorld = world.xyz;
    vec4 mvPosition = viewMatrix * world;
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }
`;
const fragment = /* glsl */ `
  uniform vec3 uColor;
  uniform float uTime;
  varying vec2 vUv;
  varying float vFade;
  varying float vHalf;
  varying vec3 vWorld;
  #include <fog_pars_fragment>
  void main() {
    // Metres from the centre line (carried by the mesh), and how many of them one pixel covers.
    float across = vUv.x;
    float px = fwidth(across) + 0.0001;
    float kerb = 1.0 - smoothstep(0.06, 0.06 + px, abs(abs(across) - (vHalf - 0.1)));
    float along = fwidth(vUv.y) + 0.0001;
    float cell = fract(vUv.y / 9.0) * 9.0;
    float dash = smoothstep(0.0, along, cell) * (1.0 - smoothstep(3.4, 3.4 + along, cell));
    float centre = (1.0 - smoothstep(0.07, 0.07 + px, abs(across))) * dash;
    // Thin lines seen from far away would shimmer: let them thin out instead.
    float fine = clamp(0.16 / px, 0.0, 1.0);
    // A pulse of light runs down the road towards the next station.
    float wave = fract(vUv.y / 240.0 - uTime * 0.1);
    float pulse = smoothstep(0.0, 0.015, wave) * (1.0 - smoothstep(0.015, 0.12, wave));
    float glow = (kerb * 0.5 + centre * 0.85) * fine * (0.55 + 1.5 * pulse) + 0.02 + 0.05 * pulse;
    // Nothing right under the camera, and nothing the fog has taken.
    float near = smoothstep(5.0, 28.0, distance(vWorld, cameraPosition));
    float fogged = exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
    gl_FragColor = vec4(uColor * glow * vFade * near * fogged, 1.0);
  }
`;

const tone = new Color();
const ice = new Color(ICE);

export function Route() {
  const geometry = useMemo(build, []);
  const material = useMemo(
    () =>
      new ShaderMaterial({
        vertexShader: vertex,
        fragmentShader: fragment,
        uniforms: UniformsUtils.merge([
          UniformsLib.fog,
          { uColor: { value: new Color(ICE) }, uTime: { value: 0 } },
        ]),
        fog: true,
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
        side: DoubleSide,
      }),
    [],
  );
  useFrame(() => {
    material.uniforms.uTime.value = frame.time;
    // The road takes a little of the sky's colour, so at first light it runs warm.
    (material.uniforms.uColor.value as Color)
      .copy(tone.copy(ice).lerp(air.horizon, 0.3))
      .multiplyScalar(0.62);
  });
  return (
    <mesh
      geometry={geometry}
      material={material}
      frustumCulled={false}
      layers={UNREFLECTED}
      renderOrder={1}
      raycast={() => {}}
    />
  );
}

const veilVertex = /* glsl */ `
  varying float vAlong;
  #include <fog_pars_vertex>
  void main() {
    vAlong = uv.y;
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }
`;
const veilFragment = /* glsl */ `
  uniform vec3 uBase;
  varying float vAlong;
  #include <fog_pars_fragment>
  void main() {
    gl_FragColor = vec4(uBase, smoothstep(0.0, 0.72, vAlong));
    #include <fog_fragment>
  }
`;

/**
 * Where a built road stops, it dissolves into the open ground rather than ending in a kerb.
 * Laid over the last metres of the road, running from `from` (clear) to `to` (ground).
 */
export function RoadEnd({
  from,
  to,
  width,
}: {
  from: number;
  to: number;
  width: number;
}) {
  const material = useMemo(
    () =>
      new ShaderMaterial({
        vertexShader: veilVertex,
        fragmentShader: veilFragment,
        uniforms: UniformsUtils.merge([
          UniformsLib.fog,
          { uBase: { value: new Color("#05070c") } },
        ]),
        fog: true,
        transparent: true,
        depthWrite: false,
      }),
    [],
  );
  const length = Math.abs(to - from);
  // The plane's own "up" (uv.y from 0 to 1) is turned to run from `from` to `to`.
  return (
    <mesh
      material={material}
      position={[0, 0.2, (from + to) / 2]}
      rotation={[-Math.PI / 2, 0, to < from ? 0 : Math.PI]}
      layers={UNREFLECTED}
      renderOrder={0}
      raycast={() => {}}
    >
      <planeGeometry args={[width, length]} />
    </mesh>
  );
}
