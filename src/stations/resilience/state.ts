import { world } from "../../world/quality";
import { createStore } from "../../world/store";

/**
 * The server hall, as numbers. 48 servers stand for the "40+" of the résumé. Each one is
 * either leaking a credential, fixed, or knocked out of line by hand; any of them can also
 * be switched off, in which case the requests it was handling go to its neighbours.
 *
 * A run of the fix sweeps across the hall and leaves every server correct. Running it again
 * changes nothing, which is what idempotent means.
 */
export const COLS = 8;
export const ROWS = 6;
export const COUNT = COLS * ROWS;
export const EXPOSED = 0;
export const SECURED = 1;
export const DRIFTED = 2;
export const PULSES = 90;
/** Seconds a server stays off before it restarts. */
const OUTAGE = 8;
/** At most this many servers can be off at once: the hall keeps enough capacity to serve. */
const MAX_DOWN = 16;

/** Where the hall stands in the world and how its servers are spaced. */
export const HALL = {
  x: -20,
  z: -322,
  colGap: 2.7,
  rowGap: 4.8,
  width: 1.9,
  height: 2.6,
  depth: 1.25,
};
/** The balancer hangs over the hall; every request starts there. */
export const HUB = { x: HALL.x, y: 12.5, z: HALL.z + 1.5 };

export const column = (index: number) => index % COLS;
export const row = (index: number) => Math.floor(index / COLS);
export const serverX = (index: number) =>
  HALL.x + (column(index) - (COLS - 1) / 2) * HALL.colGap;
/** Row 0 is the front row, nearest the camera. */
export const serverZ = (index: number) =>
  HALL.z + ((ROWS - 1) / 2 - row(index)) * HALL.rowGap;
export const sweepX = (sweep: number) =>
  HALL.x + (sweep - (COLS - 1) / 2) * HALL.colGap;

export const hall = {
  state: new Uint8Array(COUNT),
  /** Eased towards the state, so colours change smoothly. */
  secured: new Float32Array(COUNT),
  drifted: new Float32Array(COUNT),
  flash: new Float32Array(COUNT),
  /** Seconds until a switched-off server is back; 0 while it is serving. */
  down: new Float32Array(COUNT),
  dark: new Float32Array(COUNT),
  /** Requests each server is taking, as a multiple of its usual share. */
  load: new Float32Array(COUNT).fill(1),
  /** Column the fix has reached while a run is in progress; below -1 when idle. */
  sweep: -9,
  hover: -1,
  changed: 0,
  unchanged: 0,
  rerouted: 0,
  nextOutage: 9,
};

/** Requests in flight: each one travels from the balancer to a server. */
export const pulses = {
  to: new Int16Array(PULSES),
  /** Where it was heading before it was sent elsewhere; -1 if it never was. */
  from: new Int16Array(PULSES).fill(-1),
  u: new Float32Array(PULSES),
  speed: new Float32Array(PULSES),
  swerve: new Float32Array(PULSES).fill(1),
};

export const resilience = createStore({
  running: false,
  runs: 0,
  secured: 0,
  drifted: 0,
  down: 0,
  /** What the last run did; -1 before any run. */
  changed: -1,
  unchanged: -1,
  /** How many servers the visitor has switched off so far. */
  switched: 0,
});

function count() {
  let secured = 0;
  let drifted = 0;
  let down = 0;
  for (let i = 0; i < COUNT; i++) {
    if (hall.state[i] === SECURED) secured++;
    if (hall.state[i] === DRIFTED) drifted++;
    if (hall.down[i] > 0) down++;
  }
  resilience.set({ secured, drifted, down });
}

/** The nearest server that is switched on, measured in rows and columns. */
function standIn(index: number) {
  let best = -1;
  let bestDistance = Infinity;
  for (let i = 0; i < COUNT; i++) {
    if (hall.down[i] > 0) continue;
    const d =
      Math.abs(column(i) - column(index)) +
      Math.abs(row(i) - row(index)) +
      Math.random() * 0.9;
    if (d < bestDistance) {
      bestDistance = d;
      best = i;
    }
  }
  return best < 0 ? index : best;
}

function launch(k: number, spread = false) {
  let to = Math.floor(Math.random() * COUNT);
  pulses.from[k] = -1;
  pulses.swerve[k] = 1;
  if (hall.down[to] > 0) {
    to = standIn(to);
    hall.rerouted++;
  }
  pulses.to[k] = to;
  pulses.u[k] = spread ? Math.random() : 0;
  pulses.speed[k] = 0.5 + Math.random() * 0.3;
}
for (let k = 0; k < PULSES; k++) launch(k, true);

/** Switch a server off. Requests on their way to it turn towards the nearest one still on. */
export function fail(index: number) {
  if (index < 0 || index >= COUNT || hall.down[index] > 0) return false;
  if (resilience.get().down >= MAX_DOWN) return false;
  hall.down[index] = OUTAGE;
  hall.flash[index] = 1;
  for (let k = 0; k < PULSES; k++) {
    if (pulses.to[k] !== index) continue;
    pulses.from[k] = index;
    pulses.to[k] = standIn(index);
    pulses.swerve[k] = 0;
    hall.rerouted++;
  }
  count();
  return true;
}

export function failOne() {
  const on: number[] = [];
  for (let i = 0; i < COUNT; i++) if (hall.down[i] <= 0) on.push(i);
  return on.length ? fail(on[Math.floor(Math.random() * on.length)]) : false;
}

/** The visitor switches a server off: a chosen one, or any one that is on. */
export function switchOff(index?: number) {
  const done = index === undefined ? failOne() : fail(index);
  if (done) resilience.set((s) => ({ switched: s.switched + 1 }));
  return done;
}

function apply(index: number) {
  if (hall.state[index] === SECURED) hall.unchanged++;
  else {
    hall.state[index] = SECURED;
    hall.changed++;
    hall.flash[index] = 1;
  }
}

function finish() {
  hall.sweep = -9;
  count();
  resilience.set((s) => ({
    running: false,
    runs: s.runs + 1,
    changed: hall.changed,
    unchanged: hall.unchanged,
  }));
}

/** Start a run of the fix across the whole hall. */
export function runFix() {
  if (resilience.get().running) return;
  hall.changed = 0;
  hall.unchanged = 0;
  if (!world.get().motion) {
    // No animation: apply it everywhere at once.
    for (let i = 0; i < COUNT; i++) apply(i);
    finish();
    return;
  }
  hall.sweep = -0.9;
  resilience.set({ running: true });
}

/** Change a fixed server's configuration by hand, as an operator might. */
function drift(index: number) {
  if (hall.state[index] !== SECURED) return false;
  hall.state[index] = DRIFTED;
  hall.flash[index] = 0.7;
  return true;
}

/** Knock a few fixed servers out of line. */
export function driftSome(howMany = 4) {
  if (resilience.get().running) return 0;
  const fixed: number[] = [];
  for (let i = 0; i < COUNT; i++) if (hall.state[i] === SECURED) fixed.push(i);
  let done = 0;
  for (let k = 0; k < howMany && fixed.length; k++) {
    const pick = Math.floor(Math.random() * fixed.length);
    if (drift(fixed.splice(pick, 1)[0])) done++;
  }
  count();
  return done;
}

/** With motion paused nothing animates, so show every server as it now is. */
export function settleHall() {
  for (let i = 0; i < COUNT; i++) {
    hall.secured[i] = hall.state[i] === SECURED ? 1 : 0;
    hall.drifted[i] = hall.state[i] === DRIFTED ? 1 : 0;
    hall.dark[i] = hall.down[i] > 0 ? 1 : 0;
    hall.flash[i] = 0;
  }
}

export function stepHall(dt: number) {
  // The fix, column by column.
  if (resilience.get().running) {
    const before = hall.sweep;
    hall.sweep += dt * 3.1;
    for (let i = 0; i < COUNT; i++) {
      const c = column(i);
      if (before < c && hall.sweep >= c) apply(i);
    }
    if (hall.sweep >= COLS - 0.1) finish();
    else count();
  }

  // Servers fail on their own now and then, and come back.
  hall.nextOutage -= dt;
  if (hall.nextOutage <= 0) {
    hall.nextOutage = 12 + Math.random() * 9;
    if (resilience.get().down === 0) failOne();
  }
  let returned = false;
  for (let i = 0; i < COUNT; i++) {
    if (hall.down[i] <= 0) continue;
    hall.down[i] = Math.max(0, hall.down[i] - dt);
    if (hall.down[i] === 0) {
      hall.flash[i] = 0.5;
      returned = true;
    }
  }
  if (returned) count();

  // Requests in flight.
  const decay = Math.exp(-dt / 2.2);
  for (let i = 0; i < COUNT; i++) hall.load[i] *= decay;
  // One arrival adds this much, so a server taking its usual share settles at 1.
  const arrival = COUNT / (PULSES * 0.65 * 2.2);
  for (let k = 0; k < PULSES; k++) {
    pulses.u[k] += pulses.speed[k] * dt;
    pulses.swerve[k] = Math.min(1, pulses.swerve[k] + dt * 2.4);
    if (pulses.u[k] < 1) continue;
    hall.load[pulses.to[k]] += arrival;
    launch(k);
  }

  const ease = Math.min(1, dt * 7);
  for (let i = 0; i < COUNT; i++) {
    hall.secured[i] +=
      ((hall.state[i] === SECURED ? 1 : 0) - hall.secured[i]) * ease;
    hall.drifted[i] +=
      ((hall.state[i] === DRIFTED ? 1 : 0) - hall.drifted[i]) * ease;
    hall.dark[i] += ((hall.down[i] > 0 ? 1 : 0) - hall.dark[i]) * ease;
    hall.flash[i] = Math.max(0, hall.flash[i] - dt * 1.7);
  }
}
