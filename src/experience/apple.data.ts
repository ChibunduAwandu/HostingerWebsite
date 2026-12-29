export type AppleStory = "agents" | "platform" | "delivery";
export type EntryPoint = "rest" | "mcp";

/** How many backend services the identity migration in my resume covered. */
export const MIGRATED_SERVICES = 4;

// Every description, outcome, and figure below restates a line of my resume.
export const appleStories = [
  {
    id: "agents",
    label: "Agent tooling",
    title: "One case workflow, open to applications and AI agents.",
    description:
      "I developed Model Context Protocol (MCP) integrations that expose enterprise APIs to AI agents, including OpenAPI-based tool generation and case workflows shared between REST and MCP.",
    outcome: "Enterprise APIs exposed to AI agents",
    detail:
      "Tools are generated from OpenAPI descriptions, and REST and MCP share the same case workflows.",
    stack: ["Java", "Spring Boot", "MCP", "OpenAPI"],
  },
  {
    id: "platform",
    label: "Shared platform",
    title: "Three applications. One response logic.",
    description:
      "I designed reusable service modules, shared models, and configurable APIs, and unified the response logic for three customer-support applications.",
    outcome: "Unified response logic for three customer-support applications",
    detail:
      "Duplication went down while each application kept its own behavior and its own deployment.",
    stack: ["Reusable modules", "Shared models", "Configurable APIs"],
  },
  {
    id: "delivery",
    label: "Platform delivery",
    title: "Four services. Five days.",
    description:
      "I led authentication and framework modernization across backend services, introducing shared deployment patterns along the way.",
    outcome: "An identity migration across four services in five days",
    detail:
      "Part of the same modernization that introduced the shared deployment patterns.",
    stack: ["Authentication", "Framework modernization", "Deployment patterns"],
  },
] as const;

export function agentPhase(step: number, entry: EntryPoint) {
  if (step === 0)
    return "Ready. Advance the illustrative request one step at a time.";
  if (step === 1)
    return entry === "rest"
      ? "A support application sends a REST request."
      : "An AI agent calls a tool that was generated from the API's OpenAPI description.";
  if (step === 2)
    return "The shared case workflow handles it. The same workflow serves both entry points.";
  return entry === "rest"
    ? "The application receives a JSON response. Reset to compare the agent's path."
    : "The agent receives a tool result. Reset to compare the REST path.";
}

export function migrationPhase(migrated: number) {
  if (migrated === 0)
    return "No service has moved yet. Advance the illustrative migration one service at a time.";
  if (migrated < MIGRATED_SERVICES)
    return `${migrated} of ${MIGRATED_SERVICES} services use the new identity configuration. Each one follows the same shared pattern.`;
  return `All ${MIGRATED_SERVICES} services use the new identity configuration. The migration this illustrates took five days.`;
}
