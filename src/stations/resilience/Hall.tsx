import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import {
  AdditiveBlending,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  Color,
  CylinderGeometry,
  DoubleSide,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  LineBasicMaterial,
  Mesh,
  MeshBasicMaterial,
  Object3D,
  PlaneGeometry,
  ShaderMaterial,
  SphereGeometry,
  UniformsLib,
  UniformsUtils,
} from "three";
import { LabelPool } from "../../world/labels";
import { owner, rig } from "../../world/lights";
import { Floor, UNREFLECTED } from "../../world/Mirror";
import { AMBER, CORAL, ICE, MINT } from "../../world/palette";
import { frame, world } from "../../world/quality";
import { clamp01, smooth } from "../../world/scroll";
import { beamMaterial } from "../perception/Car";
import {
  COLS,
  COUNT,
  switchOff,
  HALL,
  hall,
  HUB,
  PULSES,
  pulses,
  resilience,
  ROWS,
  serverX,
  serverZ,
  settleHall,
  stepHall,
  sweepX,
} from "./state";

const rackVertex = /* glsl */ `
  attribute vec4 aState;
  attribute float aLoad;
  attribute float aSeed;
  varying vec2 vUv;
  varying vec3 vFace;
  varying vec3 vLocal;
  varying vec4 vState;
  varying float vLoad;
  varying float vSeed;
  #include <fog_pars_vertex>
  void main() {
    vUv = uv;
    vFace = normal;
    vLocal = position;
    vState = aState;
    vLoad = aLoad;
    vSeed = aSeed;
    vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }
`;

const tones = /* glsl */ `
  const vec3 CORAL = vec3(1.0, 0.31, 0.39);
  const vec3 MINT = vec3(0.27, 0.96, 0.75);
  const vec3 AMBER = vec3(1.0, 0.7, 0.35);
`;

const rackFragment = /* glsl */ `
  uniform float uTime;
  varying vec2 vUv;
  varying vec3 vFace;
  varying vec3 vLocal;
  varying vec4 vState;
  varying float vLoad;
  varying float vSeed;
  #include <fog_pars_fragment>
  ${tones}
  float hash(float n) { return fract(sin(n) * 43758.5453); }
  void main() {
    float on = 1.0 - vState.z;
    vec3 tone = mix(mix(CORAL, MINT, vState.x), AMBER, vState.y);
    vec3 col = vec3(0.011, 0.013, 0.02);
    float front = smoothstep(${(HALL.depth / 2 - 0.2).toFixed(3)}, ${(HALL.depth / 2 - 0.05).toFixed(3)}, vLocal.z);
    if (vFace.z > 0.5) {
      // The front: a state strip on top, then seven units that light from the bottom up
      // as the server takes on more work.
      float units = 8.0;
      float unit = floor(vUv.y * units);
      float fy = fract(vUv.y * units);
      float top = step(units - 1.5, unit);
      float inside = smoothstep(0.08, 0.11, vUv.x) * smoothstep(0.92, 0.89, vUv.x);
      float slot = inside * smoothstep(0.14, 0.2, fy) * smoothstep(0.86, 0.8, fy);
      col += vec3(0.014, 0.018, 0.028) * slot;
      float level = clamp(vLoad * 0.5, 0.0, 1.0) * (units - 1.0);
      float filled = smoothstep(unit - 0.15, unit + 0.85, level) * (1.0 - top);
      float busy = 0.72 + 0.28 * sin(uTime * (5.0 + hash(unit + vSeed * 31.0) * 10.0) + unit * 2.1 + vSeed * 40.0);
      float bar = inside * smoothstep(0.26, 0.29, vUv.x) * smoothstep(0.34, 0.42, fy) * smoothstep(0.66, 0.58, fy);
      col += tone * bar * (0.07 + filled * busy * 1.25) * on;
      float led = smoothstep(0.035, 0.014, abs(vUv.x - 0.17)) * smoothstep(0.34, 0.42, fy) * smoothstep(0.66, 0.58, fy) * (1.0 - top);
      col += tone * led * 2.4 * on;
      float head = inside * top * smoothstep(0.22, 0.32, fy) * smoothstep(0.78, 0.68, fy);
      col += tone * head * 1.9 * on;
      // Switched off: one slow red blink where the state strip was.
      col += CORAL * head * 2.4 * (1.0 - on) * step(0.0, sin(uTime * 4.0 + vSeed * 20.0));
      col += vec3(1.0) * vState.w * (0.5 + slot);
    } else {
      // Top and sides: a line of light along the front edge, so the state reads from above.
      float edge = front * (vFace.y > 0.5 ? 1.0 : smoothstep(0.0, 0.4, vUv.y));
      col += tone * edge * 1.5 * on + vec3(1.0) * vState.w * (0.2 + edge);
    }
    gl_FragColor = vec4(col, 1.0);
    #include <fog_fragment>
  }
`;

const poolFragment = /* glsl */ `
  varying vec2 vUv;
  varying vec4 vState;
  varying float vLoad;
  ${tones}
  void main() {
    float on = 1.0 - vState.z;
    vec3 tone = mix(mix(CORAL, MINT, vState.x), AMBER, vState.y);
    float across = pow(max(0.0, 1.0 - abs(vUv.x - 0.5) * 2.0), 1.6);
    float away = pow(clamp(vUv.y, 0.0, 1.0), 2.4);
    float a = across * away * (0.2 + 0.1 * min(vLoad, 2.0)) * on + across * away * vState.w * 0.5;
    gl_FragColor = vec4(mix(tone, vec3(1.0), vState.w * 0.6), a);
  }
`;

const dummy = new Object3D();
const coral = new Color(CORAL);
const mint = new Color(MINT);
const amber = new Color(AMBER);
const ice = new Color(ICE);
const tone = new Color();
const zone = new Color();

/** The colour a server shows: red while exposed, green once fixed, amber if it has drifted. */
function toneOf(index: number, out: Color) {
  return out
    .copy(coral)
    .lerp(mint, hall.secured[index])
    .lerp(amber, hall.drifted[index]);
}

/** The borrowed lights fade in as the camera arrives and out before the next station takes them. */
const light = () =>
  clamp01((frame.t - 2.96) / 0.12) * clamp01((3.94 - frame.t) / 0.1);
const playable = () => frame.t > 3.04 && frame.t < 3.9 && !frame.overUi;
const inView = () => frame.t > 2.2 && frame.t < 4.2;

/** Station three: a hall of servers, the balancer that feeds them, and a fix that sweeps across. */
export function ResilienceScene() {
  const group = useRef<Group>(null);
  const flights = useRef<InstancedMesh>(null);
  const sweep = useRef<Group>(null);
  const ring = useRef<Group>(null);

  const racks = useMemo(() => {
    const state = new InstancedBufferAttribute(new Float32Array(COUNT * 4), 4);
    const load = new InstancedBufferAttribute(
      new Float32Array(COUNT).fill(1),
      1,
    );
    const seeds = new Float32Array(COUNT);
    for (let i = 0; i < COUNT; i++)
      seeds[i] = (Math.sin(i * 12.9898) * 43758.5453) % 1;
    const seed = new InstancedBufferAttribute(seeds, 1);

    const box = new BoxGeometry(HALL.width, HALL.height, HALL.depth).translate(
      0,
      HALL.height / 2,
      0,
    );
    const pool = new PlaneGeometry(3.3, 4.4).rotateX(-Math.PI / 2);
    for (const geometry of [box, pool]) {
      geometry.setAttribute("aState", state);
      geometry.setAttribute("aLoad", load);
      geometry.setAttribute("aSeed", seed);
    }
    const material = new ShaderMaterial({
      vertexShader: rackVertex,
      fragmentShader: rackFragment,
      uniforms: UniformsUtils.merge([UniformsLib.fog, { uTime: { value: 0 } }]),
      fog: true,
    });
    const glow = new ShaderMaterial({
      vertexShader: rackVertex
        .replace("#include <fog_pars_vertex>", "")
        .replace("#include <fog_vertex>", ""),
      fragmentShader: poolFragment,
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
    });

    const bodies = new InstancedMesh(box, material, COUNT);
    const pools = new InstancedMesh(pool, glow, COUNT);
    for (let i = 0; i < COUNT; i++) {
      dummy.position.set(serverX(i), 0, serverZ(i));
      dummy.updateMatrix();
      bodies.setMatrixAt(i, dummy.matrix);
      dummy.position.set(serverX(i), 0.014, serverZ(i) + HALL.depth / 2 + 2.2);
      dummy.updateMatrix();
      pools.setMatrixAt(i, dummy.matrix);
    }
    bodies.instanceMatrix.needsUpdate = true;
    pools.instanceMatrix.needsUpdate = true;
    bodies.computeBoundingSphere();
    bodies.computeBoundingBox();
    pools.frustumCulled = false;
    pools.renderOrder = 2;
    pools.layers.set(UNREFLECTED);
    pools.raycast = () => {};
    return { state, load, bodies, pools, material };
  }, []);

  const strands = useMemo(() => {
    const position = new Float32Array(COUNT * 6);
    for (let i = 0; i < COUNT; i++)
      position.set(
        [HUB.x, HUB.y, HUB.z, serverX(i), HALL.height, serverZ(i)],
        i * 6,
      );
    const color = new BufferAttribute(new Float32Array(COUNT * 6), 3);
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new BufferAttribute(position, 3));
    geometry.setAttribute("color", color);
    const material = new LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.55,
      blending: AdditiveBlending,
      depthWrite: false,
    });
    return { geometry, material, color };
  }, []);

  const parts = useMemo(
    () => ({
      pulse: new SphereGeometry(0.085, 8, 6),
      pulseMaterial: new MeshBasicMaterial({
        color: new Color(ICE).multiplyScalar(3.2),
      }),
      ringMaterial: new MeshBasicMaterial({
        color: new Color(ICE).multiplyScalar(2.4),
      }),
      core: new MeshBasicMaterial({ color: new Color(ICE).multiplyScalar(5) }),
      beam: beamMaterial(ICE, 0.22),
      shaft: new CylinderGeometry(0.35, 3.4, 70, 24, 1, true),
      edge: new MeshBasicMaterial({ color: new Color(CORAL) }),
      curtain: new ShaderMaterial({
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          uniform float uTime;
          varying vec2 vUv;
          void main() {
            float up = clamp(1.0 - vUv.y, 0.0, 1.0);
            float rise = up * up * 0.5 + smoothstep(0.035, 0.0, vUv.y) * 0.9;
            float ends = smoothstep(0.0, 0.05, vUv.x) * smoothstep(1.0, 0.95, vUv.x);
            float lines = 0.75 + 0.25 * sin(vUv.y * 220.0 - uTime * 14.0);
            gl_FragColor = vec4(vec3(0.27, 0.96, 0.75) * 2.2, rise * ends * lines);
          }
        `,
        uniforms: { uTime: { value: 0 } },
        transparent: true,
        depthWrite: false,
        side: DoubleSide,
        blending: AdditiveBlending,
        fog: false,
      }),
    }),
    [],
  );

  const labels = useMemo(() => new LabelPool("node", 6, true), []);
  useEffect(() => () => labels.dispose(), [labels]);

  useFrame(({ camera, size }, delta) => {
    const near = inView();
    if (group.current) group.current.visible = near || !world.get().ready;
    labels.begin();
    if (!near) {
      labels.end();
      return;
    }
    if (world.get().motion) stepHall(Math.min(delta, 0.05));
    else settleHall();

    const state = racks.state.array as Float32Array;
    const load = racks.load.array as Float32Array;
    const strand = strands.color.array as Float32Array;
    let fixed = 0;
    for (let i = 0; i < COUNT; i++) {
      state[i * 4] = hall.secured[i];
      state[i * 4 + 1] = hall.drifted[i];
      state[i * 4 + 2] = hall.dark[i];
      state[i * 4 + 3] = Math.max(
        hall.flash[i],
        hall.hover === i && hall.down[i] <= 0 ? 0.22 : 0,
      );
      load[i] = hall.load[i];
      fixed += hall.secured[i];
      // A strand is bright at the balancer and takes its server's colour on the way down.
      const lit = (1 - hall.dark[i]) * (0.1 + 0.06 * Math.min(2, hall.load[i]));
      toneOf(i, tone);
      strand.set(
        [
          ice.r * lit * 1.4,
          ice.g * lit * 1.4,
          ice.b * lit * 1.4,
          tone.r * lit,
          tone.g * lit,
          tone.b * lit,
        ],
        i * 6,
      );
    }
    racks.state.needsUpdate = true;
    racks.load.needsUpdate = true;
    strands.color.needsUpdate = true;
    racks.material.uniforms.uTime.value = frame.time;
    parts.curtain.uniforms.uTime.value = frame.time;
    parts.edge.color
      .copy(coral)
      .lerp(mint, fixed / COUNT)
      .multiplyScalar(1.6);

    // Requests in flight.
    const f = flights.current;
    if (f) {
      for (let k = 0; k < PULSES; k++) {
        const to = pulses.to[k];
        const from = pulses.from[k];
        let x = serverX(to);
        let z = serverZ(to);
        if (from >= 0 && pulses.swerve[k] < 1) {
          const s = smooth(pulses.swerve[k]);
          x = serverX(from) + (x - serverX(from)) * s;
          z = serverZ(from) + (z - serverZ(from)) * s;
        }
        const u = pulses.u[k];
        dummy.position.set(
          HUB.x + (x - HUB.x) * u,
          HUB.y + (HALL.height - HUB.y) * u,
          HUB.z + (z - HUB.z) * u,
        );
        dummy.lookAt(x, HALL.height, z);
        const fade = Math.min(1, u * 14, (1 - u) * 10);
        dummy.scale.set(fade * 0.85, fade * 0.85, 6.5 * fade);
        dummy.updateMatrix();
        f.setMatrixAt(k, dummy.matrix);
        // A request that was sent elsewhere shows amber until it lands.
        f.setColorAt(k, from >= 0 ? amber : ice);
      }
      f.instanceMatrix.needsUpdate = true;
      if (f.instanceColor) f.instanceColor.needsUpdate = true;
    }

    if (ring.current) ring.current.rotation.y = frame.time * 0.35;
    if (sweep.current) {
      sweep.current.visible = hall.sweep > -5;
      sweep.current.position.x = sweepX(hall.sweep);
    }

    // Light on the floor, coloured by the servers around it.
    if (owner() === 3) {
      const a = light();
      for (let k = 0; k < rig.points.length; k++) {
        const cx = k % 3;
        const cz = Math.floor(k / 3);
        zone.setRGB(0, 0, 0);
        let weight = 0;
        for (let i = 0; i < COUNT; i++) {
          const col = i % COLS;
          const row = Math.floor(i / COLS);
          if (
            Math.floor((col * 3) / COLS) !== cx ||
            Math.floor((row * 2) / ROWS) !== cz
          )
            continue;
          const on = 1 - hall.dark[i];
          toneOf(i, tone);
          zone.r += tone.r * on;
          zone.g += tone.g * on;
          zone.b += tone.b * on;
          weight++;
        }
        const point = rig.points[k];
        point.color.copy(zone).multiplyScalar(1 / Math.max(1, weight));
        point.position.set(
          HALL.x + (cx - 1) * HALL.colGap * (COLS / 3),
          3.4,
          HALL.z + (0.5 - cz) * HALL.rowGap * (ROWS / 2) + 2.4,
        );
        point.distance = 17;
        point.decay = 1.6;
        point.intensity = 30 * a;
      }
      // The fix carries its own light across the floor.
      const spot = rig.spots[0];
      spot.color.set(MINT);
      spot.position.set(sweepX(hall.sweep), 9, HALL.z + 2);
      spot.target.position.set(sweepX(hall.sweep), 0, HALL.z + 2);
      spot.angle = 0.9;
      spot.penumbra = 1;
      spot.distance = 26;
      spot.decay = 1.3;
      spot.intensity = hall.sweep > -5 ? 420 * a : 0;
    }

    // Labels: the balancer, whichever servers are off, and the one under the pointer.
    const { secured, down } = resilience.get();
    const show =
      smooth((frame.t - 3.02) / 0.1) * clamp01((3.9 - frame.t) / 0.08);
    labels.put(
      camera,
      size.width,
      size.height,
      HUB.x,
      HUB.y + 1.1,
      HUB.z,
      `<b>Balancer</b><i>${COUNT - down} of ${COUNT} serving · ${secured} secured</i>`,
      show,
    );
    let listed = 0;
    for (let i = 0; i < COUNT && listed < 4; i++) {
      if (hall.down[i] <= 0) continue;
      listed++;
      labels.put(
        camera,
        size.width,
        size.height,
        serverX(i),
        HALL.height + 0.5,
        serverZ(i),
        `<b>Server ${String(i + 1).padStart(2, "0")} off</b><i>back in ${Math.ceil(hall.down[i])} s · requests moved</i>`,
        show,
        "warn",
      );
    }
    const h = hall.hover;
    if (h >= 0 && hall.down[h] <= 0)
      labels.put(
        camera,
        size.width,
        size.height,
        serverX(h),
        HALL.height + 0.5,
        serverZ(h),
        `<b>Server ${String(h + 1).padStart(2, "0")}</b><i>${hall.state[h] === 1 ? "secured" : hall.state[h] === 2 ? "drifted" : "exposed"} · load ${hall.load[h].toFixed(1)}×</i>`,
        show,
      );
    labels.end();
  }, -5);

  const depth = ROWS * HALL.rowGap + 7;
  const width = COLS * HALL.colGap + 7;
  return (
    <group ref={group}>
      <Floor
        width={width}
        depth={depth}
        position={[HALL.x, 0, HALL.z + 2]}
        when={inView}
        look={{
          color: "#06080c",
          roughness: 0.5,
          metalness: 0.2,
          strength: 0.75,
          base: 0.14,
          blur: 0.75,
          dry: 0,
          envMapIntensity: 0,
        }}
      />
      {/* The edge of the floor, lit in the hall's overall colour. */}
      {[-1, 1].map((side) => (
        <mesh
          key={`x${side}`}
          material={parts.edge}
          position={[HALL.x + (side * width) / 2, 0.03, HALL.z + 2]}
        >
          <boxGeometry args={[0.06, 0.05, depth]} />
        </mesh>
      ))}
      {[-1, 1].map((side) => (
        <mesh
          key={`z${side}`}
          material={parts.edge}
          position={[HALL.x, 0.03, HALL.z + 2 + (side * depth) / 2]}
        >
          <boxGeometry args={[width, 0.05, 0.06]} />
        </mesh>
      ))}

      <primitive
        object={racks.bodies}
        onPointerMove={(event: {
          instanceId?: number;
          stopPropagation: () => void;
        }) => {
          if (!playable()) {
            hall.hover = -1;
            world.set({ hint: null });
            return;
          }
          event.stopPropagation();
          hall.hover = event.instanceId ?? -1;
          world.set({
            hint: !world.get().motion
              ? "Motion is paused"
              : hall.hover >= 0 && hall.down[hall.hover] > 0
                ? "Already off: it restarts by itself"
                : "Click to switch this server off",
          });
        }}
        onPointerOut={() => {
          hall.hover = -1;
          world.set({ hint: null });
        }}
        onClick={(event: {
          instanceId?: number;
          stopPropagation: () => void;
        }) => {
          if (
            !playable() ||
            !world.get().motion ||
            event.instanceId === undefined
          )
            return;
          event.stopPropagation();
          switchOff(event.instanceId);
        }}
      />
      <primitive object={racks.pools} />

      <lineSegments
        geometry={strands.geometry}
        material={strands.material}
        frustumCulled={false}
      />
      <instancedMesh
        ref={flights}
        args={[parts.pulse, parts.pulseMaterial, PULSES]}
        frustumCulled={false}
      />

      {/* The balancer. */}
      <group position={[HUB.x, HUB.y, HUB.z]}>
        <group ref={ring}>
          <mesh material={parts.ringMaterial} rotation-x={Math.PI / 2}>
            <torusGeometry args={[2.1, 0.035, 8, 72]} />
          </mesh>
          <mesh
            material={parts.ringMaterial}
            rotation-x={Math.PI / 2}
            rotation-z={0.5}
          >
            <torusGeometry args={[1.25, 0.03, 8, 6]} />
          </mesh>
        </group>
        <mesh material={parts.core}>
          <octahedronGeometry args={[0.34, 0]} />
        </mesh>
        {/* Requests arrive from above. */}
        <mesh
          geometry={parts.shaft}
          material={parts.beam}
          position-y={35}
          rotation-x={Math.PI}
          renderOrder={3}
        />
      </group>

      {/* The fix, sweeping from one side of the hall to the other. */}
      <group ref={sweep} visible={false} position={[HALL.x, 0, HALL.z + 2]}>
        <mesh
          material={parts.curtain}
          rotation-y={Math.PI / 2}
          position-y={4.5}
          renderOrder={4}
        >
          <planeGeometry args={[depth - 1, 9]} />
        </mesh>
      </group>
    </group>
  );
}
