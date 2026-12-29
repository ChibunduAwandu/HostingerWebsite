import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import {
  AdditiveBlending,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Line,
  LineBasicMaterial,
  Mesh,
  MeshBasicMaterial,
  Object3D,
  OctahedronGeometry,
  ShaderMaterial,
  TorusGeometry,
  UniformsLib,
  UniformsUtils,
  Vector3,
} from "three";
import { LabelPool } from "../../world/labels";
import { owner, rig } from "../../world/lights";
import { Floor } from "../../world/Mirror";
import { AMBER, CORAL, CYAN, ICE, MINT } from "../../world/palette";
import { frame, world } from "../../world/quality";
import { clamp01, smooth } from "../../world/scroll";
import {
  alertAt,
  CITY,
  city,
  clock,
  END,
  HALF_WIDTH,
  LENGTH,
  market,
  select,
  settleMarket,
  skyline,
  stepMarket,
  zOf,
} from "./state";

const MARKERS = 128;
const HASHES = 16;
const dummy = new Object3D();
const rootAt = new Vector3();
const tint = new Color();
const cyan = new Color(CYAN);
const amber = new Color(AMBER);
const ice = new Color(ICE);
const mint = new Color(MINT);
const coral = new Color(CORAL);
/** Marker colours, from low severity to critical. */
const TONES = [
  new Color(ICE).multiplyScalar(0.95),
  new Color(AMBER).multiplyScalar(1.8),
  new Color(CORAL).multiplyScalar(2.4),
  new Color("#ff9aa6").multiplyScalar(3.4),
];

const towerVertex = /* glsl */ `
  attribute vec3 aInfo;
  varying vec3 vLocal;
  varying vec3 vSize;
  varying vec3 vFace;
  varying vec3 vInfo;
  #include <common>
  #include <fog_pars_vertex>
  void main() {
    vLocal = position;
    vFace = normal;
    vInfo = aInfo;
    vSize = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
    vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }
`;

// A tower is dark until the sweep reaches its interval; then its windows and roof line come on.
const towerFragment = /* glsl */ `
  uniform float uSweep;
  uniform vec3 uBid;
  uniform vec3 uAsk;
  varying vec3 vLocal;
  varying vec3 vSize;
  varying vec3 vFace;
  varying vec3 vInfo;
  #include <common>
  #include <fog_pars_fragment>
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  void main() {
    vec3 tone = vInfo.x < 0.0 ? uBid : uAsk;
    float lit = clamp(uSweep - vInfo.y + 0.5, 0.0, 1.0);
    float flash = exp(-abs(uSweep - vInfo.y) * 0.8) * step(-0.5, uSweep) * step(uSweep, ${CITY.rows.toFixed(1)} + 1.5);
    float y = vLocal.y * vSize.y;
    float wall = 1.0 - step(0.5, abs(vFace.y));
    float along = abs(vFace.x) > 0.5 ? (vLocal.z + 0.5) * vSize.z : (vLocal.x + 0.5) * vSize.x;
    vec2 cell = vec2(floor(along / 0.31), floor(y / 0.52));
    float on = step(0.68, hash(cell + vInfo.z * 31.0));
    // Roofs catch the most light, walls along the street less, walls across it least.
    float face = vFace.y > 0.5 ? 1.0 : (abs(vFace.x) > 0.5 ? 0.8 : 0.4);
    float pane = smoothstep(0.5, 0.3, abs(fract(along / 0.31) - 0.5)) * smoothstep(0.5, 0.3, abs(fract(y / 0.52) - 0.5));
    float rim = smoothstep(0.13, 0.0, vSize.y - y) * wall;
    vec3 col = vec3(0.009, 0.013, 0.022);
    col += tone * pane * on * wall * face * (0.03 + 0.4 * lit);
    col += tone * rim * face * (0.2 + 1.7 * lit);
    col += tone * (1.0 - wall) * (0.035 + 0.3 * lit);
    col += tone * wall * face * 0.03 * lit;
    col += tone * flash * (0.3 + rim);
    gl_FragColor = vec4(col, 1.0);
    #include <fog_fragment>
  }
`;

const back = (u: number) => {
  const k = u - 1;
  return 1 + 2.2 * k * k * k + 1.2 * k * k;
};
const light = () =>
  clamp01((frame.t - 3.98) / 0.1) * clamp01((4.95 - frame.t) / 0.06);
const playable = () => frame.t > 4.06 && frame.t < 4.93 && !frame.overUi;
const inView = () => frame.t > 3.7;

/** Station four: a match laid out as a street, with a marker where each alert happened. */
export function MarketScene() {
  const group = useRef<Group>(null);
  const stems = useRef<InstancedMesh>(null);
  const heads = useRef<InstancedMesh>(null);
  const hits = useRef<InstancedMesh>(null);
  const chosen = useRef<Mesh>(null);
  const hashes = useRef<InstancedMesh>(null);
  const curtain = useRef<Mesh>(null);
  const root = useRef<Group>(null);

  const towers = useMemo(() => {
    const list = skyline();
    const box = new BoxGeometry(1, 1, 1);
    box.translate(0, 0.5, 0);
    const info = new Float32Array(list.length * 3);
    const material = new ShaderMaterial({
      vertexShader: towerVertex,
      fragmentShader: towerFragment,
      uniforms: UniformsUtils.merge([
        UniformsLib.fog,
        {
          uSweep: { value: -2 },
          uBid: { value: new Color(CYAN) },
          uAsk: { value: new Color(AMBER) },
        },
      ]),
      fog: true,
    });
    const mesh = new InstancedMesh(box, material, list.length);
    list.forEach((tower, i) => {
      dummy.position.set(tower.x, 0, tower.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(0.92, tower.tall, 1.5);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      info.set([tower.side, tower.row, tower.seed], i * 3);
    });
    box.setAttribute("aInfo", new InstancedBufferAttribute(info, 3));
    mesh.frustumCulled = false;
    mesh.raycast = () => {};
    return { mesh, material };
  }, []);

  const parts = useMemo(() => {
    const upright = (width: number) => {
      const box = new BoxGeometry(width, 1, width);
      box.translate(0, 0.5, 0);
      return box;
    };
    // A line across the street every minute of the match, heavier every five.
    const minutes = new InstancedMesh(
      new BoxGeometry(CITY.street * 2, 0.02, 1),
      new MeshBasicMaterial({ color: new Color(ICE).multiplyScalar(0.42) }),
      16,
    );
    for (let minute = 0; minute <= 15; minute++) {
      dummy.position.set(CITY.x, 0.012, CITY.start - (minute / 15) * LENGTH);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, minute % 5 === 0 ? 0.12 : 0.035);
      dummy.updateMatrix();
      minutes.setMatrixAt(minute, dummy.matrix);
    }
    minutes.frustumCulled = false;
    minutes.raycast = () => {};
    const link = new BufferGeometry();
    link.setAttribute("position", new BufferAttribute(new Float32Array(6), 3));
    return {
      minutes,
      stem: upright(0.06),
      head: new OctahedronGeometry(0.2, 0),
      hit: upright(0.85),
      glow: new MeshBasicMaterial({ color: "#ffffff" }),
      ring: new TorusGeometry(0.55, 0.028, 8, 48),
      ringMaterial: new MeshBasicMaterial({ color: "#ffffff" }),
      hash: new TorusGeometry(0.3, 0.024, 8, 36),
      hashMaterial: new MeshBasicMaterial({ color: "#ffffff" }),
      link: new Line(
        link,
        new LineBasicMaterial({
          color: "#ffffff",
          transparent: true,
          opacity: 0,
          depthWrite: false,
        }),
      ),
      seal: new MeshBasicMaterial({
        color: new Color(ICE).multiplyScalar(1.4),
      }),
      sealRing: new TorusGeometry(1.05, 0.03, 8, 64),
      kerbs: [
        new MeshBasicMaterial({ color: cyan.clone().multiplyScalar(0.9) }),
        new MeshBasicMaterial({ color: amber.clone().multiplyScalar(0.9) }),
      ],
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
            float rise = up * up * 0.34 + smoothstep(0.03, 0.0, vUv.y) * 0.8;
            float ends = smoothstep(0.0, 0.08, vUv.x) * smoothstep(1.0, 0.92, vUv.x);
            float lines = 0.72 + 0.28 * sin(vUv.y * 190.0 - uTime * 12.0);
            gl_FragColor = vec4(vec3(0.25, 0.82, 1.0) * 2.0, rise * ends * lines);
          }
        `,
        uniforms: { uTime: { value: 0 } },
        transparent: true,
        depthWrite: false,
        side: DoubleSide,
        blending: AdditiveBlending,
        fog: false,
      }),
    };
  }, []);

  const labels = useMemo(() => new LabelPool("node", 10, true), []);
  useEffect(() => () => labels.dispose(), [labels]);

  // Give the instanced meshes their colour buffers before the first draw.
  useEffect(() => {
    for (const mesh of [stems.current, heads.current, hashes.current])
      if (mesh)
        for (let i = 0; i < mesh.instanceMatrix.count; i++)
          mesh.setColorAt(i, ice);
  }, []);

  useFrame(({ camera, size }, delta) => {
    const near = inView();
    if (group.current) group.current.visible = near || !world.get().ready;
    labels.begin();
    if (!near) {
      labels.end();
      return;
    }
    const arrived = frame.t > 4.1 && frame.t < 4.97;
    if (world.get().motion) stepMarket(Math.min(delta, 0.05), arrived);
    else settleMarket(arrived);
    const state = market.get();
    const time = frame.time;
    const sweeping = state.replaying;

    towers.material.uniforms.uSweep.value =
      city.sweep < 0 ? -2 : (city.sweep / city.duration) * CITY.rows;
    parts.curtain.uniforms.uTime.value = time;
    if (curtain.current) {
      curtain.current.visible = sweeping;
      curtain.current.position.z = zOf(city.sweep);
    }

    // Markers rise as the sweep finds them.
    const count = Math.min(MARKERS, city.markers.length);
    const s = stems.current;
    const h = heads.current;
    const x = hits.current;
    if (s && h && x) {
      s.count = h.count = x.count = count;
      for (let i = 0; i < count; i++) {
        const marker = city.markers[i];
        const pop =
          city.sweep < marker.time
            ? 0
            : back(clamp01((city.sweep - marker.time) / 24));
        const picked = i === state.selected;
        const pointed = i === city.hover;
        const tall = marker.tall * pop;
        dummy.rotation.set(0, 0, 0);
        dummy.position.set(marker.x, 0, marker.z);
        dummy.scale.set(pop, tall, pop);
        dummy.updateMatrix();
        s.setMatrixAt(i, dummy.matrix);
        dummy.scale.set(pop, tall + 0.7 * pop, pop);
        dummy.updateMatrix();
        x.setMatrixAt(i, dummy.matrix);
        const big =
          pop *
          (picked ? 1.55 : pointed ? 1.3 : 1) *
          (marker.rank === 3 ? 1.25 : 1);
        dummy.position.y = tall + 0.22;
        dummy.rotation.y = time * 0.8 + i;
        dummy.scale.set(big, big * 1.35, big);
        dummy.updateMatrix();
        h.setMatrixAt(i, dummy.matrix);
        const beat = marker.rank === 3 ? 1 + 0.35 * Math.sin(time * 4) : 1;
        tint
          .copy(TONES[marker.rank])
          .multiplyScalar((picked ? 1.7 : pointed ? 1.35 : 1) * beat);
        h.setColorAt(i, tint);
        s.setColorAt(i, tint.multiplyScalar(0.5));
      }
      s.instanceMatrix.needsUpdate =
        h.instanceMatrix.needsUpdate =
        x.instanceMatrix.needsUpdate =
          true;
      if (s.instanceColor) s.instanceColor.needsUpdate = true;
      if (h.instanceColor) h.instanceColor.needsUpdate = true;
      // The markers move, so the hit test must measure them afresh.
      x.boundingSphere = null;
    }

    // Captions, the root and the proof belong to the visit: they fade in on arrival and out on leaving.
    const show =
      smooth((frame.t - 4.05) / 0.1) * clamp01((4.93 - frame.t) / 0.08);
    // The chosen marker, and its proof climbing to the root.
    const picked = city.markers[state.selected];
    // Nothing is drawn for a marker the sweep has not reached, or one the camera has flown past.
    const seen =
      show > 0 &&
      picked &&
      city.sweep >= picked.time &&
      picked.z < camera.position.z - 3;
    const settled = state.proof === "holds" || state.proof === "fails";
    const verdict = state.proof === "holds" ? mint : coral;
    if (chosen.current) {
      chosen.current.visible = Boolean(seen);
      if (picked) {
        chosen.current.position.set(picked.x, 0.04, picked.z);
        chosen.current.scale.setScalar(1 + 0.07 * Math.sin(time * 3));
        parts.ringMaterial.color.copy(TONES[picked.rank]).multiplyScalar(0.9);
      }
    }
    // The root hangs in the sky ahead and to the left, clear of the alert card.
    rootAt.set(
      CITY.x - 6,
      12.5,
      Math.min(CITY.start - 10, Math.max(END + 4, camera.position.z - 46)),
    );
    if (root.current) {
      root.current.visible = show > 0.01;
      root.current.position.copy(rootAt);
      root.current.rotation.y = time * 0.35;
      root.current.scale.setScalar(0.4 + 0.6 * show);
    }
    const drawing = seen && state.proof !== "idle";
    const top = picked ? picked.tall + 0.85 : 0;
    const k = hashes.current;
    if (k) {
      k.count = drawing ? Math.min(HASHES, city.hashes) : 0;
      for (let i = 0; i < k.count; i++) {
        dummy.position.set(picked.x, top + i * 0.5, picked.z);
        dummy.rotation.set(Math.PI / 2, 0, 0);
        const folded = clamp01(city.folded - i);
        dummy.scale.setScalar(0.7 + 0.3 * folded);
        dummy.updateMatrix();
        k.setMatrixAt(i, dummy.matrix);
        tint
          .copy(state.proof === "holds" ? mint : ice)
          .multiplyScalar(0.18 + folded * 2.4);
        k.setColorAt(i, tint);
      }
      k.instanceMatrix.needsUpdate = true;
      if (k.instanceColor) k.instanceColor.needsUpdate = true;
    }
    const reach = drawing ? clamp01(city.folded - city.hashes) : 0;
    const line = parts.link.material as LineBasicMaterial;
    line.opacity = reach * 0.9;
    parts.link.visible = reach > 0;
    if (picked && reach > 0) {
      const ends = parts.link.geometry.getAttribute(
        "position",
      ) as BufferAttribute;
      const from = top + Math.max(0, city.hashes - 1) * 0.5;
      ends.setXYZ(0, picked.x, from, picked.z);
      ends.setXYZ(
        1,
        picked.x + (rootAt.x - picked.x) * reach,
        from + (rootAt.y - from) * reach,
        picked.z + (rootAt.z - picked.z) * reach,
      );
      ends.needsUpdate = true;
      line.color.copy(settled ? verdict : ice).multiplyScalar(2);
    }
    parts.seal.color
      .copy(settled ? verdict : ice)
      .multiplyScalar(settled ? 2.6 + 0.6 * Math.sin(time * 5) : 1.3 + reach);

    if (owner() === 4) {
      const a = light();
      const [scan, mark, bids, asks, seal, far] = rig.points;
      scan.position.set(CITY.x, 2.4, zOf(city.sweep) + 1.5);
      scan.color.copy(cyan);
      scan.distance = 26;
      scan.decay = 1.6;
      scan.intensity = sweeping ? 150 * a : 0;
      if (picked) mark.position.set(picked.x, 1.1, picked.z + 0.6);
      mark.color.copy(picked ? TONES[picked.rank] : ice);
      mark.distance = 9;
      mark.decay = 1.7;
      mark.intensity = seen ? 9 * a : 0;
      // High and soft: a wash of each side's colour on the street, not a pool of light.
      bids.position.set(CITY.x - 2.4, 9, camera.position.z - 30);
      bids.color.copy(cyan);
      bids.distance = 40;
      bids.decay = 1.4;
      bids.intensity = 26 * a;
      asks.position.set(CITY.x + 2.4, 9, camera.position.z - 44);
      asks.color.copy(amber);
      asks.distance = 40;
      asks.decay = 1.4;
      asks.intensity = 26 * a;
      seal.position.copy(rootAt);
      seal.color.copy(settled ? verdict : ice);
      seal.distance = 16;
      seal.decay = 1.7;
      seal.intensity = (settled ? 60 : 14) * a * show;
      far.position.set(CITY.x, 9, END + 8);
      far.color.copy(amber);
      far.distance = 40;
      far.decay = 1.4;
      far.intensity = 22 * a;
    }

    // Captions.
    const put = (
      px: number,
      py: number,
      pz: number,
      html: string,
      tone = "",
      opacity = 1,
    ) =>
      labels.put(
        camera,
        size.width,
        size.height,
        px,
        py,
        pz,
        html,
        show * opacity,
        tone,
      );
    const caption = (index: number, tone: string) => {
      const alert = alertAt(index);
      const marker = city.markers[index];
      if (!alert || !marker || city.sweep < marker.time) return;
      const control =
        city.data?.report.rulebook.controls_run[alert.control]?.title ??
        alert.control;
      put(
        marker.x,
        marker.tall + 0.5,
        marker.z,
        `<b>${control}</b><i>${alert.competitor} · ${clock(alert.time_start)}</i>`,
        tone || (marker.rank >= 2 ? "warn" : ""),
      );
    };
    if (city.hover >= 0) caption(city.hover, "");
    if (state.selected >= 0 && state.selected !== city.hover && !drawing)
      caption(state.selected, "live");
    if (city.data) {
      const hex = city.data.report.alerts_merkle_root;
      put(
        rootAt.x - 1.1,
        rootAt.y + 0.2,
        rootAt.z,
        `<b>Root in the report</b><i>${hex.slice(0, 8)}…${hex.slice(-6)}</i>`,
        settled && state.proof === "fails" ? "left warn" : "left",
      );
    }
    for (let minute = 0; minute <= 15; minute += 5)
      put(
        CITY.x - CITY.street + 0.1,
        0,
        CITY.start - (minute / 15) * LENGTH,
        `<b>${minute}:00</b>`,
        "under plain",
        0.8,
      );
    // On the bid side, so the alert card never covers it.
    if (sweeping)
      put(
        CITY.x - CITY.street,
        6.5,
        zOf(city.sweep),
        `<b>Sweep · ${clock(city.sweep)}</b>`,
        "left live",
      );
    labels.end();
  }, -5);

  return (
    <group ref={group}>
      <Floor
        width={HALF_WIDTH * 2 + 3}
        depth={LENGTH + 9}
        position={[CITY.x, 0, CITY.start - LENGTH / 2]}
        when={inView}
        look={{
          color: "#04080c",
          roughness: 0.46,
          metalness: 0.2,
          strength: 0.7,
          base: 0.12,
          blur: 0.8,
          dry: 0,
          envMapIntensity: 0,
        }}
      />
      <primitive object={towers.mesh} />
      <primitive object={parts.minutes} />
      {[-1, 1].map((side) => (
        <mesh
          key={side}
          material={parts.kerbs[side < 0 ? 0 : 1]}
          position={[
            CITY.x + side * CITY.street,
            0.03,
            CITY.start - LENGTH / 2,
          ]}
        >
          <boxGeometry args={[0.05, 0.05, LENGTH]} />
        </mesh>
      ))}

      <instancedMesh
        ref={stems}
        args={[parts.stem, parts.glow, MARKERS]}
        frustumCulled={false}
      />
      <instancedMesh
        ref={heads}
        args={[parts.head, parts.glow, MARKERS]}
        frustumCulled={false}
      />
      <instancedMesh
        ref={hits}
        args={[parts.hit, undefined, MARKERS]}
        frustumCulled={false}
        onPointerMove={(event: {
          instanceId?: number;
          stopPropagation: () => void;
        }) => {
          if (!playable()) {
            city.hover = -1;
            world.set({ hint: null });
            return;
          }
          event.stopPropagation();
          city.hover = event.instanceId ?? -1;
          world.set({ hint: "Click to read this alert" });
        }}
        onPointerOut={() => {
          city.hover = -1;
          world.set({ hint: null });
        }}
        onClick={(event: {
          instanceId?: number;
          stopPropagation: () => void;
        }) => {
          if (!playable() || event.instanceId === undefined) return;
          event.stopPropagation();
          select(event.instanceId);
        }}
      >
        <meshBasicMaterial transparent opacity={0} depthWrite={false} />
      </instancedMesh>

      <mesh
        ref={chosen}
        geometry={parts.ring}
        material={parts.ringMaterial}
        rotation-x={-Math.PI / 2}
        visible={false}
      />
      <instancedMesh
        ref={hashes}
        args={[parts.hash, parts.hashMaterial, HASHES]}
        frustumCulled={false}
      />
      <primitive object={parts.link} frustumCulled={false} />
      <group ref={root}>
        <mesh material={parts.seal}>
          <octahedronGeometry args={[0.62, 0]} />
        </mesh>
        <mesh
          geometry={parts.sealRing}
          material={parts.seal}
          rotation-x={Math.PI / 2}
        />
      </group>

      <mesh
        ref={curtain}
        material={parts.curtain}
        position={[CITY.x, 6.5, CITY.start]}
        visible={false}
        renderOrder={4}
      >
        <planeGeometry args={[HALF_WIDTH * 2 + 2, 13]} />
      </mesh>
    </group>
  );
}
