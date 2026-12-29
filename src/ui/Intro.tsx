import { useEffect, useState } from "react";
import { world } from "../world/quality";
import { useStore } from "../world/store";

/** A curtain over the first second or two while the scene loads; the page beneath is already readable. */
export function Intro() {
  const ready = useStore(world, (s) => s.ready || s.webgl === "none");
  const [waited, setWaited] = useState(false);
  const [gone, setGone] = useState(false);
  useEffect(() => {
    const id = window.setTimeout(() => setWaited(true), 9000);
    return () => window.clearTimeout(id);
  }, []);
  const open = ready || waited;
  useEffect(() => {
    if (!open) return;
    const id = window.setTimeout(() => setGone(true), 1100);
    return () => window.clearTimeout(id);
  }, [open]);
  if (gone) return null;
  return (
    <div className={`intro${open ? " intro--open" : ""}`} aria-hidden="true">
      <div className="intro__mark">CA</div>
      <div className="intro__bar">
        <span />
      </div>
      <div className="intro__note">Starting the engine</div>
    </div>
  );
}
