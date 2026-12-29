import { Click, Lede, Note, Panel } from "../../ui/Panel";
import { world } from "../../world/quality";
import { useStore } from "../../world/store";
import { migrateNext, platform, send, SERVICE_COUNT } from "./state";

/** Copy, controls and live read-outs for the gateway. */
export function PlatformPanel() {
  const { rest, mcp, yoursRest, yoursMcp, migrated } = useStore(
    platform,
    (s) => s,
  );
  const motion = useStore(world, (s) => s.motion);
  const live = useStore(world, (s) => s.webgl !== "none");
  const done = migrated >= SERVICE_COUNT;

  return (
    <Panel>
      <p className="eyebrow">
        <span>02</span> Production AI · Apple · 2024–present
      </p>
      <h2 id="platform-title" className="title" tabIndex={-1}>
        One workflow, open to applications and AI agents.
      </h2>
      <Lede>
        I own Java and Spring Boot backend services for Apple's unified
        customer-support architecture, delivering AI-assisted conversation,
        summarization, and case-management capabilities from design through
        production. My Model Context Protocol integrations expose enterprise
        APIs to AI agents, with tools generated from OpenAPI descriptions and
        case workflows shared between REST and MCP.
      </Lede>
      {live && (
        <dl className="readouts readouts--inline" aria-hidden="true">
          <div>
            <dt>Over REST</dt>
            <dd>
              <b>{rest}</b>
            </dd>
          </div>
          <div>
            <dt>Over MCP</dt>
            <dd>
              <b>{mcp}</b>
            </dd>
          </div>
          <div>
            <dt>Migrated</dt>
            <dd>
              <b>{migrated}</b> / {SERVICE_COUNT}
            </dd>
          </div>
          <div className="readouts__state">
            <dt>Answered by</dt>
            <dd>One shared workflow</dd>
          </div>
        </dl>
      )}
      {live ? (
        <>
          <div className="actions">
            <button
              type="button"
              className="btn btn--on"
              disabled={!motion}
              onClick={() => send("app")}
            >
              Send as an application
            </button>
            <button
              type="button"
              className="btn"
              disabled={!motion}
              onClick={() => send("agent")}
            >
              Send as an AI agent
            </button>
            <button type="button" className="btn" onClick={() => migrateNext()}>
              {done ? "Start the migration over" : "Migrate a service"}
            </button>
          </div>
          {motion ? (
            <Note>
              Or <Click /> an application, the agent or a service in the scene.
              This is the shape of the work, with no Apple internals: three
              applications share one response logic, and the identity migration
              covered four services in five days.
            </Note>
          ) : (
            <p className="note note--state">
              Motion is paused. Press Play motion to send requests through.
            </p>
          )}
        </>
      ) : (
        <p className="note note--state">
          The live gateway needs WebGL, which this browser has switched off.
        </p>
      )}
      {/* Only what the visitor did is announced: the background traffic never stops. */}
      <p className="sr-only" role="status">
        {yoursRest + yoursMcp > 0
          ? `The shared workflow has answered ${yoursRest} of your requests over REST and ${yoursMcp} over MCP. `
          : ""}
        {migrated} of {SERVICE_COUNT} services on the new identity.
      </p>
    </Panel>
  );
}
