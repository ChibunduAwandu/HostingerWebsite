import { useFrame } from "@react-three/fiber";
import { Suspense, useRef } from "react";
import { Group } from "three";
import { frame, world } from "../../world/quality";
import { clamp01, smooth } from "../../world/scroll";
import { Car } from "./Car";
import { Overlay } from "./Overlay";
import { People } from "./People";
import { CAR_X, KERB, sendAcross, step } from "./sim";
import { Street } from "./Street";

/** The borrowed lights fade out as the camera leaves, before the next station takes them. */
const light = () => clamp01((1.95 - frame.t) / 0.1);
/** The overlay draws itself in as the camera comes round behind the car. */
const overlay = () =>
  smooth((frame.t - 0.66) / 0.3) * clamp01((1.92 - frame.t) / 0.08);
/** The road can be clicked while the camera is settled behind the car. */
const playable = () => frame.t > 0.9 && frame.t < 1.86 && !frame.overUi;

/** Station one: a night street, a car that drives itself, and the people it must not hit. */
export function PerceptionScene() {
  const group = useRef<Group>(null);

  useFrame((_, delta) => {
    const near = frame.t < 2.1;
    if (group.current) group.current.visible = near;
    // People step out by themselves once the camera is coming round behind the car.
    if (near && world.get().motion) step(Math.min(delta, 0.05), frame.t > 0.6);
  }, -5);

  return (
    <group ref={group}>
      <Street light={light} />
      <Suspense fallback={null}>
        <Car light={light} />
      </Suspense>
      <People />
      <Overlay strength={overlay} />
      <mesh
        position={[0, 0.05, -41]}
        rotation-x={-Math.PI / 2}
        onPointerMove={() =>
          world.set({
            hint: !playable()
              ? null
              : world.get().motion
                ? "Click to send someone across"
                : "Motion is paused",
          })
        }
        onPointerOut={() => world.set({ hint: null })}
        onClick={(event) => {
          if (!playable()) return;
          event.stopPropagation();
          sendAcross(event.point.z, event.point.x < CAR_X);
        }}
      >
        <planeGeometry args={[KERB * 2 + 5, 48]} />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} />
      </mesh>
    </group>
  );
}
