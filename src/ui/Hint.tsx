import { useEffect, useRef } from "react";
import { world } from "../world/quality";
import { useStore } from "../world/store";

/** A short instruction that follows the pointer while it is over something in the scene. */
export function Hint() {
  const hint = useStore(world, (s) => s.hint);
  const node = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const move = (event: PointerEvent) => {
      if (node.current)
        node.current.style.transform = `translate3d(${event.clientX + 16}px, ${event.clientY + 18}px, 0)`;
    };
    window.addEventListener("pointermove", move, { passive: true });
    return () => window.removeEventListener("pointermove", move);
  }, []);
  useEffect(() => {
    document.documentElement.classList.toggle(
      "can-act",
      hint !== null && !/paused/i.test(hint),
    );
  }, [hint]);
  return (
    <div
      ref={node}
      className={`hint${hint ? " hint--on" : ""}`}
      aria-hidden="true"
    >
      {hint}
    </div>
  );
}
