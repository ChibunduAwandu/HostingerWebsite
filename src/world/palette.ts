/** One palette for the whole world: a night ground, one cool light, one warm light, three signals. */
export const INK = "#04060c";
export const ICE = "#cfeaff";
export const CYAN = "#3fd2ff";
export const AMBER = "#ffb25a";
export const LIME = "#c9ff4f";
export const CORAL = "#ff4f64";
export const MINT = "#45f5c0";
export const VIOLET = "#8f7dff";

export type Grade = {
  /** Sky at the zenith, halfway up, and at the horizon. */
  top: string;
  mid: string;
  horizon: string;
  fog: string;
  density: number;
  /** 0 at night, 1 at first light: fades the stars and lifts the ambient light. */
  dawn: number;
};

/** The look of the air at each chapter; the scene blends between neighbours as you travel. */
export const GRADES: Grade[] = [
  // Arrival: the street from in front of the car.
  {
    top: "#02040a",
    mid: "#081226",
    horizon: "#16284a",
    fog: "#0a1324",
    density: 0.0125,
    dawn: 0,
  },
  // Perception.
  {
    top: "#02040a",
    mid: "#081226",
    horizon: "#182a4c",
    fog: "#0a1324",
    density: 0.0125,
    dawn: 0,
  },
  // Production AI.
  {
    top: "#04030d",
    mid: "#0f0c2c",
    horizon: "#2a1f63",
    fog: "#0e0b26",
    density: 0.0115,
    dawn: 0,
  },
  // Resilience.
  {
    top: "#040408",
    mid: "#0f0b14",
    horizon: "#2b1622",
    fog: "#0e0a11",
    density: 0.011,
    dawn: 0,
  },
  // Markets.
  {
    top: "#02060a",
    mid: "#061a22",
    horizon: "#0d3a44",
    fog: "#07161c",
    density: 0.0062,
    dawn: 0,
  },
  // Contact: first light.
  {
    top: "#0d1436",
    mid: "#6a3a6e",
    horizon: "#ff9a5c",
    fog: "#3a2a44",
    density: 0.0048,
    dawn: 1,
  },
];
