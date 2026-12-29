import { useState } from "react";
import {
  ArrowDown,
  ArrowRight,
  ArrowUpRight,
  Check,
  FileJson,
  RotateCcw,
} from "lucide-react";
import {
  agentPhase,
  appleStories,
  MIGRATED_SERVICES,
  migrationPhase,
  type AppleStory,
  type EntryPoint,
} from "./apple.data";

function FlowLink({ active = false }: { active?: boolean }) {
  return (
    <div
      className={`apple-flow-link ${active ? "is-active" : ""}`}
      aria-hidden="true"
    >
      <ArrowRight size={20} />
    </div>
  );
}

function AgentStudy() {
  const [entry, setEntry] = useState<EntryPoint>("mcp");
  const [step, setStep] = useState(0);
  return (
    <div
      className="apple-study"
      data-testid="apple-agent-study"
      data-step={step}
      data-entry={entry}
    >
      <div className="apple-board-heading">
        <span>Entry-point study / REST and MCP</span>
        <span className="apple-concept-label">Conceptual diagram</span>
      </div>
      <div
        className="apple-mode-switch"
        role="group"
        aria-label="Example entry point"
      >
        {(["mcp", "rest"] as const).map((value) => (
          <button
            key={value}
            aria-pressed={entry === value}
            onClick={() => {
              setEntry(value);
              setStep(0);
            }}
          >
            {value === "mcp" ? "Agent tool call / MCP" : "REST request"}
          </button>
        ))}
      </div>
      <figure className="apple-request-figure">
        <div className="apple-request-path">
          <div
            className={`apple-node apple-client ${step === 1 ? "is-active" : ""}`}
          >
            <span className="apple-node-label">Caller</span>
            <div className="apple-client-glyph" aria-hidden="true">
              <i />
              <i />
              <i />
            </div>
            <strong>
              {entry === "mcp" ? "AI agent" : "Support application"}
            </strong>
            <span>{entry === "mcp" ? "Calls a tool" : "Sends a request"}</span>
          </div>
          <FlowLink active={step >= 1} />
          <div className="apple-service-stack">
            <div
              className={`apple-node apple-service ${step >= 2 ? "is-active" : ""}`}
            >
              <span className="apple-node-label">Service boundary</span>
              <strong>Shared case workflow</strong>
              <span>Java / Spring Boot</span>
              <div className="apple-ports" aria-hidden="true">
                {(["rest", "mcp"] as const).map((value) => (
                  <i
                    key={value}
                    className={step >= 1 && entry === value ? "is-active" : ""}
                  >
                    {value === "rest" ? "REST" : "MCP"}
                  </i>
                ))}
              </div>
              <span className="apple-port-caption">
                One workflow, two entry points
              </span>
            </div>
            <div className="apple-persistence">
              <FileJson size={18} aria-hidden="true" />
              <span>
                <strong>OpenAPI description</strong>Source of the generated
                tools
              </span>
            </div>
          </div>
          <FlowLink active={step >= 3} />
          <div
            className={`apple-node apple-response ${step >= 3 ? "is-active" : ""}`}
          >
            <span className="apple-node-label">Output</span>
            <strong>{entry === "mcp" ? "Tool result" : "JSON response"}</strong>
            <span>{step === 3 ? "Result returned" : "Awaiting result"}</span>
          </div>
        </div>
        <figcaption>
          Shows the pattern from my resume, not Apple's internal topology. It
          does not expose real tool names, endpoints, or payloads.
        </figcaption>
      </figure>
      <div className="apple-trace-controls">
        <button
          className="apple-primary-control"
          onClick={() => setStep((value) => Math.min(3, value + 1))}
          disabled={step === 3}
        >
          Advance request <ArrowRight size={17} />
        </button>
        <button onClick={() => setStep(0)} disabled={step === 0}>
          <RotateCcw size={16} /> Reset request
        </button>
        <span className="apple-step-count">Step {step} / 3</span>
      </div>
      <p className="apple-live-status" role="status">
        {agentPhase(step, entry)}
      </p>
    </div>
  );
}

function PlatformStudy() {
  const [view, setView] = useState<"before" | "after">("after");
  const unified = view === "after";
  return (
    <div
      className="apple-study"
      data-testid="apple-platform-study"
      data-view={view}
    >
      <div className="apple-board-heading">
        <span>Response logic / before & after</span>
        <span className="apple-concept-label">Conceptual diagram</span>
      </div>
      <div
        className="apple-mode-switch"
        role="group"
        aria-label="Compare before and after unification"
      >
        <button
          aria-pressed={view === "before"}
          onClick={() => setView("before")}
        >
          Before
        </button>
        <button
          aria-pressed={view === "after"}
          onClick={() => setView("after")}
        >
          After
        </button>
      </div>
      <figure className="apple-profile-figure">
        <div className="apple-deploy-origin">
          <span className="apple-node-label">
            {unified ? "Shared core" : "No shared core"}
          </span>
          <strong>
            {unified
              ? "One response logic"
              : "The same logic, written three times"}
          </strong>
          <span>
            {unified
              ? "Reusable modules, shared models, configurable APIs"
              : "Each application carried its own copy"}
          </span>
        </div>
        <div className="apple-release-paths">
          {["A", "B", "C"].map((name) => (
            <div
              className={`apple-release-path ${unified ? "is-active" : ""}`}
              key={name}
            >
              <span className="apple-release-line" aria-hidden="true" />
              <div>
                <strong>Application {name}</strong>
                <span>
                  {unified
                    ? "Own configuration. Deploys independently."
                    : "Own copy of the response logic"}
                </span>
              </div>
              <span aria-hidden="true">
                {unified ? <Check size={20} /> : "-"}
              </span>
            </div>
          ))}
        </div>
        <figcaption>
          Illustrates the unification described in my resume. The application
          names are placeholders, not Apple product names.
        </figcaption>
      </figure>
      <p className="apple-live-status" role="status">
        {unified
          ? "After: one response logic serves all three applications. Each keeps its own behavior through configuration and still deploys independently."
          : "Before: the response logic was duplicated across the three applications."}
      </p>
    </div>
  );
}

function DeliveryStudy() {
  const [migrated, setMigrated] = useState(0);
  return (
    <div
      className="apple-study"
      data-testid="apple-delivery-study"
      data-migrated={migrated}
    >
      <div className="apple-board-heading">
        <span>Identity migration / one service at a time</span>
        <span className="apple-concept-label">Conceptual diagram</span>
      </div>
      <figure className="apple-profile-figure">
        <div className="apple-deploy-origin">
          <span className="apple-node-label">Shared pattern</span>
          <strong>One deployment pattern</strong>
          <span>The same steps for every service</span>
        </div>
        <div className="apple-release-paths">
          {Array.from({ length: MIGRATED_SERVICES }, (_, i) => (
            <div
              className={`apple-release-path ${i < migrated ? "is-active" : ""}`}
              key={i}
            >
              <span className="apple-release-line" aria-hidden="true" />
              <div>
                <strong>Service {i + 1}</strong>
                <span>
                  {i < migrated
                    ? "New identity configuration"
                    : "Previous identity configuration"}
                </span>
              </div>
              <span aria-hidden="true">
                {i < migrated ? <Check size={20} /> : "-"}
              </span>
            </div>
          ))}
        </div>
        <figcaption>
          Illustrates the migration described in my resume. It does not expose
          real service names, commands, credentials, or endpoints.
        </figcaption>
      </figure>
      <div className="apple-trace-controls">
        <button
          className="apple-primary-control"
          onClick={() =>
            setMigrated((value) => Math.min(MIGRATED_SERVICES, value + 1))
          }
          disabled={migrated === MIGRATED_SERVICES}
        >
          Migrate next service <ArrowRight size={17} />
        </button>
        <button onClick={() => setMigrated(0)} disabled={migrated === 0}>
          <RotateCcw size={16} /> Reset migration
        </button>
        <span className="apple-step-count">
          {migrated} / {MIGRATED_SERVICES} migrated
        </span>
      </div>
      <p className="apple-live-status" role="status">
        {migrationPhase(migrated)}
      </p>
      <div className="apple-migration-proof">
        <p>
          Resume-reported outcome <strong>Identity migration</strong>
        </p>
        <dl>
          <div>
            <dt>Services</dt>
            <dd>4</dd>
          </div>
          <div>
            <dt>Days</dt>
            <dd>5</dd>
          </div>
        </dl>
      </div>
    </div>
  );
}

export default function AppleExperience({
  resumeHref,
}: {
  resumeHref: string;
}) {
  const [story, setStory] = useState<AppleStory>("agents");
  const content = appleStories.find((item) => item.id === story)!;
  return (
    <section
      className="apple-experience"
      id="engineer"
      tabIndex={-1}
      aria-labelledby="apple-title"
    >
      <div id="work-apple" tabIndex={-1}>
        <header className="apple-header">
          <div>
            <span className="apple-eyebrow">
              Featured experience / July 2024–present
            </span>
            <h2 id="apple-title">
              Apple<span aria-hidden="true">.</span>
            </h2>
          </div>
          <div className="apple-role">
            <p>
              <strong>Software Engineer</strong>Backend Engineering · Austin, TX
            </p>
            <a href={resumeHref} target="_blank" rel="noreferrer">
              Read my resume <ArrowUpRight size={17} />
              <span className="sr-only"> (PDF, opens in a new tab)</span>
            </a>
          </div>
        </header>
        <p className="apple-introduction">
          I own Java and Spring Boot backend services for Apple's unified
          customer-support architecture, delivering AI-assisted conversation,
          summarization, and case-management capabilities from design through
          production.
        </p>
        <dl
          className="apple-outcomes"
          aria-label="Selected Apple outcomes from my resume"
        >
          <div>
            <dt>Customer-support applications on one unified response logic</dt>
            <dd>3</dd>
          </div>
          <div>
            <dt>Backend services taken through an identity migration</dt>
            <dd>4</dd>
          </div>
          <div>
            <dt>Days to complete that migration</dt>
            <dd>5</dd>
          </div>
        </dl>
        <div
          className="apple-story-tabs"
          role="tablist"
          aria-label="Apple engineering stories"
        >
          {appleStories.map((item, i) => (
            <button
              key={item.id}
              id={`apple-tab-${item.id}`}
              role="tab"
              aria-controls="apple-story-panel"
              aria-selected={story === item.id}
              tabIndex={story === item.id ? 0 : -1}
              onClick={() => setStory(item.id)}
              onKeyDown={(event) => {
                const next =
                  event.key === "ArrowRight"
                    ? (i + 1) % appleStories.length
                    : event.key === "ArrowLeft"
                      ? (i + appleStories.length - 1) % appleStories.length
                      : event.key === "Home"
                        ? 0
                        : event.key === "End"
                          ? appleStories.length - 1
                          : null;
                if (next === null) return;
                event.preventDefault();
                setStory(appleStories[next].id);
                (
                  event.currentTarget.parentElement?.children[
                    next
                  ] as HTMLButtonElement
                )?.focus();
              }}
            >
              <span aria-hidden="true">0{i + 1}</span>
              {item.label}
              <ArrowDown size={16} aria-hidden="true" />
            </button>
          ))}
        </div>
        <div
          className="apple-story-panel"
          id="apple-story-panel"
          role="tabpanel"
          aria-labelledby={`apple-tab-${story}`}
          data-story={story}
        >
          <div className="apple-story-copy">
            <h3>{content.title}</h3>
            <p>{content.description}</p>
            <div className="apple-outcome-note">
              <span>Resume-reported outcome</span>
              <strong>{content.outcome}</strong>
              <p>{content.detail}</p>
            </div>
            <ul
              className="apple-stack"
              aria-label="Technologies and techniques"
            >
              {content.stack.map((tech) => (
                <li key={tech}>{tech}</li>
              ))}
            </ul>
          </div>
          {story === "agents" ? (
            <AgentStudy />
          ) : story === "platform" ? (
            <PlatformStudy />
          ) : (
            <DeliveryStudy />
          )}
        </div>
        <div className="apple-contribution-ledger">
          <h3>Beyond the diagrams</h3>
          <article>
            <span>Engineering enablement</span>
            <h4>Patterns other engineers reuse</h4>
            <p>
              I codified service setup, logging, and resilience patterns into
              reusable AI developer tooling used by other engineers, and
              extended the shared gateway to support external services.
            </p>
          </article>
          <article>
            <span>Reliability</span>
            <h4>Built to scale and stay up</h4>
            <p>
              I strengthened the scalability and operational resilience of
              customer-support platforms through distributed processing,
              performance engineering, and reliable integration across backend
              services.
            </p>
          </article>
          <article>
            <span>Cross-functional work</span>
            <h4>One contract for every handoff</h4>
            <p>
              I led the standardization of customer-support handoffs,
              establishing shared data contracts and tooling that aligned
              product and engineering teams across multiple applications.
            </p>
          </article>
        </div>
        <p className="apple-source-note">
          Experience and outcome figures are self-reported in my resume. The
          interactive diagrams are my own explanatory models, not Apple
          documentation, internal screenshots, live systems, or an
          Apple-endorsed presentation.
        </p>
      </div>
    </section>
  );
}
