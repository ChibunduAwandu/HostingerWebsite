import { frame, world } from "./quality";

let tops: number[] = [];
let heights: number[] = [];

/** Where the scrollbar is, in chapters: 2.5 means halfway through the third chapter. */
function read() {
  const y = window.scrollY;
  let t = 0;
  for (let i = 0; i < tops.length; i++) {
    if (y < tops[i]) break;
    t = i + Math.min(1, (y - tops[i]) / Math.max(1, heights[i]));
  }
  frame.target = Math.min(tops.length - 1, t);
  world.set({
    chapter: Math.min(tops.length - 1, Math.floor(frame.target + 0.08)),
  });
}

/** Track the chapters' positions and keep `frame.target` in step with the scrollbar. */
export function watchChapters(chapters: HTMLElement[]) {
  const measure = () => {
    const y = window.scrollY;
    tops = chapters.map((el) => el.getBoundingClientRect().top + y);
    heights = chapters.map((el) => el.offsetHeight);
    read();
  };
  measure();
  frame.t = frame.target;
  const observer = new ResizeObserver(measure);
  chapters.forEach((el) => observer.observe(el));
  window.addEventListener("scroll", read, { passive: true });
  window.addEventListener("resize", measure);
  return () => {
    observer.disconnect();
    window.removeEventListener("scroll", read);
    window.removeEventListener("resize", measure);
  };
}

/** Scroll so that a chapter sits at `at` (0..1) of its length; used by the menu and by focus. */
export function goTo(chapter: number, at = 0.42) {
  if (!tops.length) return;
  const i = Math.max(0, Math.min(tops.length - 1, chapter));
  const y = i === tops.length - 1 ? tops[i] : tops[i] + heights[i] * at;
  window.scrollTo({
    top: y,
    behavior: world.get().motion ? "smooth" : "auto",
  });
}

/** Frame-rate independent easing toward a target. */
export const damp = (from: number, to: number, lambda: number, dt: number) =>
  from + (to - from) * (1 - Math.exp(-lambda * dt));

export const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
export const smooth = (v: number) => {
  const x = clamp01(v);
  return x * x * x * (x * (x * 6 - 15) + 10);
};
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
