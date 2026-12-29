import { useRef } from "react";
import { setText, useRaf } from "../../ui/hooks";
import { Click, Lede, Note, Panel } from "../../ui/Panel";
import { world } from "../../world/quality";
import { useStore } from "../../world/store";
import { COUNT, driftSome, hall, resilience, runFix, switchOff } from "./state";

/** Copy, controls and live read-outs for the server hall. */
export function ResiliencePanel() {
  const {
    running,
    runs,
    secured,
    drifted,
    down,
    changed,
    unchanged,
    switched,
  } = useStore(resilience, (s) => s);
  const motion = useStore(world, (s) => s.motion);
  const live = useStore(world, (s) => s.webgl !== "none");
  const rerouted = useRef<HTMLElement>(null);

  useRaf(() => {
    if (Math.abs(world.get().chapter - 3) > 1) return;
    setText(rerouted.current, String(hall.rerouted));
  });

  const result =
    changed < 0
      ? "Not run yet"
      : changed === 0
        ? `Run ${runs}: nothing to change`
        : `Run ${runs}: ${changed} changed, ${unchanged} left alone`;

  return (
    <Panel>
      <p className="eyebrow">
        <span>03</span> Resilience · Splunk and Apple
      </p>
      <h2 id="resilience-title" className="title" tabIndex={-1}>
        Forty servers, and a fix that holds.
      </h2>
      <Lede>
        At Splunk I built a Ruby-based Puppet type and provider to prevent API
        credential leakage, remediated administrative-credential vulnerabilities
        across 40+ servers, and improved idempotency and recovery from
        configuration drift. At Apple I strengthened the scalability and
        operational resilience of customer-support platforms.
      </Lede>
      {live && (
        <dl className="readouts readouts--inline" aria-hidden="true">
          <div>
            <dt>Secured</dt>
            <dd>
              <b>{secured}</b> / {COUNT}
            </dd>
          </div>
          <div>
            <dt>Serving</dt>
            <dd>
              <b>{COUNT - down}</b> / {COUNT}
            </dd>
          </div>
          <div>
            <dt>Rerouted</dt>
            <dd>
              <b ref={rerouted}>0</b>
            </dd>
          </div>
          <div
            className={`readouts__state${drifted > 0 ? " readouts__state--stopped" : ""}`}
          >
            <dt>Last run</dt>
            <dd>
              {drifted > 0
                ? `${drifted} out of line since the last run`
                : result}
            </dd>
          </div>
        </dl>
      )}
      {live ? (
        <>
          <div className="actions">
            <button
              type="button"
              className="btn btn--on"
              aria-disabled={running || undefined}
              onClick={runFix}
            >
              {runs === 0 ? "Run the fix" : "Run it again"}
            </button>
            <button
              type="button"
              className="btn"
              disabled={running || secured === 0}
              onClick={() => driftSome()}
            >
              Knock four out of line
            </button>
            <button
              type="button"
              className="btn"
              disabled={!motion}
              onClick={() => switchOff()}
            >
              Switch one off
            </button>
          </div>
          {motion ? (
            <Note>
              Or <Click /> any server to switch it off: its requests move to the
              neighbours until it restarts. Run the fix twice and the second run
              changes nothing. The 48 servers here stand in for the 40+.
            </Note>
          ) : (
            <p className="note note--state">
              Motion is paused, so the fix lands all at once. Press Play motion
              to watch it sweep and to switch servers off.
            </p>
          )}
        </>
      ) : (
        <p className="note note--state">
          The live hall needs WebGL, which this browser has switched off.
        </p>
      )}
      {/* The outcome of what the visitor did, not every server that blinks on its own. */}
      <p className="sr-only" role="status">
        {running
          ? "Running the fix across the hall."
          : `${secured} of ${COUNT} servers secured. ${result}. `}
        {!running && drifted > 0 ? `${drifted} out of line. ` : ""}
        {switched > 0
          ? `You have switched off ${switched}; their requests moved to neighbouring servers.`
          : ""}
      </p>
    </Panel>
  );
}
