import { useEffect, useRef } from "react";

/** Run `callback` once per animation frame while the component is mounted. */
export function useRaf(callback: (dt: number) => void) {
  const saved = useRef(callback);
  saved.current = callback;
  useEffect(() => {
    let id = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      saved.current(dt);
      id = requestAnimationFrame(tick);
    };
    id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
  }, []);
}

/** Write text into an element only when it changes, so read-outs can update every frame cheaply. */
export function setText(node: Element | null, text: string) {
  if (node && node.textContent !== text) node.textContent = text;
}
