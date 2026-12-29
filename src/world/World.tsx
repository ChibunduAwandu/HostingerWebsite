import { Environment, Lightformer } from "@react-three/drei";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { useRef } from "react";
import { MarketScene } from "../stations/markets/City";
import { PerceptionScene } from "../stations/perception/Perception";
import { PlatformScene } from "../stations/platform/Gateway";
import { ResilienceScene } from "../stations/resilience/Hall";
import { Atmosphere } from "./Atmosphere";
import { CameraRig, SHOTS } from "./CameraRig";
import { Effects } from "./Effects";
import { LightRig } from "./lights";
import { Mirror } from "./Mirror";
import { boot, frame, rememberTier, TIERS, world, type Tier } from "./quality";
import { Route } from "./Route";
import { useStore } from "./store";

/**
 * World time; the start-up, which holds the curtain until every station's shaders are built, so
 * the first scroll into each one does not stall; and a watch on the frame rate that steps the
 * quality down if the device struggles (but not if its screen is simply held to 30 a second).
 */
function Clock() {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  const start = useRef({
    frames: 0,
    began: 0,
    compiling: false,
    compiled: false,
    settled: 0,
  });
  const window = useRef({ time: 0, count: 0, held: 0, stalls: 0, cooldown: 3 });
  useFrame((_, delta) => {
    if (world.get().motion) frame.time += Math.min(delta, 0.1);

    const s = start.current;
    if (!world.get().ready) {
      if (++s.frames === 2) {
        s.began = performance.now();
        world.set({ webgl: "ok" });
      }
      // Wait for the car (it is the first thing on screen), but not for ever.
      if (
        !s.compiling &&
        s.frames > 2 &&
        (boot.car || performance.now() - s.began > 6000)
      ) {
        s.compiling = true;
        const done = () => {
          s.compiled = true;
        };
        // While the curtain is down every station is in the scene, so this builds them all.
        gl.compileAsync(scene, camera).then(done, done);
        setTimeout(done, 5000);
      }
      if (s.compiled && ++s.settled > 3) world.set({ ready: true });
      return;
    }

    const w = window.current;
    if (document.hidden) return;
    // One long gap is a hitch, or the tab coming back, and says nothing. Several in a row
    // are a device that cannot keep up at all, and it needs the lighter scene most.
    if (delta <= 0.5) w.stalls = 0;
    else if (++w.stalls < 3) return;
    w.cooldown -= delta;
    if (w.cooldown > 0) return;
    w.time += delta;
    w.count++;
    if (delta > 0.028 && delta < 0.039) w.held++;
    if (w.time < 2.5) return;
    const fps = w.count / w.time;
    // A phone in Low Power Mode, or a laptop saving energy, is given thirty frames a second
    // however light the scene: they arrive evenly, and drawing less would buy nothing. A
    // device that is struggling paces them unevenly or falls below that. (One that settles
    // at an even thirty by its own effort looks the same from here and is left alone too.)
    const held = w.held / w.count > 0.9;
    w.time = 0;
    w.count = 0;
    w.held = 0;
    const tier = world.get().tier;
    if (fps < 40 && !held && tier !== "low") {
      const next: Tier = tier === "high" ? "medium" : "low";
      world.set({ tier: next });
      rememberTier(next);
      w.cooldown = 3;
    }
  }, -20);
  return null;
}

/** A dark studio for reflections: enough shape for paint and glass to read at night. */
function Reflections() {
  return (
    <Environment resolution={128} frames={1} background={false}>
      <color attach="background" args={["#020409"]} />
      <Lightformer
        form="rect"
        intensity={1.6}
        color="#9fc0ff"
        position={[0, 12, 0]}
        rotation-x={Math.PI / 2}
        scale={[18, 30, 1]}
      />
      <Lightformer
        form="rect"
        intensity={5}
        color="#ffb25a"
        position={[-6, 6, -4]}
        rotation-y={Math.PI / 2}
        scale={[9, 1.1, 1]}
      />
      <Lightformer
        form="rect"
        intensity={5}
        color="#ffb25a"
        position={[6, 6, 8]}
        rotation-y={-Math.PI / 2}
        scale={[9, 1.1, 1]}
      />
      <Lightformer
        form="rect"
        intensity={2.2}
        color="#3fd2ff"
        position={[-12, 2.5, 6]}
        rotation-y={Math.PI / 2}
        scale={[14, 2.2, 1]}
      />
      <Lightformer
        form="rect"
        intensity={1.8}
        color="#ff7a5a"
        position={[12, 2.2, -8]}
        rotation-y={-Math.PI / 2}
        scale={[14, 1.8, 1]}
      />
      <Lightformer
        form="ring"
        intensity={3}
        color="#cfeaff"
        position={[0, 3, -16]}
        scale={5}
      />
    </Environment>
  );
}

export default function World() {
  const tier = useStore(world, (s) => s.tier);
  return (
    <Canvas
      className="world"
      flat
      dpr={[1, TIERS[tier].dpr]}
      gl={{
        antialias: false,
        alpha: false,
        stencil: false,
        powerPreference: "high-performance",
      }}
      camera={{ fov: SHOTS[0].fov, near: 0.3, far: 1500, position: SHOTS[0].p }}
      eventSource={document.getElementById("root")!}
      eventPrefix="client"
      onCreated={({ gl }) => {
        gl.domElement.addEventListener("webglcontextlost", (event) => {
          event.preventDefault();
          world.set({ webgl: "none" });
        });
      }}
    >
      <Clock />
      <CameraRig />
      <LightRig />
      <Atmosphere />
      <Route />
      <Reflections />
      <PerceptionScene />
      <PlatformScene />
      <ResilienceScene />
      <MarketScene />
      <Mirror />
      <Effects />
    </Canvas>
  );
}
