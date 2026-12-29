# Vigil station

Vigil is Chibundu's personal trade-surveillance project, and the fourth station of the site. It links to the public repository, [ChibunduAwandu/vigil](https://github.com/ChibunduAwandu/vigil).

## Sources

Two sources, kept apart on the page:

- **The 2026 résumé** supplies the paragraph that describes the project.
- **The repository's published example report** supplies every alert, trader, control, rule and number shown in the station. Nothing in it is typed in by hand.

`public/vigil/quickstart.json` is a byte-for-byte copy of `docs/examples/quickstart.json` at repository commit `ec3cc04`: 60,617 bytes, SHA-256 `899390c1b7bf7339b520018762da8fa415d161a6627f739108d52cd7a83734e8`, the fingerprint published in the repository's `docs/examples/README.md`. The run it records is a 15-minute match on Optiver's Ready Trader Go simulator with nine automated traders, three baseline and six deliberately abusive: 652,491 exchange events, ten controls, 66 alerts, and six traders flagged.

## What the station shows

**The street.** The match is laid out as a street running away from the visitor: time goes down it, bids stand on the left and asks on the right. The towers are an illustration of order-book depth, generated in code. They are not the recorded book: the report carries findings, not the event stream, and the page says so.

**The markers.** Each of the 66 alerts stands where it happened, in a lane for its control, as tall as its severity. They are real: positions, times, severities and titles are read from the report.

**The sweep.** On arrival a line of light crosses the match in about nine seconds and the alerts are found as it passes. "Replay the sweep" runs it again. With motion off, everything is simply found.

**The alert card.** Severity, title, control, trader, time into the match, the report's description and the public rules the control is modelled on. Previous and Next step through the alerts in the order they happened; a click on a marker opens it.

**Check the proof.** Computed in the visitor's browser with WebCrypto: the alert's own bytes are hashed, the sibling hashes of its audit path are folded in one at a time (drawn climbing to the root over the street), and the result is compared with the root the report publishes. "Edit the alert" changes the alert's severity in a copy held only in the page; checking again then fails. Nothing is stored or sent.

## How the verification works

`src/vigil/report.ts` is a port of the repository's `src/vigil/chain/merkle.py` (RFC 6962 / RFC 9162 over SHA-256): a leaf is `SHA-256(0x00 || alert)`, a node is `SHA-256(0x01 || left || right)`, and a tree splits at the largest power of two below its size.

Vigil hashes each alert's canonical JSON. JavaScript cannot reproduce that by re-serializing parsed JSON, because it prints numbers differently from Python (`134500.0` becomes `134500`). The published file is exactly its own canonical serialization, so the page instead hashes each alert's bytes as they appear in the file, located by a small byte-level scanner. The edit demonstration changes those bytes directly for the same reason.

The browser suite (`scripts/verify-site.mjs`) does not trust the page's implementation. It downloads the served report itself, checks its SHA-256 against the published fingerprint, rebuilds the Merkle root with its own code, works out how many hashes the opening alert's proof needs, confirms that the same one-word edit changes the root, and only then compares what the page says with those answers.

## What is not claimed

- Vigil is a research prototype for a simulated market. Its alerts are review signals, not determinations of misconduct or of regulatory compliance. The mapping from controls to rules is an engineering cross-reference, not legal advice. The project is not affiliated with or endorsed by Optiver.
- This example was not anchored on a public chain, and the page does not contact one. A proof that holds shows the alert is in the report as served; the suite's fingerprint check shows the served file is the published one. Neither says anything further about the file.
- The Kafka pipeline, the regulatory-update collector and the Solidity registry are not run in the browser. Only the report's hashes are recomputed.

The site's Credits panel carries the same statements.

## If the report cannot be loaded

The report is fetched as the visitor approaches the station. If it cannot be loaded, or is not the report, the panel says so in plain words and links to the repository; the rest of the site is unaffected. Without WebGL the card and the proof still work, without the street.
