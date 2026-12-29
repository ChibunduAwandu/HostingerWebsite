import { createStore } from "./store";

export type Tier = "low" | "medium" | "high";

export type WorldState = {
  /** The scene has drawn its first frames and the intro has lifted. */
  ready: boolean;
  /** "pending" until the canvas reports; "none" when WebGL is missing or was lost for good. */
  webgl: "pending" | "ok" | "none";
  tier: Tier;
  /** False when the visitor prefers reduced motion or has paused the world. */
  motion: boolean;
  /** Index of the chapter the visitor is in (0 = arrival … 5 = contact). */
  chapter: number;
  /** What the pointer is over in the scene, as a short instruction; null when nothing. */
  hint: string | null;
};

const prefersReducedMotion = () =>
  typeof matchMedia === "function" &&
  matchMedia("(prefers-reduced-motion: reduce)").matches;

const TIER_KEY = "world-tier";

/** A tier this device was stepped down to earlier in the visit, so a reload does not start too high again. */
function rememberedTier(): Tier | null {
  try {
    const saved = sessionStorage.getItem(TIER_KEY);
    return saved === "low" || saved === "medium" ? saved : null;
  } catch {
    return null;
  }
}

export function rememberTier(tier: Tier) {
  try {
    sessionStorage.setItem(TIER_KEY, tier);
  } catch {
    // Private browsing can refuse storage; the tier then lasts until the page is reloaded.
  }
}

function initialTier(): Tier {
  if (typeof navigator === "undefined") return "medium";
  const remembered = rememberedTier();
  if (remembered) return remembered;
  const coarse =
    typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;
  const cores = navigator.hardwareConcurrency ?? 4;
  const memory = (navigator as Navigator & { deviceMemory?: number })
    .deviceMemory;
  // Phones and tablets start in the middle. Safari reports four cores for every iPhone and
  // no memory figure at all, so only a device that says it is small starts at the bottom;
  // the frame-rate watch in World.tsx steps any other down if it struggles.
  if (coarse)
    return cores < 4 || (memory !== undefined && memory < 4) ? "low" : "medium";
  if (cores <= 4 || (memory !== undefined && memory <= 4)) return "medium";
  return "high";
}

export const world = createStore<WorldState>({
  ready: false,
  webgl: "pending",
  tier: initialTier(),
  motion: !prefersReducedMotion(),
  chapter: 0,
  hint: null,
});

/** What each tier costs: pixel ratio, anti-aliasing samples, particles, and real lights. */
export const TIERS: Record<
  Tier,
  { dpr: number; samples: number; dust: number; bloom: boolean; grain: boolean }
> = {
  low: { dpr: 1.25, samples: 0, dust: 500, bloom: true, grain: false },
  medium: { dpr: 1.5, samples: 2, dust: 1100, bloom: true, grain: true },
  high: { dpr: 2, samples: 4, dust: 1800, bloom: true, grain: true },
};

/** What has arrived while the scene starts up; the curtain lifts once the hero is complete. */
export const boot = { car: false };

let webgl2: boolean | null = null;
/** Whether this browser will give the scene a WebGL 2 context. Asked once and remembered. */
export function hasWebGL2() {
  if (webgl2 === null) {
    try {
      webgl2 = Boolean(document.createElement("canvas").getContext("webgl2"));
    } catch {
      webgl2 = false;
    }
  }
  return webgl2;
}

/** Values the scene mutates every frame; nothing here triggers a React render. */
export const frame = {
  /** Chapter position from the scrollbar: 0 = arrival, 1 = first station … 5 = contact. */
  target: 0,
  /** The same, eased; the camera and the scenes follow this one. */
  t: 0,
  /** Pointer in -1..1 across the viewport, eased. */
  px: 0,
  py: 0,
  /** Seconds of world time; stands still while motion is paused. */
  time: 0,
  /** True while the pointer is over a panel or control, so the scene ignores it. */
  overUi: false,
  /** The band of the screen, in pixels from the top, that scene captions may use. */
  labelTop: 0,
  labelBottom: Infinity,
  /** Cards that sit over the scene, in pixels: a caption that would slide under one is left out. */
  labelAvoid: [] as { x0: number; y0: number; x1: number; y1: number }[],
};

/** How present a station is, from where the camera is on its journey: 1 at the station, 0 a chapter away. */
export const presence = (chapter: number, reach = 0.62) => {
  const d = Math.abs(frame.t - (chapter + 0.45));
  return Math.min(1, Math.max(0, (reach + 0.45 - d) / 0.35));
};
