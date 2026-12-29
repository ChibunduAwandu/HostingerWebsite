import {
  alertRanges,
  fetchReport,
  inclusionProof,
  inspect,
  leafHash,
  ReportError,
  tamper,
  verifyInclusion,
  type Alert,
  type Inspection,
  type Severity,
} from "../../vigil/report";
import { mulberry } from "../../world/random";
import { world } from "../../world/quality";
import { createStore } from "../../world/store";

/**
 * The market, as numbers. A whole match is laid out as a street running away from the visitor:
 * time goes down the street, bids stand on the left and asks on the right, and each alert in
 * Vigil's published example report is a marker standing where it happened.
 *
 * The alerts, their times and the proof are real: they are read from the report itself and the
 * proof is checked in the browser. The skyline is an illustration of an order book's depth, not
 * the recorded book (the report does not carry it).
 */
export const CITY = {
  x: 0,
  start: -452,
  rows: 45,
  pitch: 2,
  levels: 8,
  step: 1.15,
  street: 3.1,
};
export const LENGTH = CITY.rows * CITY.pitch;
export const END = CITY.start - LENGTH;
export const HALF_WIDTH = CITY.street + 0.6 + CITY.levels * CITY.step;
/** How long the sweep takes to cross the match, in seconds. */
const SWEEP = 9;

export const RANKS: Severity[] = ["LOW", "MEDIUM", "HIGH", "CRITICAL"];
const rank = (severity: Severity) => Math.max(0, RANKS.indexOf(severity));
const TALL = [1.1, 1.9, 2.9, 4.4];

export type Tower = {
  x: number;
  z: number;
  tall: number;
  side: -1 | 1;
  row: number;
  seed: number;
};
export type Marker = {
  x: number;
  z: number;
  tall: number;
  time: number;
  rank: number;
};

/** An order book's depth, interval by interval: every level stands on the ones nearer the spread. */
export function skyline(): Tower[] {
  const random = mulberry(11);
  const towers: Tower[] = [];
  const depth = [0.5, 0.5];
  for (let row = 0; row < CITY.rows; row++)
    for (const side of [-1, 1] as const) {
      const s = side < 0 ? 0 : 1;
      depth[s] = Math.min(
        1,
        Math.max(0.12, depth[s] + (random() - 0.5) * 0.36),
      );
      for (let level = 0; level < CITY.levels; level++)
        towers.push({
          x: CITY.x + side * (CITY.street + 0.6 + level * CITY.step),
          z: CITY.start - (row + 0.5) * CITY.pitch,
          tall:
            0.3 +
            Math.pow(level + 1, 1.4) * (0.24 + depth[s] * 0.34) +
            random() * (0.2 + level * 0.16),
          side,
          row,
          seed: random(),
        });
    }
  return towers;
}

export const city = {
  duration: 900,
  /** Match seconds the sweep has reached: below zero before the first replay, past the end after it. */
  sweep: -1,
  started: false,
  markers: [] as Marker[],
  /** Alert indices in the order they happened, and how far along that order the sweep has got. */
  order: [] as number[],
  next: 0,
  hover: -1,
  /** The proof being drawn: hashes folded in so far, how many there are, and whether it held. */
  folded: 0,
  hashes: 0,
  held: false,
  data: null as Inspection | null,
};

export const market = createStore({
  status: "idle" as "idle" | "loading" | "ready" | "error",
  error: "",
  replaying: false,
  found: 0,
  flagged: 0,
  selected: -1,
  tampered: false,
  proof: "idle" as "idle" | "running" | "holds" | "fails",
  hashes: 0,
});

let raw: Uint8Array | null = null;
const flagged = new Set<string>();

export const zOf = (time: number) =>
  CITY.start -
  (Math.min(Math.max(time, 0), city.duration) / city.duration) * LENGTH;
export const clock = (seconds: number) => {
  // To the nearest second, so a match of 899.998 s reads 15:00.
  const s = Math.round(Math.max(0, Math.min(city.duration, seconds)));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};
export const alertAt = (index: number): Alert | null =>
  city.data?.report.alerts[index] ?? null;

const unhex = (text: string) =>
  Uint8Array.from(text.match(/../g) ?? [], (pair) => Number.parseInt(pair, 16));

/** Fetch the report, check it, and stand a marker where each alert happened. */
export async function loadMarket() {
  if (market.get().status !== "idle") return;
  market.set({ status: "loading" });
  try {
    raw = await fetchReport();
    const data = await inspect(raw);
    const { alerts, match } = data.report;
    city.duration = match.duration_seconds;
    // One lane of the street for each control that raised something.
    const lanes = [...new Set(alerts.map((alert) => alert.control))].sort();
    const gap = Math.min(
      0.8,
      (2 * CITY.street - 1.4) / Math.max(1, lanes.length - 1),
    );
    const order = alerts
      .map((_, i) => i)
      .sort((a, b) => alerts[a].time_start - alerts[b].time_start);
    const placed: Marker[] = [];
    const markers: Marker[] = new Array(alerts.length);
    for (const index of order) {
      const alert = alerts[index];
      const x =
        CITY.x + (lanes.indexOf(alert.control) - (lanes.length - 1) / 2) * gap;
      let z = zOf(alert.time_start);
      // Two alerts at the same moment (both sides of a wash trade) stand one behind the other.
      while (
        placed.some(
          (other) => Math.abs(other.x - x) < 0.3 && Math.abs(other.z - z) < 0.5,
        )
      )
        z -= 0.55;
      const level = rank(alert.severity);
      const marker = {
        x,
        z,
        tall: TALL[level],
        time: alert.time_start,
        rank: level,
      };
      placed.push(marker);
      markers[index] = marker;
    }
    city.data = data;
    city.markers = markers;
    city.order = order;
    // Start on the most serious finding.
    const worst = order.reduce(
      (best, i) => (markers[i].rank > markers[best].rank ? i : best),
      order[0],
    );
    market.set({ status: "ready", selected: worst ?? -1 });
  } catch (error) {
    market.set({
      status: "error",
      error:
        error instanceof ReportError
          ? error.message
          : "The report could not be read.",
    });
  }
}

const showAll = () => {
  const data = city.data;
  if (!data) return;
  city.sweep = city.duration + 1;
  city.next = city.order.length;
  market.set({
    replaying: false,
    found: data.report.alerts.length,
    flagged: data.report.summary.participants_flagged.length,
  });
};

/** Run the surveillance sweep down the match again. */
export function replay() {
  if (market.get().status !== "ready") return;
  city.started = true;
  if (!world.get().motion) return showAll();
  city.sweep = 0;
  city.next = 0;
  flagged.clear();
  market.set({ replaying: true, found: 0, flagged: 0 });
}

export function select(index: number) {
  if (
    index < 0 ||
    index >= city.markers.length ||
    index === market.get().selected
  )
    return;
  market.set({ selected: index, tampered: false, proof: "idle", hashes: 0 });
  city.folded = 0;
}

/** Step to the alert before or after the chosen one, in the order they happened. */
export function step(by: 1 | -1) {
  const at = city.order.indexOf(market.get().selected);
  const count = city.order.length;
  if (count) select(city.order[(at + by + count) % count]);
}

/** Change the chosen alert's severity in a copy of the report, or put it back. */
export function toggleTamper() {
  market.set((s) => ({ tampered: !s.tampered, proof: "idle", hashes: 0 }));
  city.folded = 0;
}

/**
 * Check that the chosen alert is in the report: hash the alert's own bytes, fold in the sibling
 * hashes of its audit path, and compare the result with the root the report publishes.
 */
export async function verify() {
  const data = city.data;
  const { selected, tampered, proof: state } = market.get();
  if (!data || !raw || selected < 0 || state === "running") return;
  let leaf = data.leaves[selected];
  if (tampered) {
    const edited = tamper(
      raw,
      data.ranges[selected],
      data.report.alerts[selected].severity,
    );
    const [start, end] = alertRanges(edited.bytes)[selected];
    leaf = await leafHash(edited.bytes.subarray(start, end));
  }
  const path = await inclusionProof(data.leaves, selected);
  const held = await verifyInclusion(
    leaf,
    selected,
    data.leaves.length,
    path,
    unhex(data.report.alerts_merkle_root),
  );
  const now = market.get();
  if (now.selected !== selected || now.tampered !== tampered) return;
  city.hashes = path.length;
  city.held = held;
  // Nothing animates without motion or without the scene, so the answer is simply given.
  if (!world.get().motion || world.get().webgl === "none") {
    city.folded = path.length + 2;
    market.set({ proof: held ? "holds" : "fails", hashes: path.length });
    return;
  }
  city.folded = 0;
  market.set({ proof: "running", hashes: path.length });
}

/** What the severity becomes when the chosen alert is tampered with. */
export const tamperedTo = (severity: Severity): Severity =>
  severity === "LOW" ? "INFO" : "LOW";

export function stepMarket(dt: number, arrived: boolean) {
  const state = market.get();
  if (state.status !== "ready" || !city.data) return;
  if (arrived && !city.started) replay();
  if (state.replaying) {
    city.sweep += (city.duration / SWEEP) * dt;
    const alerts = city.data.report.alerts;
    let found = state.found;
    while (
      city.next < city.order.length &&
      alerts[city.order[city.next]].time_start <= city.sweep
    ) {
      flagged.add(alerts[city.order[city.next]].competitor);
      city.next++;
      found++;
    }
    if (city.sweep >= city.duration) showAll();
    else if (found !== state.found)
      market.set({ found, flagged: flagged.size });
  }
  if (state.proof === "running") {
    city.folded += dt * 5.5;
    if (city.folded >= city.hashes + 1.4)
      market.set({ proof: city.held ? "holds" : "fails" });
  }
}

/** With motion off there is no sweep: everything is simply found. */
export function settleMarket(arrived: boolean) {
  const state = market.get();
  if (state.status !== "ready") return;
  if ((arrived && !city.started) || state.replaying) {
    city.started = true;
    showAll();
  }
  if (state.proof === "running") {
    city.folded = city.hashes + 2;
    market.set({ proof: city.held ? "holds" : "fails" });
  }
}
