import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import {
  AdditiveBlending,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  CylinderGeometry,
  DoubleSide,
  EdgesGeometry,
  Group,
  IcosahedronGeometry,
  InstancedMesh,
  LineBasicMaterial,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  ShaderMaterial,
  SphereGeometry,
  TorusGeometry,
  TubeGeometry,
  Vector3,
} from "three";
import { LabelPool } from "../../world/labels";
import { owner, rig } from "../../world/lights";
import { Floor } from "../../world/Mirror";
import { AMBER, ICE, MINT, VIOLET } from "../../world/palette";
import { frame, world } from "../../world/quality";
import { clamp01, smooth } from "../../world/scroll";
import { beamMaterial } from "../perception/Car";
import {
  AGENT,
  APP_HEIGHTS,
  APPS,
  CORE,
  GATE_RADIUS,
  HALF,
  MCP_GATE,
  REST_GATE,
  ROUTES,
  SERVICE_HEIGHT,
  SERVICES,
  SITE,
  SPEC,
  stepGateway,
} from "./layout";
import {
  AGENT_ROUTE,
  gateway,
  migrateNext,
  platform,
  send,
  settleGateway,
  TOOLS,
  TRIPS,
} from "./state";

const dummy = new Object3D();
const basis = new Matrix4();
const point = new Vector3();
const tangent = new Vector3();
const violet = new Color(VIOLET);
const ice = new Color(ICE);
const amber = new Color(AMBER);
const mint = new Color(MINT);
const tint = new Color();
const dark = new Color("#0a0a16");

const PAGE = { width: 2.1, height: 2.75 };
/** Which way each door faces: along the line from the door to the workflow. */
const facing = (gate: Vector3) => Math.atan2(CORE.x - gate.x, CORE.z - gate.z);

/** Twelve thin bars that make the edges of a cube. */
function cage(half: number, thick: number, material: MeshBasicMaterial) {
  const mesh = new InstancedMesh(new BoxGeometry(1, 1, 1), material, 12);
  let n = 0;
  for (const a of [-1, 1])
    for (const b of [-1, 1])
      for (let axis = 0; axis < 3; axis++) {
        dummy.rotation.set(0, 0, 0);
        dummy.position.set(
          axis === 0 ? 0 : a * half,
          axis === 1 ? 0 : (axis === 0 ? a : b) * half,
          axis === 2 ? 0 : b * half,
        );
        dummy.scale.set(
          axis === 0 ? half * 2 + thick : thick,
          axis === 1 ? half * 2 + thick : thick,
          axis === 2 ? half * 2 + thick : thick,
        );
        dummy.updateMatrix();
        mesh.setMatrixAt(n++, dummy.matrix);
      }
  mesh.instanceMatrix.needsUpdate = true;
  mesh.raycast = () => {};
  return mesh;
}

/** A page of an API description: a real heading, then the outline of indented lines. */
function pageTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 336;
  const texture = new CanvasTexture(canvas);
  const draw = () => {
    const c = canvas.getContext("2d");
    if (!c) return;
    c.clearRect(0, 0, canvas.width, canvas.height);
    c.fillStyle = "#fff";
    c.font =
      '700 27px "JetBrains Mono Variable", ui-monospace, Menlo, monospace';
    c.fillText("openapi: 3.1", 20, 46);
    c.font =
      '600 19px "JetBrains Mono Variable", ui-monospace, Menlo, monospace';
    c.globalAlpha = 0.85;
    c.fillText("paths:", 20, 82);
    // Operations, drawn as bars: the shape of a description, not any real one.
    const rows = [1, 2, 2, 1, 2, 2, 2, 1, 2, 1, 2];
    rows.forEach((depth, i) => {
      const y = 100 + i * 20;
      c.globalAlpha = depth === 1 ? 0.8 : 0.5;
      c.fillRect(
        20 + depth * 20,
        y,
        depth === 1 ? 96 + ((i * 37) % 60) : 52 + ((i * 53) % 84),
        8,
      );
    });
    c.globalAlpha = 1;
    texture.needsUpdate = true;
  };
  draw();
  // Draw again once the site's own type has loaded. The sample text has no space in it on
  // purpose: every subset of the typeface covers the space, so asking with one (the default)
  // would download them all.
  document.fonts
    ?.load('700 27px "JetBrains Mono Variable"', "openapi:3.1paths")
    .then(draw, () => {});
  return texture;
}

const light = () =>
  clamp01((frame.t - 1.98) / 0.1) * clamp01((2.94 - frame.t) / 0.1);
const playable = () => frame.t > 2.06 && frame.t < 2.9 && !frame.overUi;
const inView = () => frame.t > 1.8 && frame.t < 3.15;

const CAPTIONS = {
  app: ["REST request", "Shared workflow", "JSON response"],
  agent: ["MCP tool call", "Shared workflow", "Tool result"],
};

/** Station two: two doors into one workflow, standing on four services that change identity. */
export function PlatformScene() {
  const group = useRef<Group>(null);
  const flights = useRef<InstancedMesh>(null);
  const inner = useRef<Group>(null);
  const agent = useRef<Group>(null);
  const chips = useRef<InstancedMesh>(null);
  const page = useRef<Mesh>(null);

  const parts = useMemo(() => {
    const glow = (color: Color, k: number) =>
      new MeshBasicMaterial({ color: color.clone().multiplyScalar(k) });
    const metal = new MeshStandardMaterial({
      color: "#0b0c14",
      roughness: 0.42,
      metalness: 0.7,
      envMapIntensity: 0.35,
    });
    const coreMaterial = glow(violet, 2.2);

    // The agent's tools sit round its door; each is drawn out of the description above it.
    const turn = facing(MCP_GATE);
    const axis = new Vector3(Math.sin(turn), 0, Math.cos(turn));
    const across = new Vector3(Math.cos(turn), 0, -Math.sin(turn));
    const up = new Vector3(0, 1, 0);
    const chipAt: Matrix4[] = [];
    const beams = new Float32Array(TOOLS * 6);
    for (let k = 0; k < TOOLS; k++) {
      const a = (k / TOOLS) * Math.PI * 2 + Math.PI / TOOLS;
      const radial = up
        .clone()
        .multiplyScalar(Math.cos(a))
        .addScaledVector(across, Math.sin(a));
      const round = up
        .clone()
        .multiplyScalar(-Math.sin(a))
        .addScaledVector(across, Math.cos(a));
      const at = MCP_GATE.clone().addScaledVector(radial, GATE_RADIUS + 0.42);
      chipAt.push(new Matrix4().makeBasis(round, radial, axis).setPosition(at));
      beams.set(
        [SPEC.x, SPEC.y - PAGE.height / 2, SPEC.z, at.x, at.y, at.z],
        k * 6,
      );
    }
    const beamColor = new BufferAttribute(new Float32Array(TOOLS * 6), 3);
    const beamGeometry = new BufferGeometry();
    beamGeometry.setAttribute("position", new BufferAttribute(beams, 3));
    beamGeometry.setAttribute("color", beamColor);

    return {
      metal,
      conduit: new MeshBasicMaterial({
        color: violet.clone().multiplyScalar(0.5),
      }),
      tubes: ROUTES.map(
        (route) => new TubeGeometry(route, 90, 0.022, 6, false),
      ),
      pulse: new SphereGeometry(0.1, 10, 8),
      pulseMaterial: new MeshBasicMaterial({ color: "#ffffff" }),
      cage: cage(HALF, 0.045, coreMaterial),
      innerCage: cage(0.72, 0.03, glow(ice, 1.8)),
      coreMaterial,
      nucleus: glow(ice, 3),
      stages: [0, 1, 2].map(() => glow(violet, 0.4)),
      stageRing: new TorusGeometry(1.04, 0.026, 8, 64),
      shaft: new CylinderGeometry(0.3, 3.2, 60, 24, 1, true),
      beam: beamMaterial(VIOLET, 0.2),
      caps: APPS.map(() => glow(ice, 1)),
      gateRing: new TorusGeometry(GATE_RADIUS, 0.045, 10, 72),
      gates: [glow(ice, 1.2), glow(violet, 1.4)],
      agentCage: new EdgesGeometry(new IcosahedronGeometry(0.95, 1)),
      agentLine: new LineBasicMaterial({
        color: violet.clone().multiplyScalar(1.5),
      }),
      agentCore: glow(violet, 2.6),
      chip: new BoxGeometry(0.44, 0.12, 0.2),
      chipMaterial: new MeshBasicMaterial({ color: "#ffffff" }),
      chipAt,
      beamGeometry,
      beamColor,
      beamLine: new LineBasicMaterial({
        vertexColors: true,
        transparent: true,
        blending: AdditiveBlending,
        depthWrite: false,
      }),
      halos: SERVICES.map(() => glow(amber, 1.4)),
      halo: new TorusGeometry(0.36, 0.04, 8, 40),
      ringLine: new MeshBasicMaterial({
        color: violet.clone().multiplyScalar(0.5),
      }),
      spec: new ShaderMaterial({
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          uniform sampler2D tPage;
          uniform float uActive;
          varying vec2 vUv;
          void main() {
            float ink = texture2D(tPage, vUv).a;
            float border = max(step(vUv.x, 0.014), max(step(0.986, vUv.x), max(step(vUv.y, 0.011), step(0.989, vUv.y))));
            // A highlight runs down the page while tools are being made from it.
            float busy = step(0.001, uActive) * step(uActive, 0.999);
            float scan = smoothstep(0.1, 0.0, abs(vUv.y - (1.0 - uActive))) * busy;
            vec3 col = vec3(0.81, 0.92, 1.0) * (ink * (1.25 + scan * 3.0) + border * 1.1) + vec3(0.56, 0.49, 1.0) * scan * 0.7;
            gl_FragColor = vec4(col, max(ink, max(border * 0.85, 0.16 + scan * 0.3)));
          }
        `,
        uniforms: { tPage: { value: pageTexture() }, uActive: { value: 0 } },
        transparent: true,
        depthWrite: false,
        side: DoubleSide,
      }),
    };
  }, []);

  const labels = useMemo(() => new LabelPool("node", 8, true), []);
  useEffect(() => () => labels.dispose(), [labels]);

  useEffect(() => {
    const mesh = chips.current;
    if (!mesh) return;
    parts.chipAt.forEach((matrix, k) => {
      mesh.setMatrixAt(k, matrix);
      mesh.setColorAt(k, dark);
    });
    mesh.instanceMatrix.needsUpdate = true;
  }, [parts]);

  useFrame(({ camera, size }, delta) => {
    const near = inView();
    if (group.current) group.current.visible = near || !world.get().ready;
    labels.begin();
    if (!near) {
      labels.end();
      return;
    }
    const g = gateway;
    if (world.get().motion)
      stepGateway(Math.min(delta, 0.05), frame.t > 2.08 && frame.t < 2.95);
    else settleGateway();
    const time = frame.time;

    // Requests in flight.
    let followed = -1;
    const f = flights.current;
    if (f) {
      g.trips.forEach((trip, k) => {
        if (!trip.alive) {
          dummy.scale.set(0, 0, 0);
          dummy.updateMatrix();
          f.setMatrixAt(k, dummy.matrix);
          return;
        }
        const route = ROUTES[trip.route];
        route.getPointAt(trip.u, point);
        route.getTangentAt(Math.min(0.999, Math.max(0.001, trip.u)), tangent);
        dummy.position.copy(point);
        dummy.lookAt(
          point.x + tangent.x,
          point.y + tangent.y,
          point.z + tangent.z,
        );
        const big = trip.tracked ? 1.8 : 1;
        const inside = trip.phase === 1 ? 0.2 : 1;
        dummy.scale.set(big * inside, big * inside, big * 5 * inside);
        dummy.updateMatrix();
        f.setMatrixAt(k, dummy.matrix);
        // Going in, a request carries its door's colour; coming back, every answer looks the same.
        tint.copy(
          trip.phase === 2 ? ice : trip.route === AGENT_ROUTE ? violet : ice,
        );
        f.setColorAt(k, tint.multiplyScalar(trip.phase === 2 ? 4.5 : 3));
        if (trip.tracked) followed = k;
      });
      f.instanceMatrix.needsUpdate = true;
      if (f.instanceColor) f.instanceColor.needsUpdate = true;
    }

    // The workflow: its frame brightens as it works and its three steps light in turn.
    parts.coreMaterial.color.copy(violet).multiplyScalar(1.5 + g.core * 3.2);
    parts.nucleus.color.copy(ice).multiplyScalar(1.6 + g.core * 5);
    parts.stages.forEach((stage, i) => {
      const lit =
        g.stage < 0 ? 0 : Math.max(0, 1 - Math.abs(g.stage - i - 0.5) * 1.4);
      stage.color
        .copy(violet)
        .lerp(ice, lit)
        .multiplyScalar(0.35 + lit * 4);
    });
    if (inner.current) {
      inner.current.rotation.y = time * 0.5;
      inner.current.rotation.x = time * 0.31;
    }
    if (agent.current) {
      agent.current.rotation.y = time * 0.4;
      agent.current.rotation.z = Math.sin(time * 0.5) * 0.25;
      agent.current.position.y = AGENT.y + Math.sin(time * 0.9) * 0.12;
    }
    parts.agentCore.color
      .copy(violet)
      .multiplyScalar(
        2 + g.source[AGENT_ROUTE] * 4 + (g.hover === 3 ? 1.2 : 0),
      );
    parts.caps.forEach((cap, i) =>
      cap.color
        .copy(ice)
        .multiplyScalar(0.8 + g.source[i] * 4 + (g.hover === i ? 1.2 : 0)),
    );
    parts.gates[0].color.copy(ice).multiplyScalar(0.9 + g.gate[0] * 4);
    parts.gates[1].color.copy(violet).multiplyScalar(1.1 + g.gate[1] * 4);

    // The agent's tools, made one by one from the description.
    const c = chips.current;
    const beamColors = parts.beamColor.array as Float32Array;
    if (c) {
      for (let k = 0; k < TOOLS; k++) {
        const made = clamp01(g.tools - k);
        const making =
          g.tools > k && g.tools < k + 1.4 && g.tools < TOOLS ? 1 : 0;
        c.setColorAt(
          k,
          tint
            .copy(dark)
            .lerp(violet, made)
            .multiplyScalar(1 + made * 1.8 + making * 3),
        );
        const b = making * 0.9;
        beamColors.set(
          [
            ice.r * b,
            ice.g * b,
            ice.b * b,
            violet.r * b,
            violet.g * b,
            violet.b * b,
          ],
          k * 6,
        );
      }
      if (c.instanceColor) c.instanceColor.needsUpdate = true;
      parts.beamColor.needsUpdate = true;
    }
    parts.spec.uniforms.uActive.value = g.tools / TOOLS;
    // The page turns to face whoever is looking.
    if (page.current)
      page.current.rotation.y = Math.atan2(
        camera.position.x - SPEC.x,
        camera.position.z - SPEC.z,
      );

    // Four services, amber on the old identity and green on the new.
    parts.halos.forEach((halo, i) =>
      halo.color
        .copy(amber)
        .lerp(mint, g.identity[i])
        .multiplyScalar(1.3 + g.swap[i] * 4 + (g.hover === 10 + i ? 0.9 : 0)),
    );

    if (owner() === 2) {
      const a = light();
      const [core, apps, bot, services, rest, mcp] = rig.points;
      core.position.copy(CORE);
      core.color.copy(violet);
      core.distance = 22;
      core.decay = 1.6;
      core.intensity = (55 + g.core * 150) * a;
      apps.position.set(APPS[2].x + 0.6, 5, APPS[2].z + 1.6);
      apps.color.copy(ice);
      apps.distance = 14;
      apps.decay = 1.7;
      apps.intensity = 44 * a;
      bot.position.set(AGENT.x - 0.4, AGENT.y + 1.5, AGENT.z + 0.8);
      bot.color.copy(violet);
      bot.distance = 13;
      bot.decay = 1.7;
      bot.intensity = (34 + g.source[AGENT_ROUTE] * 60) * a;
      services.position.set(CORE.x, 1.3, CORE.z);
      services.color
        .copy(amber)
        .lerp(
          mint,
          (g.identity[0] + g.identity[1] + g.identity[2] + g.identity[3]) / 4,
        );
      services.distance = 9;
      services.decay = 1.7;
      services.intensity =
        (14 + (g.swap[0] + g.swap[1] + g.swap[2] + g.swap[3]) * 30) * a;
      rest.position.set(REST_GATE.x, REST_GATE.y + 0.4, REST_GATE.z);
      rest.color.copy(ice);
      rest.distance = 9;
      rest.decay = 1.8;
      rest.intensity = (5 + g.gate[0] * 36) * a;
      mcp.position.set(MCP_GATE.x, MCP_GATE.y + 0.4, MCP_GATE.z);
      mcp.color.copy(violet);
      mcp.distance = 9;
      mcp.decay = 1.8;
      mcp.intensity = (6 + g.gate[1] * 36) * a;
    }

    // Captions.
    const show =
      smooth((frame.t - 2.05) / 0.1) * clamp01((2.9 - frame.t) / 0.08);
    const put = (x: number, y: number, z: number, html: string, tone = "") =>
      labels.put(camera, size.width, size.height, x, y, z, html, show, tone);
    const { migrated, tools, rest, mcp } = platform.get();
    // The workflow and the description are captioned in the air, the rest on the floor in front of them.
    put(
      CORE.x - HALF,
      CORE.y + HALF + 0.2,
      CORE.z + HALF,
      "<b>Shared case workflow</b>",
      "left",
    );
    // A small upright screen has room for names only; the counts are in the sheet below.
    const compact = size.width / size.height < 1.2;
    put(
      APPS[1].x - 0.6,
      0,
      APPS[1].z + 1,
      compact
        ? "<b>3 support apps</b>"
        : `<b>3 support apps</b><i>REST · ${rest} answered</i>`,
      "under",
    );
    put(
      AGENT.x + 0.9,
      0,
      AGENT.z + 0.6,
      compact
        ? "<b>AI agent</b>"
        : `<b>AI agent</b><i>MCP · ${mcp} answered</i>`,
      "left under",
    );
    put(
      SPEC.x + PAGE.width / 2,
      SPEC.y + PAGE.height / 2 - 0.5,
      SPEC.z,
      `<b>OpenAPI description</b><i>${tools ? `${Math.floor(g.tools)} of ${TOOLS} tools generated` : "no tools yet"}</i>`,
    );
    if (!compact)
      put(
        CORE.x - 0.4,
        0,
        CORE.z + HALF + 1.5,
        `<b>Identity migration</b><i>${migrated} of 4 services moved</i>`,
        "under",
      );
    if (followed >= 0) {
      const trip = g.trips[followed];
      ROUTES[trip.route].getPointAt(trip.u, point);
      const caption =
        CAPTIONS[trip.route === AGENT_ROUTE ? "agent" : "app"][trip.phase];
      put(point.x, point.y + 0.3, point.z, `<b>${caption}</b>`, "live");
    }
    labels.end();
  }, -5);

  const hover = (index: number, hint: string) => ({
    onPointerMove: (event: { stopPropagation: () => void }) => {
      if (!playable()) {
        gateway.hover = -1;
        world.set({ hint: null });
        return;
      }
      event.stopPropagation();
      gateway.hover = index;
      world.set({ hint: world.get().motion ? hint : "Motion is paused" });
    },
    onPointerOut: () => {
      gateway.hover = -1;
      world.set({ hint: null });
    },
  });
  const press =
    (action: () => void) => (event: { stopPropagation: () => void }) => {
      if (!playable() || !world.get().motion) return;
      event.stopPropagation();
      action();
    };

  return (
    <group ref={group}>
      <Floor
        width={36}
        depth={36}
        position={[SITE.x, 0, SITE.z]}
        when={inView}
        look={{
          color: "#06060e",
          roughness: 0.5,
          metalness: 0.25,
          strength: 0.7,
          base: 0.1,
          blur: 0.8,
          dry: 0,
          envMapIntensity: 0,
        }}
      >
        <circleGeometry args={[17, 96]} />
      </Floor>
      {[4.6, 16.6].map((radius) => (
        <mesh
          key={radius}
          material={parts.ringLine}
          rotation-x={-Math.PI / 2}
          position={[SITE.x, 0.02, SITE.z]}
        >
          <ringGeometry args={[radius, radius + 0.05, 128]} />
        </mesh>
      ))}

      {parts.tubes.map((tube, i) => (
        <mesh key={i} geometry={tube} material={parts.conduit} />
      ))}
      <instancedMesh
        ref={flights}
        args={[parts.pulse, parts.pulseMaterial, TRIPS]}
        frustumCulled={false}
      />

      {/* The workflow. */}
      <group position={CORE}>
        <primitive object={parts.cage} />
        <group ref={inner}>
          <primitive object={parts.innerCage} />
        </group>
        <mesh material={parts.nucleus}>
          <octahedronGeometry args={[0.26, 0]} />
        </mesh>
        {parts.stages.map((stage, i) => (
          <mesh
            key={i}
            geometry={parts.stageRing}
            material={stage}
            rotation-x={Math.PI / 2}
            position-y={i - 1}
          />
        ))}
        <mesh
          geometry={parts.shaft}
          material={parts.beam}
          position-y={31.6}
          rotation-x={Math.PI}
          renderOrder={3}
        />
      </group>

      {/* Three applications on the left. */}
      {APPS.map((app, i) => {
        const tall = APP_HEIGHTS[i];
        return (
          <group key={i} position={app}>
            <mesh material={parts.metal} position-y={tall / 2}>
              <boxGeometry args={[0.62, tall, 0.62]} />
            </mesh>
            <mesh material={parts.caps[i]} position-y={tall + 0.05}>
              <boxGeometry args={[0.68, 0.09, 0.68]} />
            </mesh>
            <mesh material={parts.caps[i]} position={[0, tall / 2, 0.32]}>
              <boxGeometry args={[0.07, tall - 0.6, 0.02]} />
            </mesh>
            <mesh
              position-y={tall / 2 + 0.3}
              {...hover(i, "Click to send a request from this application")}
              onClick={press(() => send("app", i))}
            >
              <boxGeometry args={[1.25, tall + 1.2, 1.25]} />
              <meshBasicMaterial transparent opacity={0} depthWrite={false} />
            </mesh>
          </group>
        );
      })}

      {/* The agent on the right. */}
      <group ref={agent} position={AGENT}>
        <lineSegments geometry={parts.agentCage} material={parts.agentLine} />
        <mesh material={parts.agentCore}>
          <icosahedronGeometry args={[0.32, 1]} />
        </mesh>
      </group>
      <mesh
        position={AGENT}
        {...hover(3, "Click to call a tool as the agent")}
        onClick={press(() => send("agent"))}
      >
        <sphereGeometry args={[1.35, 12, 10]} />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} />
      </mesh>

      {/* The two doors, the agent's ringed with its tools. */}
      {[REST_GATE, MCP_GATE].map((gate, i) => (
        <mesh
          key={i}
          geometry={parts.gateRing}
          material={parts.gates[i]}
          position={gate}
          rotation-y={facing(gate)}
        />
      ))}
      <instancedMesh
        ref={chips}
        args={[parts.chip, parts.chipMaterial, TOOLS]}
        frustumCulled={false}
      />
      <mesh ref={page} material={parts.spec} position={SPEC}>
        <planeGeometry args={[PAGE.width, PAGE.height]} />
      </mesh>
      <lineSegments
        geometry={parts.beamGeometry}
        material={parts.beamLine}
        frustumCulled={false}
      />

      {/* Four services hold the workflow up; each wears its identity as a ring. */}
      {SERVICES.map((service, i) => (
        <group key={i} position={service}>
          <mesh material={parts.metal} position-y={SERVICE_HEIGHT / 2}>
            <boxGeometry args={[0.3, SERVICE_HEIGHT, 0.3]} />
          </mesh>
          <mesh
            geometry={parts.halo}
            material={parts.halos[i]}
            rotation-x={Math.PI / 2}
            position-y={SERVICE_HEIGHT * 0.52}
          />
          <mesh material={parts.halos[i]} position-y={0.03}>
            <boxGeometry args={[0.5, 0.06, 0.5]} />
          </mesh>
          <mesh
            position-y={SERVICE_HEIGHT / 2}
            {...hover(
              10 + i,
              "Click to move the next service to the new identity",
            )}
            onClick={press(() => migrateNext())}
          >
            <boxGeometry args={[1.1, SERVICE_HEIGHT, 1.1]} />
            <meshBasicMaterial transparent opacity={0} depthWrite={false} />
          </mesh>
        </group>
      ))}
    </group>
  );
}
