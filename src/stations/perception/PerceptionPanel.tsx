import { useEffect, useRef } from "react";
import { setText, useRaf } from "../../ui/hooks";
import { Click, Lede, Note, Panel } from "../../ui/Panel";
import { world } from "../../world/quality";
import { useStore } from "../../world/store";
import {
  CAR_FRONT,
  CAR_X,
  KERB,
  perception,
  RANGE,
  sendAcross,
  sim,
} from "./sim";

const STATE_TEXT = {
  cruising: "Road clear",
  yielding: "Giving way",
  stopped: "Stopped for a pedestrian",
};

/** The same scene from above: the car at the bottom, everyone it is tracking as a dot. */
function drawRadar(canvas: HTMLCanvasElement, overlay: boolean) {
  const ratio = Math.min(2, window.devicePixelRatio || 1);
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  if (canvas.width !== Math.round(width * ratio)) {
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
  }
  const g = canvas.getContext("2d");
  // Hidden on small screens: nothing to draw on.
  if (!g || width < 40 || height < 40) return;
  g.setTransform(ratio, 0, 0, ratio, 0, 0);
  g.clearRect(0, 0, width, height);
  const scale = (height - 26) / RANGE;
  const ox = width / 2 - CAR_X * scale;
  const oy = height - 18;
  const X = (x: number) => ox + x * scale;
  const Z = (z: number) => oy + (z + CAR_FRONT) * scale;

  // Road edges and range rings.
  g.strokeStyle = "rgba(207,234,255,0.16)";
  g.lineWidth = 1;
  g.beginPath();
  g.moveTo(X(-KERB), 0);
  g.lineTo(X(-KERB), height);
  g.moveTo(X(KERB), 0);
  g.lineTo(X(KERB), height);
  g.stroke();
  g.strokeStyle = "rgba(201,255,79,0.16)";
  for (let r = 10; r <= RANGE; r += 10) {
    g.beginPath();
    g.arc(X(CAR_X), oy, r * scale, Math.PI * 1.18, Math.PI * 1.82);
    g.stroke();
  }
  // The car.
  g.fillStyle = "#cfeaff";
  g.fillRect(X(CAR_X) - 3.5, oy - 1, 7, 13);

  if (!overlay) return;
  if (sim.stopAt < 60) {
    g.strokeStyle = "#ff4f64";
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(X(CAR_X - 1.7), oy - sim.stopAt * scale);
    g.lineTo(X(CAR_X + 1.7), oy - sim.stopAt * scale);
    g.stroke();
  }
  for (const w of sim.walkers) {
    if (!w.alive || w.seen < 0.3) continue;
    g.globalAlpha = w.seen;
    g.fillStyle = w.hazard ? "#ff4f64" : "#c9ff4f";
    g.beginPath();
    g.arc(X(w.x), Z(w.z), w.hazard ? 4 : 3, 0, Math.PI * 2);
    g.fill();
    // A short line showing where each person is heading.
    g.strokeStyle = g.fillStyle;
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(X(w.x), Z(w.z));
    g.lineTo(X(w.x + w.vx * 2.2), Z(w.z + w.vz * 2.2));
    g.stroke();
  }
  g.globalAlpha = 1;
}

/** Copy, controls and live read-outs for the perception station. */
export function PerceptionPanel() {
  const overlay = useStore(perception, (s) => s.overlay);
  const state = useStore(perception, (s) => s.state);
  const sent = useStore(perception, (s) => s.sent);
  const motion = useStore(world, (s) => s.motion);
  const live = useStore(world, (s) => s.webgl !== "none");
  const speed = useRef<HTMLElement>(null);
  const tracked = useRef<HTMLElement>(null);
  const nearest = useRef<HTMLElement>(null);
  const radar = useRef<HTMLCanvasElement>(null);

  useRaf(() => {
    if (world.get().chapter > 2) return;
    setText(speed.current, (sim.speed * 2.237).toFixed(0));
    setText(tracked.current, overlay ? String(sim.tracked) : "–");
    setText(
      nearest.current,
      overlay && sim.nearest !== Infinity ? `${sim.nearest.toFixed(0)} m` : "–",
    );
    if (radar.current) drawRadar(radar.current, overlay);
  });

  // Keyboard: P toggles the overlay while this station is on screen.
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (
        world.get().chapter !== 1 ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey
      )
        return;
      const target = event.target as HTMLElement | null;
      if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
      if (event.key.toLowerCase() === "p")
        perception.set((s) => ({ overlay: !s.overlay }));
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);

  return (
    <>
      <Panel>
        <p className="eyebrow">
          <span>01</span> Perception · EcoCAR EV Challenge · 2022–2023
        </p>
        <h2 id="perception-title" className="title" tabIndex={-1}>
          Teaching a car to see the people around it.
        </h2>
        <Lede>
          As a student researcher with General Motors and Bethune-Cookman
          University, I integrated driver-assistance systems into an
          electric-vehicle prototype with C++ and ROS 2, and developed a
          YOLO-based pedestrian-tracking model in Python and TensorFlow for
          real-time perception.
        </Lede>
        {live ? (
          <>
            <div className="actions">
              <button
                type="button"
                className={`btn${overlay ? " btn--on" : ""}`}
                aria-pressed={overlay}
                onClick={() => perception.set({ overlay: !overlay })}
              >
                <span className="btn__dot" aria-hidden="true" />
                What the car sees
              </button>
              <button
                type="button"
                className="btn"
                disabled={!motion}
                onClick={() => sendAcross(-30 - Math.random() * 14)}
              >
                Send someone across
              </button>
            </div>
            {motion ? (
              <Note>
                Or <Click /> anywhere on the road ahead. The car tracks whoever
                steps out and stops short of them.
              </Note>
            ) : (
              <p className="note note--state">
                Motion is paused. Press Play motion to drive the street.
              </p>
            )}
          </>
        ) : (
          <p className="note note--state">
            The live street needs WebGL, which this browser has switched off.
          </p>
        )}
        <p className="sr-only" role="status">
          {STATE_TEXT[state]}. {sent > 0 ? `${sent} sent across so far.` : ""}
        </p>
      </Panel>

      {live && (
        <div className="telemetry" data-ui aria-hidden="true">
          <canvas ref={radar} className="radar" />
          <dl className="readouts">
            <div>
              <dt>Speed</dt>
              <dd>
                <b ref={speed}>25</b> mph
              </dd>
            </div>
            <div>
              <dt>Tracked</dt>
              <dd>
                <b ref={tracked}>0</b>
              </dd>
            </div>
            <div>
              <dt>Nearest</dt>
              <dd>
                <b ref={nearest}>–</b>
              </dd>
            </div>
            <div className={`readouts__state readouts__state--${state}`}>
              <dt>Planner</dt>
              <dd>{STATE_TEXT[state]}</dd>
            </div>
          </dl>
        </div>
      )}
    </>
  );
}
