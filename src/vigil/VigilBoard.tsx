import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Check,
  Pause,
  Play,
  RotateCcw,
  X,
} from "lucide-react";
import {
  fetchReport,
  hex,
  inclusionProof,
  inspect,
  PUBLISHED_FINGERPRINT,
  ReportError,
  tamper,
  verifyInclusion,
  type Alert,
  type Inspection,
  type Severity,
} from "./report";

/**
 * The ten controls, so the lanes can be laid out before the report arrives. Once it has, the
 * report's own catalogue is used; scripts/verify-vigil.mjs checks the two agree.
 */
export const CONTROL_TITLES: Record<string, string> = {
  "LIM-01": "Position limit",
  "LIM-02": "Un-hedged exposure",
  "LIM-03": "Message rate",
  "MKT-01": "Spoofing and layering",
  "MKT-02": "Wash trading",
  "MKT-03": "Quote stuffing",
  "MKT-04": "Marking the close",
  "MKT-05": "Order-to-trade ratio",
  "MKT-06": "Off-market order",
  "REC-01": "Trade reconciliation",
};
const CONTROL_ORDER = Object.keys(CONTROL_TITLES);
const SEVERITIES: Severity[] = ["CRITICAL", "HIGH", "MEDIUM", "LOW"];
const DURATION = 900;
/** Seconds a full replay takes. */
const REPLAY_SECONDS = 18;
/** The alert shown first: the report's earliest spoofing finding. */
const FIRST_CONTROL = "MKT-01";
const EVIDENCE_SHOWN = 8;
const NO_ALERTS: Alert[] = [];
const unhex = (value: string) =>
  Uint8Array.from(value.match(/../g) ?? [], (pair) => parseInt(pair, 16));
const titleCase = (value: string) =>
  value.charAt(0) + value.slice(1).toLowerCase();
const clock = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
const preciseClock = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${(seconds % 60).toFixed(1).padStart(4, "0")}`;
const metricLabel = (key: string) => key.replace(/_/g, " ");
function metricValue(value: number | string | boolean | null) {
  if (value === null) return "none";
  if (typeof value === "boolean") return value ? "yes" : "no";
  if (typeof value === "number")
    return value.toLocaleString("en-US", { maximumFractionDigits: 3 });
  return value;
}

type Load =
  | { state: "waiting" | "loading" }
  | { state: "failed"; message: string }
  | { state: "ready"; bytes: Uint8Array; found: Inspection };
type Proof = { index: number; path: string[]; ok: boolean };
type Tampered = {
  index: number;
  from: Severity;
  to: Severity;
  fingerprint: string;
  root: string;
  proofOk: boolean;
};

function Verdict({ ok, pending }: { ok: boolean; pending?: boolean }) {
  if (pending) return <span className="vigil-verdict">Checking</span>;
  return (
    <span className={`vigil-verdict ${ok ? "is-ok" : "is-failed"}`}>
      {ok ? (
        <Check size={15} aria-hidden="true" />
      ) : (
        <X size={15} aria-hidden="true" />
      )}
      {ok ? "Matches" : "Does not match"}
    </span>
  );
}

export default function VigilBoard({
  near,
  reducedMotion,
}: {
  near: boolean;
  reducedMotion: boolean;
}) {
  const [load, setLoad] = useState<Load>({ state: "waiting" });
  const [selected, setSelected] = useState<number | null>(null);
  const [filter, setFilter] = useState<string | null>(null);
  const [time, setTime] = useState(DURATION);
  const [playing, setPlaying] = useState(false);
  const [proof, setProof] = useState<Proof | null>(null);
  const [tampered, setTampered] = useState<Tampered | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const clockRef = useRef(DURATION);
  const found = load.state === "ready" ? load.found : null;
  const alerts = found?.report.alerts ?? NO_ALERTS;
  const duration = found?.report.match.duration_seconds ?? DURATION;

  useEffect(() => {
    if (!near || load.state !== "waiting") return;
    setLoad({ state: "loading" });
    fetchReport()
      .then(async (bytes) => {
        const inspection = await inspect(bytes);
        const first = inspection.report.alerts.findIndex(
          (alert) => alert.control === FIRST_CONTROL,
        );
        clockRef.current = inspection.report.match.duration_seconds;
        setTime(clockRef.current);
        setSelected(Math.max(0, first));
        setLoad({ state: "ready", bytes, found: inspection });
      })
      .catch((error: unknown) =>
        setLoad({
          state: "failed",
          message:
            error instanceof ReportError
              ? error.message
              : "The report could not be read.",
        }),
      );
  }, [near, load.state]);

  // Alerts in the order they were raised, which is the order the stepper walks.
  const ordered = useMemo(
    () =>
      alerts
        .map((_, index) => index)
        .sort((a, b) => alerts[a].time_start - alerts[b].time_start || a - b),
    [alerts],
  );
  const scope = useMemo(
    () =>
      filter
        ? ordered.filter((index) => alerts[index].control === filter)
        : ordered,
    [ordered, filter, alerts],
  );
  const byControl = useMemo(() => {
    const lanes = new Map<string, number[]>();
    ordered.forEach((index) => {
      const lane = lanes.get(alerts[index].control) ?? [];
      lane.push(index);
      lanes.set(alerts[index].control, lane);
    });
    return lanes;
  }, [ordered, alerts]);
  const catalogue = found?.report.rulebook.controls_run;
  const controls = catalogue ? Object.keys(catalogue) : CONTROL_ORDER;
  const raised = alerts.filter((alert) => alert.time_start <= time).length;
  const alert: Alert | null = selected === null ? null : alerts[selected];
  const position = selected === null ? -1 : scope.indexOf(selected);

  useEffect(() => {
    // Rebuild the selected alert's audit path and walk it back to the root.
    if (!found || selected === null) return;
    let stale = false;
    setProof(null);
    setTampered(null);
    (async () => {
      const path = await inclusionProof(found.leaves, selected);
      const ok = await verifyInclusion(
        found.leaves[selected],
        selected,
        found.leaves.length,
        path,
        unhex(found.report.alerts_merkle_root),
      );
      if (!stale) setProof({ index: selected, path: path.map(hex), ok });
    })();
    return () => {
      stale = true;
    };
  }, [found, selected]);

  useEffect(() => {
    if (!playing) return;
    let frame = 0;
    let last = performance.now();
    const tick = (now: number) => {
      // The replay keeps real time, so a slow device still finishes on schedule. A gap of
      // over a second is a tab coming back from the background; that time is not counted.
      const gap = (now - last) / 1000;
      const elapsed = gap > 1 ? 0 : gap;
      last = now;
      clockRef.current = Math.min(
        duration,
        clockRef.current + (elapsed * duration) / REPLAY_SECONDS,
      );
      setTime(clockRef.current);
      if (clockRef.current >= duration) {
        setPlaying(false);
        setAnnouncement(
          `Replay finished. ${alerts.length} alerts raised by the end of the match.`,
        );
        return;
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing, duration, alerts.length]);

  const choose = (index: number) => {
    setSelected(index);
    const next = alerts[index];
    setAnnouncement(
      `${next.title}, ${titleCase(next.severity)} severity, ${next.competitor}.`,
    );
  };
  const step = (by: number) => {
    if (!scope.length) return;
    choose(scope[(Math.max(0, position) + by + scope.length) % scope.length]);
  };
  const toggleFilter = (control: string) => {
    const next = filter === control ? null : control;
    setFilter(next);
    const lane = next ? byControl.get(next) : null;
    if (
      lane?.length &&
      (selected === null || alerts[selected].control !== next)
    )
      choose(lane[0]);
  };
  const toggleReplay = () => {
    if (playing) return setPlaying(false);
    if (clockRef.current >= duration) {
      clockRef.current = 0;
      setTime(0);
    }
    setAnnouncement("Replaying the match.");
    setPlaying(true);
  };
  const applyTamper = async () => {
    if (load.state !== "ready" || selected === null || !proof) return;
    const edit = tamper(
      load.bytes,
      load.found.ranges[selected],
      alerts[selected].severity,
    );
    const after = await inspect(edit.bytes);
    // The original audit path, tried with the edited alert in the leaf's place.
    const proofOk = await verifyInclusion(
      after.leaves[selected],
      selected,
      after.leaves.length,
      proof.path.map(unhex),
      unhex(load.found.report.alerts_merkle_root),
    );
    setTampered({
      index: selected,
      from: edit.from,
      to: edit.to,
      fingerprint: after.fingerprint,
      root: after.root,
      proofOk,
    });
    setAnnouncement(
      "Edited a copy of the report. The fingerprint, the alert root and this alert's proof no longer match.",
    );
  };

  const edited = tampered?.index === selected ? tampered : null;
  const fingerprint = edited?.fingerprint ?? found?.fingerprint ?? "";
  const root = edited?.root ?? found?.root ?? "";
  const statedRoot = found?.report.alerts_merkle_root ?? "";
  const proofReady = proof?.index === selected;
  const proofOk = edited ? edited.proofOk : Boolean(proofReady && proof?.ok);
  const flagged = found?.report.summary.participants_flagged.length ?? 0;
  const traders = found
    ? Object.entries(found.report.participants).sort(
        ([a, left], [b, right]) =>
          right.alerts - left.alerts || a.localeCompare(b),
      )
    : [];

  return (
    <div
      className="vigil-board"
      data-testid="vigil-board"
      data-state={load.state}
      data-selected={alert?.alert_id ?? ""}
      data-tampered={Boolean(edited)}
      data-playing={playing}
    >
      <div className="vigil-board-heading">
        <h3>The example run, alert by alert</h3>
        <span className="vigil-real-label">Real output / simulated market</span>
      </div>
      {load.state === "failed" ? (
        <p className="vigil-failed" role="alert">
          {load.message} The same report is in the repository:{" "}
          <a
            href="https://github.com/ChibunduAwandu/vigil/blob/main/docs/examples/quickstart.md"
            target="_blank"
            rel="noreferrer"
          >
            read it on GitHub
          </a>
          .
        </p>
      ) : (
        <>
          <div className="vigil-replay">
            <button onClick={toggleReplay} disabled={!found || reducedMotion}>
              {playing ? (
                <Pause size={16} aria-hidden="true" />
              ) : (
                <Play size={16} aria-hidden="true" />
              )}
              {playing
                ? "Pause replay"
                : time > 0 && time < duration
                  ? "Resume replay"
                  : "Replay the match"}
            </button>
            <input
              type="range"
              min={0}
              max={Math.ceil(duration)}
              step={1}
              value={Math.round(time)}
              disabled={!found}
              aria-label="Match time"
              aria-valuetext={`${clock(time)}, ${raised} of ${alerts.length} alerts raised`}
              onChange={(event) => {
                setPlaying(false);
                clockRef.current = Math.min(
                  duration,
                  Number(event.currentTarget.value),
                );
                setTime(clockRef.current);
              }}
            />
            <span className="vigil-raised" data-testid="vigil-raised">
              {found
                ? `${raised} of ${alerts.length} alerts by ${clock(time)}`
                : "Loading the report"}
            </span>
          </div>
          {reducedMotion && (
            <p className="vigil-motion-note">
              Reduced motion is on, so the replay does not play. Drag the time
              slider instead.
            </p>
          )}
          <div
            className="vigil-timeline"
            style={{ "--progress": time / duration } as CSSProperties}
          >
            <div className="vigil-axis" aria-hidden="true">
              <span>0:00</span>
              <span>5:00</span>
              <span>10:00</span>
              <span>15:00</span>
            </div>
            <ul className="vigil-lanes" aria-label="Alerts by control">
              {controls.map((control) => {
                const lane = byControl.get(control) ?? [];
                const title =
                  catalogue?.[control]?.title ??
                  CONTROL_TITLES[control] ??
                  control;
                const label = (
                  <>
                    <span className="vigil-control-id">{control}</span>
                    <span className="vigil-control-title">{title}</span>
                    {found && (
                      <>
                        <span className="vigil-count" aria-hidden="true">
                          {lane.length || "none"}
                        </span>
                        <span className="sr-only">
                          {lane.length === 0
                            ? "no alerts in this run"
                            : lane.length === 1
                              ? "1 alert"
                              : `${lane.length} alerts`}
                        </span>
                      </>
                    )}
                  </>
                );
                return (
                  <li
                    className="vigil-lane"
                    key={control}
                    data-control={control}
                  >
                    {lane.length ? (
                      <button
                        className="vigil-lane-label"
                        aria-pressed={filter === control}
                        onClick={() => toggleFilter(control)}
                      >
                        {label}
                      </button>
                    ) : (
                      <div className="vigil-lane-label is-quiet">{label}</div>
                    )}
                    <div className="vigil-track" aria-hidden="true">
                      {lane.map((index) => {
                        const item = alerts[index];
                        return (
                          <button
                            key={item.alert_id}
                            tabIndex={-1}
                            className={`vigil-mark ${index === selected ? "is-selected" : ""} ${item.time_start > time ? "is-pending" : ""}`}
                            data-severity={item.severity}
                            style={{
                              // Clamped so a brief alert at the very end stays inside
                              // the track at its minimum width.
                              left: `min(${(item.time_start / duration) * 100}%, calc(100% - 5px))`,
                              width: `${((item.time_end - item.time_start) / duration) * 100}%`,
                            }}
                            onClick={() => choose(index)}
                          />
                        );
                      })}
                    </div>
                  </li>
                );
              })}
            </ul>
            <ul className="vigil-legend" aria-label="Severity key">
              {SEVERITIES.map((severity) => (
                <li key={severity}>
                  <i data-severity={severity} aria-hidden="true" />
                  {titleCase(severity)}
                </li>
              ))}
            </ul>
          </div>
          {found && (
            <details className="vigil-traders">
              <summary>
                Who was flagged: {flagged} of {traders.length} traders
              </summary>
              {/* Explicit roles: on a narrow screen the rows are restyled as blocks, which
                  would otherwise strip the table's meaning for a screen reader. */}
              <table role="table">
                <thead role="rowgroup">
                  <tr role="row">
                    <th role="columnheader" scope="col">
                      Trader
                    </th>
                    <th role="columnheader" scope="col">
                      Alerts
                    </th>
                    <th role="columnheader" scope="col">
                      Controls triggered
                    </th>
                    <th role="columnheader" scope="col">
                      Exchange's own verdict
                    </th>
                  </tr>
                </thead>
                <tbody role="rowgroup">
                  {traders.map(([name, trader]) => (
                    <tr role="row" key={name}>
                      <th role="rowheader" scope="row">
                        {name}
                      </th>
                      <td role="cell" data-label="Alerts">
                        {trader.alerts}
                      </td>
                      <td role="cell" data-label="Controls triggered">
                        {trader.controls_triggered.join(", ") || "None"}
                      </td>
                      <td role="cell" data-label="Exchange's own verdict">
                        {trader.exchange.status === "OK"
                          ? "No breach"
                          : `Breach: ${trader.exchange.breach_reason}`}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </details>
          )}
          <div className="vigil-inspect">
            <div className="vigil-detail" data-testid="vigil-detail">
              <div className="vigil-stepper">
                <button
                  onClick={() => step(-1)}
                  disabled={!found}
                  aria-label="Previous alert"
                >
                  <ArrowLeft size={18} aria-hidden="true" />
                </button>
                <span data-testid="vigil-position">
                  {alert
                    ? `Alert ${position + 1} of ${scope.length}${filter ? ` in ${filter}` : ""}`
                    : "Loading alerts"}
                </span>
                <button
                  onClick={() => step(1)}
                  disabled={!found}
                  aria-label="Next alert"
                >
                  <ArrowRight size={18} aria-hidden="true" />
                </button>
              </div>
              {alert && found ? (
                <article aria-labelledby="vigil-alert-title">
                  <p className="vigil-alert-meta">
                    <span
                      className="vigil-severity"
                      data-severity={alert.severity}
                    >
                      <i aria-hidden="true" />
                      {titleCase(alert.severity)}
                    </span>
                    <span>{alert.control}</span>
                    <span>
                      {preciseClock(alert.time_start)} to{" "}
                      {preciseClock(alert.time_end)}
                    </span>
                  </p>
                  <h4 id="vigil-alert-title">{alert.title}</h4>
                  <p className="vigil-who">
                    Trader <strong>{alert.competitor}</strong>
                    {alert.counterparties.length > 0 &&
                      `, with ${alert.counterparties.join(", ")}`}
                  </p>
                  <p className="vigil-description">{alert.description}</p>
                  {catalogue?.[alert.control] && (
                    <p className="vigil-control-note">
                      <strong>What {alert.control} looks for</strong>
                      {catalogue[alert.control].description}
                    </p>
                  )}
                  <dl className="vigil-metrics">
                    {Object.entries(alert.metrics).map(([key, value]) => (
                      <div key={key}>
                        <dt>{metricLabel(key)}</dt>
                        <dd>{metricValue(value)}</dd>
                      </div>
                    ))}
                  </dl>
                  <p className="vigil-evidence">
                    <strong>Evidence</strong>
                    {alert.evidence.length ? (
                      <>
                        {alert.evidence.length === 1
                          ? "1 exchange event: "
                          : `${alert.evidence.length} exchange events: `}
                        {alert.evidence
                          .slice(0, EVIDENCE_SHOWN)
                          .map((sequence) => `#${sequence}`)
                          .join(", ")}
                        {alert.evidence.length > EVIDENCE_SHOWN &&
                          `, and ${alert.evidence.length - EVIDENCE_SHOWN} more`}
                      </>
                    ) : (
                      "No single event. This finding covers the session as a whole."
                    )}
                  </p>
                  <div className="vigil-rules">
                    <strong>Modelled on</strong>
                    <ul>
                      {alert.regulations.map((key) => {
                        const rule = found.report.regulations_cited[key];
                        // The last word travels with the arrow, so the arrow never
                        // wraps onto a line of its own.
                        const words = rule?.title.split(" ") ?? [];
                        const last = words.pop();
                        return (
                          <li key={key}>
                            {rule ? (
                              <a
                                href={rule.url}
                                target="_blank"
                                rel="noreferrer"
                              >
                                {words.length > 0 && `${words.join(" ")} `}
                                <span className="vigil-keep">
                                  {last}{" "}
                                  <ArrowUpRight size={13} aria-hidden="true" />
                                </span>
                                <span className="sr-only">
                                  {" "}
                                  (opens in a new tab)
                                </span>
                              </a>
                            ) : (
                              key
                            )}
                            {rule && <span>{rule.authority}</span>}
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                  <p className="vigil-alert-id">{alert.alert_id}</p>
                </article>
              ) : (
                <p className="vigil-loading" role="status">
                  <span className="loading-ring" /> Loading the example report
                </p>
              )}
            </div>
            <div
              className="vigil-verify"
              data-testid="vigil-verify"
              aria-labelledby="vigil-verify-title"
            >
              <h4 id="vigil-verify-title">Check it yourself</h4>
              <p>
                Your browser hashed the report it downloaded. These are its
                results, not a recording, and nothing is sent anywhere.
              </p>
              {found ? (
                <>
                  <ol className="vigil-checks">
                    <li
                      data-check="fingerprint"
                      data-ok={fingerprint === PUBLISHED_FINGERPRINT}
                    >
                      <div>
                        <strong>Report fingerprint</strong>
                        <Verdict ok={fingerprint === PUBLISHED_FINGERPRINT} />
                      </div>
                      <p>SHA-256 of the file, computed here</p>
                      <code>{fingerprint}</code>
                      <p>Published in the repository</p>
                      <code>{PUBLISHED_FINGERPRINT}</code>
                    </li>
                    <li data-check="root" data-ok={root === statedRoot}>
                      <div>
                        <strong>Alert root</strong>
                        <Verdict ok={root === statedRoot} />
                      </div>
                      <p>
                        Merkle root rebuilt here from all {alerts.length} alerts
                      </p>
                      <code>{root}</code>
                      <p>Root stated in the report</p>
                      <code>{statedRoot}</code>
                    </li>
                    <li data-check="proof" data-ok={proofOk}>
                      <div>
                        <strong>This alert's proof</strong>
                        <Verdict ok={proofOk} pending={!proofReady} />
                      </div>
                      <p>
                        {!proofReady || selected === null
                          ? "Rebuilding the path from this alert to the root."
                          : edited
                            ? `The ${proof!.path.length} hashes that linked this alert to the root no longer lead there from the edited copy.`
                            : `It is leaf ${selected + 1} of ${alerts.length} in the report's tree. ${proof!.path.length} hashes link it to the root, without revealing any other alert.`}
                      </p>
                    </li>
                  </ol>
                  <div className="vigil-tamper">
                    {edited ? (
                      <button onClick={() => setTampered(null)}>
                        <RotateCcw size={16} aria-hidden="true" /> Restore the
                        original
                      </button>
                    ) : (
                      <button
                        className="vigil-tamper-button"
                        onClick={applyTamper}
                        disabled={!proofReady}
                      >
                        Tamper with this alert
                      </button>
                    )}
                    <p data-testid="vigil-tamper-note">
                      {edited
                        ? `In a copy held only in this page, this alert's severity was changed from ${titleCase(edited.from)} to ${titleCase(edited.to)}. All three checks now fail.`
                        : "Change one word in a copy of the report and see what the checks make of it."}
                    </p>
                  </div>
                </>
              ) : (
                <p className="vigil-loading">
                  <span className="loading-ring" /> Waiting for the report
                </p>
              )}
            </div>
          </div>
        </>
      )}
      <p className="sr-only" role="status" data-testid="vigil-announcement">
        {announcement}
      </p>
    </div>
  );
}
