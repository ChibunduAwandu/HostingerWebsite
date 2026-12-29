import { Component, useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowUpRight } from "lucide-react";
import VigilBoard from "./VigilBoard";
import "./vigil.css";

const REPOSITORY = "https://github.com/ChibunduAwandu/vigil";
const EXAMPLE_REPORT = `${REPOSITORY}/blob/main/docs/examples/quickstart.md`;

/** A fault while drawing the report must not take the rest of the page down with it. */
class BoardBoundary extends Component<
  { children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? (
      <p className="vigil-failed" role="alert">
        The interactive report could not be shown here.{" "}
        <a href={EXAMPLE_REPORT} target="_blank" rel="noreferrer">
          Read the same report on GitHub
        </a>
        .
      </p>
    ) : (
      this.props.children
    );
  }
}

/**
 * Headline figures of the example run. They are printed here so the section reads before the
 * report loads; scripts/verify-vigil.mjs checks each one against the report itself.
 */
export const RUN_FACTS = [
  ["652,491", "exchange events in one simulated 15-minute match"],
  ["10", "configurable surveillance controls checked against every trader"],
  ["66", "alerts raised, across seven of the ten controls"],
  ["1,393", "reported trades reconciled against the replay, none in dispute"],
] as const;

export default function VigilSection({
  reducedMotion,
}: {
  reducedMotion: boolean;
}) {
  const root = useRef<HTMLElement>(null);
  // The report is fetched once the section is within two screens, so it is ready on arrival.
  const [near, setNear] = useState(false);
  useEffect(() => {
    if (near || !root.current) return;
    const observer = new IntersectionObserver(
      ([entry]) => entry.isIntersecting && setNear(true),
      { rootMargin: "200% 0px" },
    );
    observer.observe(root.current);
    return () => observer.disconnect();
  }, [near]);
  return (
    <section
      className="vigil-section"
      id="vigil"
      tabIndex={-1}
      ref={root}
      aria-labelledby="vigil-title"
    >
      <header className="vigil-header">
        <div>
          <span className="vigil-eyebrow">
            Personal project / June 2023–present
          </span>
          <h2 id="vigil-title">
            Vigil<span aria-hidden="true">.</span>
          </h2>
        </div>
        <div className="vigil-role">
          <p>
            <strong>Trade surveillance and compliance</strong>Python · Kafka ·
            Solidity
          </p>
          <a href={REPOSITORY} target="_blank" rel="noreferrer">
            Read the code on GitHub <ArrowUpRight size={17} />
            <span className="sr-only"> (opens in a new tab)</span>
          </a>
        </div>
      </header>
      <p className="vigil-introduction">
        A surveillance pipeline for a simulated exchange. It rebuilds the order
        books from the event stream, checks every trader against ten
        configurable compliance controls, and produces an audit report that
        anyone can verify.
      </p>
      <dl className="vigil-facts" aria-label="The example run in numbers">
        {RUN_FACTS.map(([figure, meaning]) => (
          <div key={figure}>
            <dt>{meaning}</dt>
            <dd>{figure}</dd>
          </div>
        ))}
      </dl>
      <p className="vigil-run-note">
        Below is the example run published in the repository: nine simulated
        traders, three trading normally and six scripted to misbehave. Vigil
        flagged all six and raised nothing against the other three. Pick an
        alert to read its evidence, then check the report's integrity yourself.
      </p>
      <BoardBoundary>
        <VigilBoard near={near} reducedMotion={reducedMotion} />
      </BoardBoundary>
      <div className="vigil-ledger">
        <h3>How it works</h3>
        <article>
          <span>Stream recovery</span>
          <h4>Nothing counted twice. Nothing silently missing.</h4>
          <p>
            A Python and Kafka pipeline deduplicates events, detects missing
            ones, and recovers after a restart.
          </p>
        </article>
        <article>
          <span>Surveillance</span>
          <h4>The order book, rebuilt from the stream.</h4>
          <p>
            Vigil reconstructs the order books, then evaluates each trader
            against ten controls whose thresholds live in one configuration
            file.
          </p>
        </article>
        <article>
          <span>Audit integrity</span>
          <h4>A report that cannot be quietly edited.</h4>
          <p>
            Report hashes and Merkle proofs can be registered through a Solidity
            smart contract, giving a tamper-evident record that a command-line
            tool verifies. This example was not anchored on a public chain.
          </p>
        </article>
        <article>
          <span>Regulatory context</span>
          <h4>Rules change. The pipeline watches.</h4>
          <p>
            It collects regulatory updates automatically, so a report can carry
            the ones relevant to the controls that ran.
          </p>
        </article>
      </div>
      <div className="vigil-strategies">
        <span>Strategy research</span>
        <p>
          The project also holds the trading strategies I wrote for the same
          simulator: mean-reversion, momentum, and moving-average strategies
          sized with the Kelly Criterion, which improved simulated trading
          performance by 15%, and an AdaBoost model that improved trade-decision
          accuracy by 20%. Both figures are from my resume and from simulation,
          not live trading.
        </p>
      </div>
      <p className="vigil-source-note">
        Vigil is a personal research prototype built around Optiver's Ready
        Trader Go exchange simulator. It is not affiliated with or endorsed by
        Optiver. The market is simulated; alerts are review signals, not
        determinations of misconduct or regulatory compliance, and the rules
        cited are an engineering cross-reference, not legal advice.{" "}
        <a href={EXAMPLE_REPORT} target="_blank" rel="noreferrer">
          Read the full example report
          <span className="sr-only"> (opens in a new tab)</span>
        </a>{" "}
        or{" "}
        <a
          href={`${REPOSITORY}/blob/main/docs/CONTROLS.md`}
          target="_blank"
          rel="noreferrer"
        >
          the ten controls
          <span className="sr-only"> (opens in a new tab)</span>
        </a>
        .
      </p>
    </section>
  );
}
