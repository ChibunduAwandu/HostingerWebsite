import { Environment, Lightformer, OrbitControls } from "@react-three/drei";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import {
  Component,
  Suspense,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { MathUtils, Vector3 } from "three";
import type { OrbitControls as OrbitControlsType } from "three-stdlib";
import ExhibitModel, { type ModelProps } from "./ExhibitModel";
import type { Exhibit } from "./catalog";

export type ViewAngle = "Perspective" | "Front" | "Side" | "Top";
export type StudioProps = ModelProps & {
  angle: ViewAngle;
  resetToken: number;
  /** Net zoom-button presses (in minus out). Only changes are applied. */
  zoomSteps: number;
  rotating: boolean;
  dark: boolean;
  onError: () => void;
};

/** Each zoom-in press moves the camera to this fraction of its distance. */
const ZOOM_STEP = 0.8;
/** Pixels a finger travels before its drag is read as sideways (orbit) or vertical (scroll). */
const TOUCH_DIRECTION_SLOP = 6;
/** Seconds of real time a requested view change takes. */
const FLIGHT_SECONDS = 1.1;

function ViewRig({
  angle,
  amount,
  isolated,
  resetToken,
  zoomSteps,
  reducedMotion,
  rotating,
}: StudioProps) {
  const controls = useRef<OrbitControlsType>(null);
  const { camera, size, invalidate, gl, events } = useThree();
  const moving = useRef(true);
  // Mirrors `moving` for rendering: auto-rotation waits while a pose is flown to, so the turn
  // and the flight never fight over the camera, and resumes once the camera has arrived.
  const [flying, setFlying] = useState(true);
  // The first pose and any pose forced by a resize are placed at once; only a change the
  // visitor asked for (view, explode, isolate, reset) is worth watching the camera travel.
  const snap = useRef(true);
  const framedSize = useRef({ width: 0, height: 0 });
  // Where and when the current flight began, captured on its first frame. A flight is paced
  // by the clock, not by frame deltas: demand rendering reports the whole idle gap as the
  // first delta (which would land the glide in one frame), and pacing by frames would fly in
  // slow motion on a slow device.
  const departure = useRef<{
    at: number;
    position: Vector3;
    target: Vector3;
  } | null>(null);
  // Set when a zoom starts from rest, for the same reason: its first delta is the idle gap.
  const zoomFromRest = useRef(false);
  // Flights completed so far, published for the verification suite.
  const arrivals = useRef(0);
  const held = useRef(new Vector3());
  const destination = useRef(new Vector3());
  const focus = useRef(new Vector3(0, 1.8, 0));
  const appliedZoom = useRef(zoomSteps);
  // Distance factor the zoom buttons have asked for and the frame loop has yet to apply.
  const pendingZoom = useRef(1);
  // OrbitControls listens on the element R3F routes events through, not the canvas itself.
  const eventElement = (events.connected ?? gl.domElement) as HTMLElement;
  useEffect(() => {
    // A plain wheel belongs to the page. OrbitControls would otherwise cancel it to zoom,
    // trapping the scroll for as long as the pointer is over the stage. With Ctrl (which
    // is also how a trackpad pinch arrives) or Command held, it still gets through and zooms.
    const releasePlainWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) event.stopImmediatePropagation();
    };
    const options = { capture: true, passive: true };
    eventElement.addEventListener("wheel", releasePlainWheel, options);
    return () =>
      eventElement.removeEventListener("wheel", releasePlainWheel, options);
  }, [eventElement]);
  useEffect(() => {
    // touch-action: pan-y hands a vertical swipe to the page, but only after a few pixels of
    // travel, which OrbitControls has by then turned into a tilt that builds up with every
    // scroll past the stage. So one finger turns nothing until its direction is clear:
    // sideways orbits, vertical is left to the page. A second finger is a pinch and passes.
    const fingers = new Set<number>();
    let origin: { id: number; x: number; y: number } | null = null;
    const allowRotation = (allowed: boolean) => {
      if (controls.current) controls.current.rotateSpeed = allowed ? 1 : 0;
    };
    const onDown = (event: PointerEvent) => {
      if (event.pointerType === "mouse") return;
      // A primary pointer starts a new gesture, so any finger still listed missed its end.
      if (event.isPrimary) fingers.clear();
      fingers.add(event.pointerId);
      const alone = fingers.size === 1;
      origin = alone
        ? { id: event.pointerId, x: event.clientX, y: event.clientY }
        : null;
      allowRotation(!alone);
    };
    const onMove = (event: PointerEvent) => {
      if (event.pointerId !== origin?.id) return;
      const dx = Math.abs(event.clientX - origin.x);
      const dy = Math.abs(event.clientY - origin.y);
      if (Math.max(dx, dy) < TOUCH_DIRECTION_SLOP) return;
      origin = null;
      if (dx > dy) allowRotation(true);
    };
    const onEnd = (event: PointerEvent) => {
      if (!fingers.delete(event.pointerId)) return;
      origin = null;
      if (!fingers.size) allowRotation(true);
    };
    const options = { capture: true, passive: true };
    eventElement.addEventListener("pointerdown", onDown, options);
    eventElement.addEventListener("pointermove", onMove, options);
    eventElement.addEventListener("pointerup", onEnd, options);
    eventElement.addEventListener("pointercancel", onEnd, options);
    return () => {
      eventElement.removeEventListener("pointerdown", onDown, options);
      eventElement.removeEventListener("pointermove", onMove, options);
      eventElement.removeEventListener("pointerup", onEnd, options);
      eventElement.removeEventListener("pointercancel", onEnd, options);
      allowRotation(true);
    };
  }, [eventElement]);
  useEffect(() => {
    const direction = {
      Perspective: [8, 5.6, 10],
      Front: [0, 2.5, 13],
      Side: [13, 2.5, 0],
      Top: [0.01, 14, 0.01],
    };
    const fit = Math.max(1, 0.95 / (size.width / size.height));
    const scale = (isolated ? 0.78 : 0.85 + amount * 0.32) * fit;
    focus.current.set(0, isolated ? 2 : 1, 0);
    destination.current
      .set(...(direction[angle] as [number, number, number]))
      .multiplyScalar(scale)
      .add(focus.current);
    if (
      framedSize.current.width !== size.width ||
      framedSize.current.height !== size.height
    ) {
      framedSize.current = { width: size.width, height: size.height };
      snap.current = true;
    }
    moving.current = true;
    departure.current = null;
    setFlying(true);
    pendingZoom.current = 1;
    invalidate();
  }, [
    angle,
    amount,
    isolated,
    resetToken,
    size.width,
    size.height,
    invalidate,
  ]);
  useEffect(() => {
    const steps = zoomSteps - appliedZoom.current;
    appliedZoom.current = zoomSteps;
    const orbit = controls.current;
    if (!steps || !orbit) return;
    const factor = ZOOM_STEP ** steps;
    const withinLimits = (distance: number) =>
      MathUtils.clamp(distance, orbit.minDistance, orbit.maxDistance);
    if (moving.current) {
      // A preset is still being flown to: zoom that pose so the flight ends zoomed, and
      // depart again from where the camera is now so the change of course is not a jump.
      const offset = destination.current.clone().sub(focus.current);
      offset.setLength(withinLimits(offset.length() * factor));
      destination.current.copy(focus.current).add(offset);
      departure.current = null;
    } else {
      // Otherwise dolly from wherever the visitor left the camera, as the wheel does, so
      // the orbit they chose and any auto-rotation carry on undisturbed.
      const distance = orbit.getDistance();
      zoomFromRest.current = pendingZoom.current === 1;
      pendingZoom.current =
        withinLimits(distance * pendingZoom.current * factor) / distance;
    }
    invalidate();
  }, [zoomSteps, invalidate]);
  useEffect(() => {
    // Lets the verification suite wait for a view change to finish instead of guessing.
    gl.domElement.dataset.camera = flying ? "moving" : "settled";
  }, [flying, gl]);
  useFrame((_, delta) => {
    const orbit = controls.current;
    if (moving.current && orbit) {
      // The controls may still owe a turn: the tail of a drag, or of auto-rotation. Damping
      // pays that off a share per frame, so on a slow device the debt outlasts the flight
      // and carries the camera past the pose it was sent to. An undamped update applies and
      // clears whatever is owed, and the camera is put back before anything is drawn.
      held.current.copy(camera.position);
      orbit.enableDamping = false;
      orbit.update();
      orbit.enableDamping = !reducedMotion;
      camera.position.copy(held.current);
      departure.current ??= {
        at: performance.now(),
        position: camera.position.clone(),
        target: orbit.target.clone(),
      };
      const from = departure.current;
      const elapsed = (performance.now() - from.at) / 1000;
      const arrived =
        reducedMotion || snap.current || elapsed >= FLIGHT_SECONDS;
      const t = arrived ? 1 : 1 - Math.exp(-elapsed * 6);
      camera.position.lerpVectors(from.position, destination.current, t);
      orbit.target.lerpVectors(from.target, focus.current, t);
      orbit.update();
      if (arrived) {
        moving.current = false;
        snap.current = false;
        departure.current = null;
        setFlying(false);
        gl.domElement.dataset.arrivals = String(++arrivals.current);
      }
      invalidate();
    }
    if (pendingZoom.current !== 1 && orbit) {
      // Close a share of the remaining ratio each frame; the controls clamp the result.
      const seconds = zoomFromRest.current ? 1 / 60 : delta;
      zoomFromRest.current = false;
      const share = reducedMotion ? 1 : 1 - Math.exp(-seconds * 10);
      const factor = pendingZoom.current ** share;
      orbit.dollyIn(factor);
      pendingZoom.current /= factor;
      if (Math.abs(pendingZoom.current - 1) < 0.001) pendingZoom.current = 1;
      invalidate();
    }
    if (rotating && !reducedMotion) invalidate();
  });
  return (
    <OrbitControls
      ref={controls}
      makeDefault
      enablePan={false}
      enableDamping={!reducedMotion}
      dampingFactor={0.09}
      autoRotate={rotating && !reducedMotion && !flying}
      autoRotateSpeed={0.6}
      minDistance={4}
      maxDistance={35}
      maxPolarAngle={Math.PI / 2.02}
      onStart={() => {
        // The visitor has taken the camera: abandon the flight and keep what they do.
        moving.current = false;
        snap.current = false;
        departure.current = null;
        setFlying(false);
      }}
    />
  );
}

function Stage({ dark, amount }: { dark: boolean; amount: number }) {
  return (
    <>
      <color attach="background" args={[dark ? "#242b2a" : "#e6e6de"]} />
      <ambientLight intensity={0.4} />
      <directionalLight
        castShadow
        position={[-3, 8, 5]}
        intensity={2.4}
        color="#fff6e7"
        shadow-mapSize={[1024, 1024]}
        shadow-camera-left={-7}
        shadow-camera-right={7}
        shadow-camera-top={7}
        shadow-camera-bottom={-7}
        shadow-normalBias={0.04}
        shadow-bias={-0.0001}
      />
      <directionalLight
        position={[5, 4, -5]}
        intensity={dark ? 2 : 1}
        color="#dbe5f2"
      />
      <Environment resolution={128} frames={1}>
        <Lightformer
          intensity={2.5}
          position={[-5, 5, 3]}
          rotation={[0, Math.PI / 2, 0]}
          scale={[5, 8, 1]}
        />
        <Lightformer
          intensity={2}
          position={[5, 3, 2]}
          rotation={[0, -Math.PI / 2, 0]}
          scale={[4, 6, 1]}
        />
        <Lightformer
          intensity={3}
          position={[0, 7, 0]}
          rotation={[Math.PI / 2, 0, 0]}
          scale={[6, 6, 1]}
        />
      </Environment>
      <group position={[0, -amount * 2.2, 0]}>
        <mesh position={[0, -0.2, 0]} receiveShadow>
          <cylinderGeometry args={[3.8, 3.9, 0.4, 96]} />
          <meshStandardMaterial
            color={dark ? "#363e3b" : "#c9cdc2"}
            roughness={0.85}
          />
        </mesh>
        <mesh position={[0, -0.42, 0]}>
          <cylinderGeometry args={[3.65, 3.65, 0.06, 96]} />
          <meshStandardMaterial color="#92998b" />
        </mesh>
        <mesh
          receiveShadow
          rotation={[-Math.PI / 2, 0, 0]}
          position={[0, -0.46, 0]}
        >
          <planeGeometry args={[200, 200]} />
          <shadowMaterial transparent opacity={0.16} />
        </mesh>
      </group>
    </>
  );
}

export function ModelFallback({ exhibit }: { exhibit: Exhibit }) {
  return (
    <div className="model-fallback">
      <img src={`/asset-previews/${exhibit.id}.webp`} alt={exhibit.subtitle} />
      <p>
        3D is unavailable here. The component index, source notes, and resume
        are still accessible.
      </p>
    </div>
  );
}
class RenderBoundary extends Component<
  { children: ReactNode; exhibit: Exhibit; onError: () => void },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch() {
    this.props.onError();
  }
  render() {
    return this.state.failed ? (
      <ModelFallback exhibit={this.props.exhibit} />
    ) : (
      this.props.children
    );
  }
}

export default function ExhibitStudio(props: StudioProps) {
  const [lost, setLost] = useState(false);
  const [supported] = useState(() => {
    try {
      const context = document.createElement("canvas").getContext("webgl2");
      const ok = Boolean(context);
      context?.getExtension("WEBGL_lose_context")?.loseContext();
      return ok;
    } catch {
      return false;
    }
  });
  useEffect(() => {
    if (!supported || lost) props.onError();
  }, [supported, lost, props.onError]);
  if (!supported || lost) return <ModelFallback exhibit={props.exhibit} />;
  return (
    <RenderBoundary exhibit={props.exhibit} onError={props.onError}>
      <Canvas
        shadows
        frameloop="demand"
        dpr={[1, window.matchMedia("(max-width: 700px)").matches ? 1 : 1.5]}
        camera={{ position: [8, 7, 10], fov: 36 }}
        gl={{ antialias: true, alpha: false, powerPreference: "default" }}
        onCreated={({ gl }) => {
          gl.domElement.setAttribute(
            "aria-label",
            "Interactive 3D exhibit. Drag to orbit; use the zoom buttons below to zoom and the component index for keyboard selection.",
          );
          gl.domElement.addEventListener(
            "webglcontextlost",
            (event) => {
              event.preventDefault();
              // Renderer disposal also emits this event; it is not a failure of the next exhibit.
              if (gl.domElement.isConnected) setLost(true);
            },
            { once: true },
          );
        }}
      >
        <Stage dark={props.dark} amount={props.amount} />
        <Suspense fallback={null}>
          <ExhibitModel {...props} />
        </Suspense>
        <ViewRig {...props} />
      </Canvas>
    </RenderBoundary>
  );
}
