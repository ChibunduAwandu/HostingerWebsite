import { useFrame, useThree } from "@react-three/fiber";
import { useMemo } from "react";
import { PerspectiveCamera, Vector3 } from "three";
import { frame, world } from "./quality";
import { clamp01, damp, lerp, smooth } from "./scroll";

type V3 = [number, number, number];
type Shot = {
  /** Chapter position at which the camera is exactly here. */
  t: number;
  p: V3;
  look: V3;
  fov?: number;
  /** How the camera gets here from the previous shot: a flight eases in and out, a drift is steady. */
  via?: "flight" | "drift";
  /** Bends a flight: the camera passes near this point on the way. */
  bend?: V3;
  /** On an upright screen the camera stands this many times further back, so the subject still fits across. */
  back?: number;
};

/**
 * The journey. Stations sit along -Z; within a station the camera drifts slowly so
 * there is time to play, and between stations it lifts into the fog and comes down.
 */
export const SHOTS: Shot[] = [
  // Arrival: low, in front of the car, its headlights coming at us.
  { t: 0, p: [-3.4, 0.95, -10.4], look: [2.6, -0.75, 0], fov: 36 },
  // Swing round the car's left side…
  { t: 0.5, p: [-8.5, 2.6, 0.5], look: [1.2, 0.9, -4], fov: 38, via: "drift" },
  // …and settle behind it: what the car sees.
  {
    t: 1.02,
    p: [1.75, 3.7, 11.5],
    look: [1.2, 1.0, -16],
    fov: 44,
    via: "flight",
    bend: [-7.5, 4.4, 10],
  },
  {
    t: 1.82,
    p: [2.6, 4.3, 12.4],
    look: [0.6, 1.0, -18],
    fov: 44,
    via: "drift",
  },
  // Lift off the street and fly on down the road to the gateway.
  {
    t: 2.12,
    p: [1.5, 14.5, -163],
    look: [0.5, 2.6, -196],
    fov: 42,
    via: "flight",
    bend: [2.2, 27, -72],
    back: 1.5,
  },
  {
    t: 2.5,
    p: [-7.5, 13, -173],
    look: [1, 2.2, -196],
    fov: 42,
    via: "drift",
    back: 1.7,
  },
  {
    t: 2.84,
    p: [-11.5, 10.5, -177],
    look: [1.6, 2.4, -196],
    fov: 42,
    via: "drift",
    back: 1.7,
  },
  // On to the server hall.
  {
    t: 3.12,
    p: [-9, 15.5, -282],
    look: [-22.6, 3.2, -321],
    fov: 44,
    via: "flight",
    bend: [-6, 34, -232],
    back: 1.6,
  },
  {
    t: 3.84,
    p: [-30, 12.5, -284],
    look: [-22.8, 3.4, -321],
    fov: 44,
    via: "drift",
    back: 1.6,
  },
  // And out over the market, then down its street: scrolling here moves through the match.
  {
    t: 4.12,
    p: [-3, 15.5, -430],
    look: [0.3, 1.5, -478],
    fov: 44,
    via: "flight",
    bend: [-30, 40, -372],
    back: 1.2,
  },
  {
    t: 4.84,
    p: [3, 11, -474],
    look: [-0.2, 2, -520],
    fov: 44,
    via: "drift",
    back: 1.2,
  },
  // First light, at the far end of the street.
  { t: 5, p: [0, 6, -548], look: [0, 10, -680], fov: 40, via: "flight" },
];

const a = new Vector3();
const b = new Vector3();
const c = new Vector3();
const d = new Vector3();

/** Where a shot's camera stands: its own place, or further back along its line of sight on an upright screen. */
function stand(shot: Shot, upright: boolean, out: Vector3) {
  out.fromArray(shot.p);
  if (!upright || !shot.back) return out;
  d.fromArray(shot.look);
  return out.sub(d).multiplyScalar(shot.back).add(d);
}

function along(
  shot: Shot,
  prev: Shot,
  u: number,
  upright: boolean,
  out: Vector3,
) {
  stand(prev, upright, a);
  stand(shot, upright, b);
  if (!shot.bend) return out.lerpVectors(a, b, u);
  // Quadratic Bézier through the bend.
  c.fromArray(shot.bend);
  const k = 1 - u;
  return out
    .set(0, 0, 0)
    .addScaledVector(a, k * k)
    .addScaledVector(c, 2 * k * u)
    .addScaledVector(b, u * u);
}

/** Camera position, target and field of view at chapter position `t`. */
export function poseAt(
  t: number,
  upright: boolean,
  position: Vector3,
  target: Vector3,
) {
  let i = 1;
  while (i < SHOTS.length - 1 && SHOTS[i].t < t) i++;
  const shot = SHOTS[i];
  const prev = SHOTS[i - 1];
  const raw = (t - prev.t) / (shot.t - prev.t);
  const u = shot.via === "flight" ? smooth(raw) : Math.min(1, Math.max(0, raw));
  along(shot, prev, u, upright, position);
  a.fromArray(prev.look);
  b.fromArray(shot.look);
  target.lerpVectors(a, b, u);
  return lerp(prev.fov ?? 42, shot.fov ?? 42, u);
}

/** Where the camera rests in each chapter when motion is reduced: no flights, only cuts. */
const REST = [0, 1.4, 2.5, 3.5, 4.5, 5];

const position = new Vector3();
const target = new Vector3();
const right = new Vector3();
const up = new Vector3(0, 1, 0);
const forward = new Vector3();

export function CameraRig() {
  const camera = useThree((s) => s.camera) as PerspectiveCamera;
  const size = useThree((s) => s.size);
  const pointer = useMemo(() => ({ x: 0, y: 0 }), []);
  const shift = useMemo(() => ({ x: 0, y: 0, w: 0, h: 0 }), []);

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.1);
    const motion = world.get().motion;
    frame.t = motion
      ? damp(frame.t, frame.target, 4.2, dt)
      : REST[Math.min(REST.length - 1, Math.floor(frame.target + 0.08))];
    if (Math.abs(frame.t - frame.target) < 0.0004) frame.t = frame.target;

    // The layout changes at an aspect ratio of 6:5, and so does the camera.
    const aspect = size.width / size.height;
    const upright = aspect < 1.2;
    let fov = poseAt(frame.t, upright, position, target);
    // A tall, narrow screen needs a wider lens to keep the same subject in frame.
    if (upright) fov = Math.min(74, fov * (1 + (1.2 - aspect) * 0.75));

    // The pointer leans the camera a little, so the scene has depth even at rest.
    pointer.x = damp(pointer.x, motion ? frame.px : 0, 2.6, dt);
    pointer.y = damp(pointer.y, motion ? frame.py : 0, 2.6, dt);
    forward.subVectors(target, position).normalize();
    right.crossVectors(forward, up).normalize();
    position.addScaledVector(right, pointer.x * 0.75);
    position.y += pointer.y * -0.35;

    camera.position.copy(position);
    camera.lookAt(target);
    // Shift the picture, not the camera. On a wide screen the subject sits right of the text
    // (further right where the text takes more of the width). On an upright one the words are in
    // a sheet over the lower half, so the subject rides high; the first and last views carry
    // less text and need less lift. The switch matches the layout's own (aspect ratio 6:5).
    const shiftX = upright
      ? 0
      : Math.round(
          size.width * (0.13 + 0.05 * clamp01((1280 - size.width) / 400)),
        );
    const lift =
      0.14 +
      0.1 *
        smooth((frame.t - 0.55) / 0.45) *
        (1 - smooth((frame.t - 4.86) / 0.14));
    const shiftY = upright ? Math.round(size.height * lift) : 0;
    if (
      shift.x !== shiftX ||
      shift.y !== shiftY ||
      shift.w !== size.width ||
      shift.h !== size.height
    ) {
      shift.x = shiftX;
      shift.y = shiftY;
      shift.w = size.width;
      shift.h = size.height;
      camera.setViewOffset(
        size.width,
        size.height,
        -shiftX,
        shiftY,
        size.width,
        size.height,
      );
    }
    if (Math.abs(camera.fov - fov) > 0.01) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
  }, -10);

  return null;
}
