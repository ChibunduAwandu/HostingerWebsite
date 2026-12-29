import { createStore } from "../../world/store";

/**
 * The gateway, as numbers. Two doors lead to one workflow: support applications come in
 * over REST, an AI agent comes in over MCP through tools generated from the API's OpenAPI
 * description, and both are answered by the same shared case workflow. It stands on four
 * services whose identity configuration moves from old to new, one at a time.
 *
 * Everything here is a picture of the shape of the work, not of Apple's systems.
 */
export const TOOLS = 8;
export const TRIPS = 14;
/** The workflow stands on four services. */
export const SERVICE_COUNT = 4;
/** Route 0-2 are the applications, route 3 is the agent. */
export const AGENT_ROUTE = 3;

export type Trip = {
  alive: boolean;
  route: number;
  /** 0 on the way in, 1 inside the workflow, 2 on the way back. */
  phase: 0 | 1 | 2;
  u: number;
  wait: number;
  /** Sent by the visitor: drawn larger and followed by a caption. */
  tracked: boolean;
};

export const gateway = {
  trips: Array.from({ length: TRIPS }, (): Trip => ({
    alive: false,
    route: 0,
    phase: 0,
    u: 0,
    wait: 0,
    tracked: false,
  })),
  /** Glow left behind by something that just happened, each fading to 0. */
  source: [0, 0, 0, 0],
  gate: [0, 0],
  core: 0,
  /** Which of the workflow's three steps is lit, as a moving position 0-3; below 0 when idle. */
  stage: -1,
  /** How many of the agent's tools exist, 0-TOOLS, eased. */
  tools: 0,
  /** Each service's identity: 0 old, 1 new, eased; `swap` flashes while it changes. */
  identity: [0, 0, 0, 0],
  swap: [0, 0, 0, 0],
  nextApp: 1.2,
  nextAgent: 3.4,
  hover: -1,
};

export const platform = createStore({
  rest: 0,
  mcp: 0,
  /** Of those, the ones the visitor sent: what is announced to screen readers. */
  yoursRest: 0,
  yoursMcp: 0,
  migrated: 0,
  /** The agent's tools have been generated from the API description. */
  tools: false,
});

/** Start a request. `route` picks the application; leave it out for a random one. */
export function send(kind: "app" | "agent", route?: number, tracked = true) {
  const trip = gateway.trips.find((t) => !t.alive);
  if (!trip) return false;
  if (kind === "agent" && !platform.get().tools) platform.set({ tools: true });
  trip.alive = true;
  trip.route =
    kind === "agent" ? AGENT_ROUTE : (route ?? Math.floor(Math.random() * 3));
  trip.phase = 0;
  trip.u = 0;
  trip.tracked = tracked;
  gateway.source[trip.route] = 1;
  return true;
}

/** Move the next service over to the new identity configuration; after the fourth, start over. */
export function migrateNext(index?: number) {
  const { migrated } = platform.get();
  if (migrated >= SERVICE_COUNT) {
    platform.set({ migrated: 0 });
    gateway.swap.fill(0.6);
    return;
  }
  if (index !== undefined && index !== migrated) return;
  gateway.swap[migrated] = 1;
  platform.set({ migrated: migrated + 1 });
}

export function generateTools() {
  gateway.tools = 0;
  platform.set({ tools: true });
}

export function settleGateway() {
  const { migrated, tools } = platform.get();
  for (let i = 0; i < SERVICE_COUNT; i++) {
    gateway.identity[i] = i < migrated ? 1 : 0;
    gateway.swap[i] = 0;
  }
  gateway.tools = tools ? TOOLS : 0;
}
