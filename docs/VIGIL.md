# Vigil section

December 28, 2026. Local implementation, not a publication record.

## Content and sources

Vigil is Chibundu's personal trade-surveillance project. The section sits directly after the Apple case study and is linked from the main navigation and the experience index (`#vigil`). It links to the public repository, [ChibunduAwandu/vigil](https://github.com/ChibunduAwandu/vigil).

Two sources, kept apart on the page:

- **The 2026 resume** supplies the project description, the "How it works" notes, and the strategy-research figures (a 15% simulated improvement and 20% better trade-decision accuracy). Those are self-reported and come from simulation, not live trading; the page says so.
- **The repository's published example report** supplies every number, alert, trader, control, and rule shown on the board. Nothing on the board is typed in by hand.

`public/vigil/quickstart.json` is a byte-for-byte copy of `docs/examples/quickstart.json` at repository commit `ec3cc04`: 60,617 bytes, SHA-256 `899390c1b7bf7339b520018762da8fa415d161a6627f739108d52cd7a83734e8`, the fingerprint published in the repository's `docs/examples/README.md`. The run it records is a 15-minute match on Optiver's Ready Trader Go simulator with nine automated traders, three baseline and six deliberately abusive: 652,491 exchange events, ten controls, 66 alerts across seven of those controls, six traders flagged, and 1,393 trade reports reconciled with no discrepancies.

## Interaction

**Timeline.** One lane per control, in the report's own order. Each alert is a mark placed by its time window and colored by severity. A lane's label is a toggle button that narrows the stepper to that control; controls that raised nothing are plain text. The marks are pointer shortcuts only: they are out of the tab order and hidden from assistive technology, because the Previous and Next buttons reach every alert.

**Replay.** Plays the match clock in 18 seconds, with alerts appearing as they were raised, and a slider scrubs to any second. It animates the alert timeline, not an order book. The report holds findings rather than the event stream, the repository does not publish full recordings, and the site does not run Optiver's AGPL-licensed simulator.

**Alert detail.** Severity, control, time window, trader and counterparties, the report's description, what the control looks for (from the report's rulebook), the alert's metrics, the sequence numbers of the exchange events behind it, the public rules the control is modelled on (titles, authorities, and links from the report), and the alert id.

**Check it yourself.** Three checks computed in the visitor's browser with WebCrypto:

1. The SHA-256 of the downloaded file against the fingerprint published in the repository.
2. The Merkle root rebuilt from all 66 alerts against the root stated inside the report.
3. The selected alert's inclusion proof, walked back to that root.

"Tamper with this alert" changes one word, the alert's severity, in a copy held only in the page, and reruns the checks. All three fail. "Restore the original" or moving to another alert discards the copy. Nothing is stored or sent.

**Who was flagged.** A table of the nine traders from the report: alert count, controls triggered, and the exchange's own verdict.

## How the verification works

`src/vigil/report.ts` is a port of the repository's `src/vigil/chain/merkle.py` (RFC 6962 / RFC 9162 over SHA-256): a leaf is `SHA-256(0x00 || alert)`, a node is `SHA-256(0x01 || left || right)`, and a tree splits at the largest power of two below its size.

Vigil hashes each alert's canonical JSON. JavaScript cannot reproduce that by re-serializing parsed JSON, because it prints numbers differently from Python (`134500.0` becomes `134500`). The published file is exactly its own canonical serialization, so the page instead hashes each alert's bytes as they appear in the file, located by a small byte-level scanner. The tamper demonstration edits those bytes directly for the same reason.

During development the port was compared with the Python reference on this report: the fingerprint, the root, all 66 leaves, and all 66 proofs agreed, and each of 66 one-word edits changed the fingerprint and the root and broke the original proof. That comparison script is not part of this repository. The standing checks are in `scripts/verify-vigil.mjs`, described below.

## What is not claimed

- Vigil is a research prototype for a simulated market. Its alerts are review signals, not determinations of misconduct or of regulatory compliance. The mapping from controls to rules is an engineering cross-reference, not legal advice. The project is not affiliated with or endorsed by Optiver.
- This example was not anchored on a public chain, and the page does not contact one. A matching fingerprint shows the served file is the published file; it says nothing further about the file.
- The Kafka pipeline, the regulatory-update collector, and the Solidity registry described under "How it works" are not run in the browser. Only the report's hashes are recomputed.
- The strategy figures are from the resume and from simulation.

## Design and accessibility

The section uses the portfolio's paper, graphite, and green tokens and the 12 px type floor. Severity is never color alone: the detail names it in text and the key sits under the timeline. Controls keep the 44 px project target; the rule links are at least 24 px tall.

Pressed lane filters set their own hover colors. The site-wide button hover color would otherwise put dark green text on the dark pressed surface (1.99:1); the first accessibility run of this section caught that.

The replay is disabled under reduced motion, with a note pointing to the slider. Discrete changes are announced through a status region. In forced-colors mode the marks, the playhead, and the severity swatches opt out of forced adjustment and use system colors so they remain visible. On a narrow screen the trader table becomes one short block per trader; explicit table roles keep its meaning for a screen reader after that restyling.

The report is fetched only once the section is within two screens of the viewport. If it cannot be loaded or is not the report, the board says so in plain words and links to the same report on GitHub. The rest of the page is unaffected, and an error boundary keeps any fault in this section from blanking the page.

## Verification

Run `npm run build` and then `npm run verify:vigil`. The suite starts its own production preview on port 4280; `CASE=mobile` selects one configuration and `BASE_URL` another server. Screenshots, axe reports, and results go to ignored `test-artifacts/vigil/`, which CI retains.

Nine configurations: desktop 1440 px, tablet 768 px, mobile 390 px, reflow 320 px, 200% root text size, increased text spacing, reduced motion, forced colors, and an unavailable report.

The suite reads the served report without the page's help and asserts that:

- its SHA-256 is the published fingerprint;
- the four headline figures, the ten lanes (both the built-in list shown before the report arrives and the list shown after), each lane's alert count, and the trader table equal the report;
- every alert it stops on shows the report's title, description, severity, trader, metrics, evidence, rule links, and id, and the stepper walks the alerts in the order they were raised;
- the fingerprint and root the page displays equal the values Node computes with its own SHA-256 and its own RFC 6962 tree, and on desktop all 66 proofs verify;
- after "Tamper with this alert", the fingerprint and root the page displays equal those of the same one-word edit made independently in Node, all three checks fail, and restoring or moving on returns them to passing;
- the slider and the replay raise 0 to 66 alerts, the replay finishes or pauses, and it is disabled under reduced motion;
- there are no browser errors and no request other than GET.

Four states per configuration (ready, lane filter pressed and hovered, tampered, traders open) receive section-scoped axe scans with WCAG 2 A/AA, 2.1 A/AA, 2.2 AA, and best-practice tags and no rule exclusions, along with target-size, overflow, and 12 px text checks. The whole-page accessibility suite also scans this section in its loaded state.

Browser emulation uses Chrome on macOS. Automated checks are not WCAG certification. Screen readers, real high-contrast themes, Safari, Firefox, and physical phones still need a human check.
