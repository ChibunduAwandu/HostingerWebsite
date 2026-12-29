import { createStore } from "../../world/store";

/**
 * The street, as numbers. Everything is measured in metres from the car, which sits at
 * the origin facing -Z: the road slides past it instead of the car moving through the
 * world. This file has no drawing in it, so the same state drives the 3D scene, the
 * read-outs and the bird's-eye view.
 */

export const CAR_X = 1.75;
export const CAR_FRONT = 2.35;
export const CRUISE = 11; // m/s, about 25 mph
export const KERB = 7.4;
/** The scenery repeats every PERIOD metres, in a window from AHEAD (in front) to BEHIND. */
export const PERIOD = 240;
export const AHEAD = -130;
export const BEHIND = 110;
/** How far the sensors reach, and how wide they look. */
export const RANGE = 52;
const LANE_HALF = 1.95;
const STOP_GAP = 3.4;

export type Walker = {
  alive: boolean;
  /** Track number shown beside the box. */
  id: number;
  x: number;
  z: number;
  vx: number;
  vz: number;
  /** Where in its stride the figure is. */
  gait: number;
  height: number;
  tone: number;
  crossing: boolean;
  /** Seconds left standing at the kerb before stepping out. */
  wait: number;
  /** 0..1: how firmly the tracker holds this person. */
  seen: number;
  confidence: number;
  /** True while the car is giving way to this person. */
  hazard: boolean;
  /** Recent ground positions, newest first: x, then z measured against the road. */
  trail: Float32Array;
  trailCount: number;
  trailClock: number;
};

export const TRAIL = 14;
export const WALKERS = 16;

const blank = (): Walker => ({
  alive: false,
  id: 0,
  x: 0,
  z: 0,
  vx: 0,
  vz: 0,
  gait: 0,
  height: 1,
  tone: 0,
  crossing: false,
  wait: 0,
  seen: 0,
  confidence: 0.9,
  hazard: false,
  trail: new Float32Array(TRAIL * 2),
  trailCount: 0,
  trailClock: 0,
});

export type DriveState = "cruising" | "yielding" | "stopped";

export const sim = {
  speed: CRUISE,
  /** Metres driven; the scenery is drawn at (its place + travelled), wrapped. */
  travelled: 0,
  braking: 0,
  state: "cruising" as DriveState,
  walkers: Array.from({ length: WALKERS }, blank),
  nextId: 1,
  tracked: 0,
  nearest: Infinity,
  /** Distance to the point where the car will stop for someone; Infinity when the road is clear. */
  stopAt: Infinity,
  ambientClock: 3.5,
  seed: 20260,
};

export const perception = createStore({
  /** Whether the visitor has the perception overlay switched on. */
  overlay: true,
  /** How many people the visitor has sent across; announced to screen readers. */
  sent: 0,
  state: "cruising" as DriveState,
});

function random() {
  // A small deterministic generator, so a given visit plays out the same way twice.
  sim.seed = (sim.seed * 1664525 + 1013904223) >>> 0;
  return sim.seed / 4294967296;
}

function spawn(): Walker | null {
  const walker = sim.walkers.find((w) => !w.alive);
  if (!walker) return null;
  walker.alive = true;
  walker.id = sim.nextId++;
  if (sim.nextId > 99) sim.nextId = 1;
  walker.gait = random() * 6.28;
  walker.height = 0.92 + random() * 0.16;
  walker.tone = Math.floor(random() * 5);
  walker.seen = 0;
  walker.hazard = false;
  walker.trailCount = 0;
  walker.trailClock = 0;
  walker.confidence = 0.9;
  walker.wait = 0;
  return walker;
}

function stroller(z: number) {
  const walker = spawn();
  if (!walker) return;
  const side = random() < 0.5 ? -1 : 1;
  walker.crossing = false;
  walker.x = side * (KERB + 1.2 + random() * 1.6);
  walker.z = z;
  walker.vx = 0;
  walker.vz = (random() < 0.5 ? -1 : 1) * (1.1 + random() * 0.45);
}

/**
 * Send someone across the road. `z` is how far ahead of the car they step out
 * (negative is ahead); it is kept far enough away that the car can always stop.
 */
export function sendAcross(
  z = -34,
  fromLeft = random() < 0.5,
  byVisitor = true,
) {
  const walker = spawn();
  if (!walker) return false;
  const reach = CAR_FRONT + STOP_GAP + (sim.speed * sim.speed) / (2 * 5.5) + 3;
  walker.crossing = true;
  walker.z = Math.min(-reach, Math.max(-64, z));
  walker.x = fromLeft ? -KERB - 0.3 : KERB + 0.3;
  walker.vx = (fromLeft ? 1 : -1) * (1.25 + random() * 0.35);
  walker.vz = 0;
  walker.wait = byVisitor ? 0.25 : 0.6;
  if (byVisitor) perception.set((s) => ({ sent: s.sent + 1 }));
  return true;
}

export function resetStreet() {
  sim.walkers.forEach((w) => (w.alive = false));
  sim.nextId = 1;
  sim.speed = CRUISE;
  sim.seed = 20260;
  for (let i = 0; i < 7; i++)
    stroller(AHEAD + 20 + (i / 7) * (BEHIND - AHEAD - 30));
  sim.ambientClock = 3.5;
}
resetStreet();

/**
 * Advance the street by `dt` seconds. `unprompted` is whether people may step out without
 * being asked; the opening shot is taken from the road in front of the car, where anyone
 * crossing would walk straight past the lens, so there they wait.
 */
export function step(dt: number, unprompted = true) {
  // 1. Who is the car giving way to?
  let stopAt = Infinity;
  for (const w of sim.walkers) {
    w.hazard = false;
    if (!w.alive || !w.crossing) continue;
    const ahead = -w.z - CAR_FRONT;
    if (ahead < 0.5 || ahead > 80) continue;
    const cleared =
      w.vx > 0 ? w.x > CAR_X + LANE_HALF + 0.4 : w.x < CAR_X - LANE_HALF - 0.4;
    if (cleared) continue;
    w.hazard = ahead < 46;
    stopAt = Math.min(stopAt, ahead - STOP_GAP);
  }
  sim.stopAt = stopAt;

  // 2. The fastest the car may go and still stop in time, at a comfortable rate.
  const allowed =
    stopAt === Infinity
      ? CRUISE
      : Math.sqrt(2 * 4.6 * Math.max(0, stopAt - 0.4));
  const target = Math.min(CRUISE, allowed);
  const before = sim.speed;
  if (target < sim.speed) sim.speed = Math.max(target, sim.speed - 8 * dt);
  else sim.speed = Math.min(target, sim.speed + 2.6 * dt);
  if (sim.speed < 0.05 && target < 0.3) sim.speed = 0;
  const decel = dt > 0 ? (before - sim.speed) / dt : 0;
  const wantBrake =
    decel > 0.6 || (sim.speed === 0 && stopAt !== Infinity) ? 1 : 0;
  sim.braking += (wantBrake - sim.braking) * Math.min(1, dt * 10);
  sim.travelled += sim.speed * dt;

  const state: DriveState =
    sim.speed === 0
      ? "stopped"
      : stopAt !== Infinity && target < CRUISE - 0.2
        ? "yielding"
        : "cruising";
  sim.state = state;
  perception.set({ state });

  // 3. People.
  let tracked = 0;
  let nearest = Infinity;
  for (const w of sim.walkers) {
    if (!w.alive) continue;
    let moving = Math.hypot(w.vx, w.vz);
    if (w.wait > 0) {
      w.wait -= dt;
      moving = 0;
    } else {
      w.x += w.vx * dt;
      w.z += w.vz * dt;
    }
    w.z += sim.speed * dt;
    w.gait += moving * dt * 4.4;

    if (w.crossing) {
      const done = w.vx > 0 ? w.x > KERB + 1.2 : w.x < -KERB - 1.2;
      if (done) {
        // Across: carry on along the pavement.
        w.crossing = false;
        w.vz = (random() < 0.5 ? -1 : 1) * Math.abs(w.vx);
        w.vx = 0;
      }
    }
    if (w.z > BEHIND) {
      if (w.crossing) w.alive = false;
      else {
        // Walked out of view behind the car: come back in from the far end.
        w.z = AHEAD + random() * 20;
        w.id = sim.nextId++;
        if (sim.nextId > 99) sim.nextId = 1;
        w.trailCount = 0;
        w.seen = 0;
      }
      continue;
    }
    if (w.z < AHEAD - 5) w.z = AHEAD;

    const distance = Math.hypot(w.x - CAR_X, w.z + CAR_FRONT);
    const inView =
      w.z < -CAR_FRONT + 1 &&
      w.z > -RANGE &&
      Math.abs(w.x - CAR_X) < -w.z * 0.75 + 6;
    w.seen += ((inView ? 1 : 0) - w.seen) * Math.min(1, dt * (inView ? 5 : 3));
    w.confidence = Math.max(
      0.52,
      0.985 - distance * 0.0042 + Math.sin(w.gait * 0.35 + w.id) * 0.012,
    );
    if (w.seen > 0.5) {
      tracked++;
      nearest = Math.min(nearest, distance);
    }

    w.trailClock -= dt;
    if (w.trailClock <= 0 && w.seen > 0.3 && moving > 0) {
      w.trailClock = 0.3;
      w.trail.copyWithin(2, 0, (TRAIL - 1) * 2);
      w.trail[0] = w.x;
      w.trail[1] = w.z - sim.travelled;
      w.trailCount = Math.min(TRAIL, w.trailCount + 1);
    }
  }
  sim.tracked = tracked;
  sim.nearest = nearest;

  // 4. Now and then someone crosses without being asked.
  sim.ambientClock -= dt;
  if (sim.ambientClock <= 0 && unprompted) {
    sim.ambientClock = 9 + random() * 8;
    const busy = sim.walkers.some((w) => w.alive && w.crossing);
    if (!busy && sim.speed > 6)
      sendAcross(-58 - random() * 8, random() < 0.6, false);
  }
}

/** Place a piece of scenery: its home position plus the distance driven, wrapped into view. */
export const along = (home: number) =>
  ((((home + sim.travelled - AHEAD) % PERIOD) + PERIOD) % PERIOD) + AHEAD;
