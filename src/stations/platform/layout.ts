// Where the gateway's parts stand, the paths requests take between them, and the step that
// moves everything along. Kept apart from the state so the page's words and buttons do not
// have to wait for the 3D library.
import { CatmullRomCurve3, Vector3 } from "three";
import {
  AGENT_ROUTE,
  gateway,
  platform,
  send,
  SERVICE_COUNT,
  TOOLS,
} from "./state";

/** The gateway stands straight down the road from the street, beyond where it ends. */
export const SITE = { x: 1.5, z: -196 };
const at = (x: number, y: number, z: number) =>
  new Vector3(SITE.x + x, y, SITE.z + z);

export const CORE = at(0, 4, 0);
export const APPS = [at(-5.9, 0, 5.2), at(-4.6, 0, 6.6), at(-4.3, 0, 4.6)];
export const APP_HEIGHTS = [3, 2.3, 3.6];
export const AGENT = at(5.4, 3.4, 5);
export const REST_GATE = at(-2.9, 2.6, 3);
export const MCP_GATE = at(2.9, 2.6, 3);
export const GATE_RADIUS = 1.4;
/** The API description hangs over the agent's door: its tools are made from it. */
export const SPEC = at(2.9, 6.5, 3);
/** Half the width of the workflow's frame, which stands on four legs: the four services. */
export const HALF = 1.6;
export const SERVICES = [
  at(-HALF, 0, HALF),
  at(HALF, 0, HALF),
  at(HALF, 0, -HALF),
  at(-HALF, 0, -HALF),
];
export const SERVICE_HEIGHT = 4 - HALF;

const through = (from: Vector3, gate: Vector3) =>
  new CatmullRomCurve3(
    [
      from,
      new Vector3((from.x + gate.x) / 2, gate.y + 0.9, (from.z + gate.z) / 2),
      gate,
      new Vector3(
        gate.x * 0.45 + CORE.x * 0.55,
        CORE.y - 0.5,
        gate.z * 0.45 + CORE.z * 0.55,
      ),
      CORE,
    ],
    false,
    "catmullrom",
    0.4,
  );

export const ROUTES = [
  ...APPS.map((app, i) =>
    through(new Vector3(app.x, APP_HEIGHTS[i] + 0.2, app.z), REST_GATE),
  ),
  through(AGENT, MCP_GATE),
];
/** How far along each route its gate sits, 0-1. */
export const GATE_AT = ROUTES.map((route, i) => {
  const gate = i === AGENT_ROUTE ? MCP_GATE : REST_GATE;
  let best = 0;
  let distance = Infinity;
  for (let k = 0; k <= 60; k++) {
    const d = route.getPointAt(k / 60).distanceTo(gate);
    if (d < distance) {
      distance = d;
      best = k / 60;
    }
  }
  return best;
});

export function stepGateway(dt: number, arrived: boolean) {
  const g = gateway;
  const { migrated, tools } = platform.get();
  // The tools are generated the first time the visitor arrives.
  if (arrived && !tools) platform.set({ tools: true });
  g.tools = tools ? Math.min(TOOLS, g.tools + dt * 3.2) : 0;

  // Background traffic, so the place is never still.
  g.nextApp -= dt;
  if (g.nextApp <= 0) {
    g.nextApp = 1.1 + Math.random() * 1.3;
    send("app", undefined, false);
  }
  g.nextAgent -= dt;
  if (g.nextAgent <= 0) {
    g.nextAgent = 2.4 + Math.random() * 2;
    if (g.tools >= TOOLS) send("agent", undefined, false);
  }

  for (const trip of g.trips) {
    if (!trip.alive) continue;
    const length = ROUTES[trip.route].getLength();
    const step = (dt * (trip.tracked ? 9 : 11)) / length;
    const gate = trip.route === AGENT_ROUTE ? 1 : 0;
    if (trip.phase === 0) {
      const before = trip.u;
      trip.u += step;
      if (before < GATE_AT[trip.route] && trip.u >= GATE_AT[trip.route])
        g.gate[gate] = 1;
      if (trip.u >= 1) {
        trip.u = 1;
        trip.phase = 1;
        trip.wait = 0.75;
        g.core = 1;
        g.stage = 0;
      }
    } else if (trip.phase === 1) {
      trip.wait -= dt;
      if (trip.wait <= 0) trip.phase = 2;
    } else {
      const before = trip.u;
      trip.u -= step;
      if (before > GATE_AT[trip.route] && trip.u <= GATE_AT[trip.route])
        g.gate[gate] = 0.7;
      if (trip.u <= 0) {
        trip.alive = false;
        g.source[trip.route] = 1;
        const mine = trip.tracked ? 1 : 0;
        if (trip.route === AGENT_ROUTE)
          platform.set((s) => ({
            mcp: s.mcp + 1,
            yoursMcp: s.yoursMcp + mine,
          }));
        else
          platform.set((s) => ({
            rest: s.rest + 1,
            yoursRest: s.yoursRest + mine,
          }));
      }
    }
  }

  const fade = dt * 1.9;
  for (let i = 0; i < 4; i++) g.source[i] = Math.max(0, g.source[i] - fade);
  for (let i = 0; i < 2; i++) g.gate[i] = Math.max(0, g.gate[i] - fade);
  g.core = Math.max(0, g.core - dt * 1.3);
  if (g.stage >= 0) {
    g.stage += dt * 4.2;
    if (g.stage > 3.4) g.stage = -1;
  }
  const ease = Math.min(1, dt * 3.5);
  for (let i = 0; i < SERVICE_COUNT; i++) {
    g.identity[i] += ((i < migrated ? 1 : 0) - g.identity[i]) * ease;
    g.swap[i] = Math.max(0, g.swap[i] - dt * 0.9);
  }
}
