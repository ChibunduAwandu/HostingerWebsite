import { ArrowUpRight, ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect, useRef } from "react";
import { LINKS } from "../../ui/chapters";
import { setText, useRaf } from "../../ui/hooks";
import { Lede, Note, Panel } from "../../ui/Panel";
import { world } from "../../world/quality";
import { useStore } from "../../world/store";
import {
  alertAt,
  city,
  clock,
  loadMarket,
  market,
  replay,
  settleMarket,
  step,
  tamperedTo,
  toggleTamper,
  verify,
} from "./state";

/** Copy and controls for the market, and the card that shows one alert and checks its proof. */
export function MarketPanel() {
  const state = useStore(market, (s) => s);
  const motion = useStore(world, (s) => s.motion);
  const live = useStore(world, (s) => s.webgl !== "none");
  const near = useStore(world, (s) => s.chapter >= 3);
  const time = useRef<HTMLElement>(null);

  // The report is fetched as the visitor approaches, and read without the scene if there is none.
  useEffect(() => {
    if (near) void loadMarket();
  }, [near]);
  useEffect(() => {
    if (!live && state.status === "ready") settleMarket(true);
  }, [live, state.status]);

  useRaf(() => {
    if (Math.abs(world.get().chapter - 4) > 1) return;
    setText(time.current, clock(city.sweep));
  });

  const data = state.status === "ready" ? city.data : null;
  const alert = alertAt(state.selected);
  const total = data?.report.alerts.length ?? 0;
  const root = data?.report.alerts_merkle_root ?? "";
  const hashes = `${state.hashes} ${state.hashes === 1 ? "hash" : "hashes"}`;

  let result = "Not checked yet.";
  if (alert && state.proof === "idle" && state.tampered)
    result = `Severity changed from ${alert.severity} to ${tamperedTo(alert.severity)} in a copy of the report. Check the proof again.`;
  else if (state.proof === "running")
    result = `Hashing the alert and folding in ${hashes}…`;
  else if (state.proof === "holds")
    result = `Proof holds: ${hashes} take this alert to the root in the report, ${root.slice(0, 10)}…`;
  else if (state.proof === "fails")
    result = `Proof fails: with the severity changed, ${hashes} no longer reach the root in the report.`;

  return (
    <>
      <Panel>
        <p className="eyebrow">
          <span>04</span> Markets · Vigil · 2023–present
        </p>
        <h2 id="markets-title" className="title" tabIndex={-1}>
          A market that keeps its own evidence.
        </h2>
        <Lede>
          Vigil is my surveillance pipeline for a simulated exchange, built in
          Python, Kafka and Solidity. It rebuilds the order books from the event
          stream, checks every trader against ten configurable compliance
          controls, and produces an audit report that anyone can verify.
        </Lede>
        {data && (
          <dl className="readouts readouts--inline" aria-hidden="true">
            <div>
              <dt>Events</dt>
              <dd>
                <b>{data.report.match.events.toLocaleString("en-US")}</b>
              </dd>
            </div>
            <div>
              <dt>Alerts</dt>
              <dd>
                <b>{state.found}</b> / {total}
              </dd>
            </div>
            <div>
              <dt>Flagged</dt>
              <dd>
                <b>{state.flagged}</b> / {data.report.match.teams.length}
              </dd>
            </div>
            <div className="readouts__state">
              <dt>Match clock</dt>
              <dd>
                <span ref={time}>0:00</span> of {clock(city.duration)}
              </dd>
            </div>
          </dl>
        )}
        <div className="actions">
          {live && data && (
            <button
              type="button"
              className="btn btn--on"
              disabled={!motion}
              aria-disabled={state.replaying || undefined}
              onClick={() => {
                if (!state.replaying) replay();
              }}
            >
              {state.replaying ? "Sweeping…" : "Replay the sweep"}
            </button>
          )}
          <a
            className="btn"
            href={LINKS.vigil}
            target="_blank"
            rel="noreferrer"
          >
            Vigil on GitHub <ArrowUpRight size={15} aria-hidden="true" />
            <span className="sr-only"> (opens in a new tab)</span>
          </a>
        </div>
        {state.status === "error" ? (
          <p className="note note--state">
            {`${state.error} The code and the example report are on GitHub.`}
          </p>
        ) : (
          <Note>
            Each marker is a real alert from the example run published in the
            repository: nine simulated traders, six scripted to misbehave, and
            all six flagged. Pick one and check its proof. The skyline is an
            illustration of order-book depth, not the recorded book.
          </Note>
        )}
        {/* Announced once the sweep is over, not alert by alert. */}
        <p className="sr-only" role="status">
          {!data
            ? ""
            : state.replaying
              ? "Sweeping the recorded match for alerts."
              : state.found === total
                ? `${total} alerts found; ${state.flagged} of ${data.report.match.teams.length} traders flagged.`
                : ""}
        </p>
      </Panel>

      {alert && data && (
        <div
          className="evidence"
          data-ui
          role="group"
          aria-label="The chosen alert"
        >
          <div className="evidence__head">
            <span className={`tag tag--${alert.severity.toLowerCase()}`}>
              {alert.severity}
            </span>
            <span className="evidence__count">
              <span className="evidence__word">Alert </span>
              {city.order.indexOf(state.selected) + 1} of {total}
            </span>
            <button
              type="button"
              className="step"
              onClick={() => step(-1)}
              aria-label="Previous alert"
            >
              <ChevronLeft size={16} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="step"
              onClick={() => step(1)}
              aria-label="Next alert"
            >
              <ChevronRight size={16} aria-hidden="true" />
            </button>
          </div>
          <h3 className="evidence__title">{alert.title}</h3>
          <p className="evidence__meta">
            {alert.control} · {alert.competitor} · {clock(alert.time_start)}{" "}
            into the match
          </p>
          <p className="evidence__text">{alert.description}</p>
          <p className="evidence__cites">
            Cites {alert.regulations.join(" · ")}
          </p>
          <div className="actions">
            <button
              type="button"
              className="btn btn--on"
              aria-disabled={state.proof === "running" || undefined}
              onClick={() => void verify()}
            >
              Check the proof
            </button>
            <button
              type="button"
              className="btn"
              aria-pressed={state.tampered}
              onClick={toggleTamper}
            >
              {state.tampered ? "Undo the edit" : "Edit the alert"}
            </button>
          </div>
          <p
            className={`evidence__result evidence__result--${state.proof}`}
            role="status"
          >
            {result}
          </p>
        </div>
      )}
    </>
  );
}
