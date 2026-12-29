# Apple experience as the centerpiece

December 28, 2026. Local implementation, not a publication record. This replaces the September 12, 2026 version of the case study, which was written from an earlier resume.

## Content and hierarchy

The primary introduction CTA, main work navigation, and experience index lead to the featured Apple section, which precedes the Vigil section and the 3D lab. Both `#engineer` and the `#work-apple` deep link resolve to this case study. Splunk and EcoCar remain in a separate earlier-experience section. The social preview features the first Apple diagram.

Source: the user-supplied 2026 resume, shipped unchanged as `public/Chibundu_Awandu_Resume.pdf`. Career claims are self-reported, not independently verified employer records. No passport/headshot, internal screenshots, confidential documentation, employer assets, or invented testimonials were used. No new external asset or API dependency was introduced.

The page states only what that resume states:

- Software Engineer, Backend Engineering, Austin, July 2024 to present. Owns Java and Spring Boot backend services for Apple's unified customer-support architecture, delivering AI-assisted conversation, summarization, and case-management capabilities from design through production.
- MCP integrations that expose enterprise APIs to AI agents, including OpenAPI-based tool generation and case workflows shared by REST and MCP.
- Reusable service modules, shared models, and configurable APIs; response logic unified for three customer-support applications, reducing duplication while each keeps its own behavior and independent deployment.
- Authentication and framework modernization with shared deployment patterns, and an identity migration across four services in five days.
- Service setup, logging, and resilience patterns codified into reusable AI developer tooling used by other engineers; the shared gateway extended to support external services.
- Scalability and operational resilience through distributed processing, performance engineering, and reliable integration.
- Cross-functional standardization of customer-support handoffs, with shared data contracts and tooling.

The three headline figures are 3 (applications on one response logic), 4 (services migrated), and 5 (days).

Claims the earlier resume made and this one does not were removed from the page, the no-JavaScript fallback, the metadata, and the social image: five streaming API endpoints, WebFlux, MongoDB, roughly 100 database round-trips, Java 25 / Spring Boot 4, OAuth2 and SLO monitoring, the organization-wide MCP talk, and "zero downtime". The Apple suite fails if any of the three stories shows one of them again.

The resume names the internal architecture. The page describes it as "Apple's unified customer-support architecture" and does not print the name; the linked PDF does. That is a deliberate default, not a decision the owner has confirmed, and it is a one-line change in `src/experience/AppleExperience.tsx`.

## Interactive explanation

**Agent tooling:** one case workflow with two entry points. Choose "Agent tool call / MCP" or "REST request" and advance a request through three steps: the caller sends it, the shared workflow handles it, and a tool result or a JSON response comes back. An OpenAPI description is shown as the source of the generated tools. Changing the entry point or pressing reset clears the trace.

**Shared platform:** a before/after switch. Before, the same response logic is written three times. After, one response logic serves three applications, each with its own configuration and its own deployment. The application names are placeholders, not Apple product names.

**Platform delivery:** migrate four services one at a time onto the new identity configuration using one shared deployment pattern, then reset. The resume-reported outcome, four services in five days, is shown separately below the diagram.

A "Beyond the diagrams" row carries the three resume items that have no diagram: engineering enablement, reliability, and cross-functional work.

Every diagram is labeled as conceptual. They show the pattern described in the resume, not Apple's internal topology, and expose no real tool names, endpoints, payloads, service names, commands, or credentials. They are semantic HTML/CSS, not another canvas. Their state remains usable without WebGL, and they send nothing to a server.

## Design and accessibility

Warm paper and graphite continue the existing portfolio language. A large typographic Apple heading, open metric row, and indexed story tabs establish hierarchy. Opaque node surfaces sit over a subtle technical grid, with restrained offset shadows distinguishing the backend boundary. Color is not the sole indicator: tabs have selected semantics and an underline; active paths have text and check marks.

Controls have a 44 px minimum project target and visible keyboard focus. Story tabs use roving focus with Left/Right/Home/End navigation. Discrete results are exposed as status messages. There is no autoplay or decorative animation in the Apple section. Container queries reflow diagrams based on available width and root text size.

Solid-color contrast ratios measured for the September version still apply to the styles that remain: secondary text on the diagram board **5.64:1**, secondary text on the backend node **8.54:1**, and focus green on the board **6.86:1**. Disabled-control text retains **4.70:1** even though disabled controls are exempt from minimum contrast.

The JavaScript-disabled page includes the main Apple outcomes and resume access. Detailed source boundaries remain visible below the interactive case study and in its captions.

## Verification

Run `npm run build`, then `npm run verify:apple`, `npm run verify:vigil`, `npm run verify:a11y`, `npm run verify:lab`, and `npm run verify:layout`, one at a time. The Apple suite starts its own production preview on port 4279 and retains screenshots, axe violations, incomplete checks, and pass IDs under ignored `test-artifacts/apple/`.

The nine Apple configurations are desktop 1440 px, tablet 768 px, mobile 390 px, reflow 320 px, 200% root text size, increased text spacing, reduced motion, forced colors, and unavailable WebGL. Each checks the section order (Apple, then Vigil, then the lab), the three figures, the role, the source note, and the resume link; traces a request through both entry points and checks that changing the entry point resets it; switches the platform view both ways; migrates all four services and resets; exercises arrow/Home/End focus with wrap-around; and checks minimum targets, text overflow, node/narrative separation, browser errors, the absence of network writes, and the absence of retired claims. Five states per configuration receive section-scoped axe scans with no rule exclusions. The whole-page suite remains separate and has no region exclusions.

The forced-colors configuration failed on the September version with black text reported on dark backgrounds. That was a test artifact, not a page defect: Chrome stops painting emulated forced colors after a screenshot taller than the viewport while still reporting the media query as matching, and the suite took such a screenshot before its second scan. The suites now re-apply the emulation before every scan and take viewport-sized screenshots in that configuration.

Browser emulation uses Chrome on macOS. Automated checks do not constitute WCAG certification or physical-device testing. Native browser zoom, VoiceOver/NVDA, actual high-contrast themes, Safari, Firefox, and physical iOS/Android devices still need human verification. No production push, deployment, DNS change, or SSL change is part of this implementation.
