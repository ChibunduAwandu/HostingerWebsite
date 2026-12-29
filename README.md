# Chibundu Awandu / Engineering Portfolio

Chibundu Awandu's interactive engineering portfolio. A featured Apple case study explains his backend, AI agent tooling, and platform delivery work. It is followed by Vigil, a trade-surveillance project whose published example report the page replays and verifies in the browser, then the personal Perceive / Process / Act laboratory and a component explorer for one concept vehicle. Career evidence is explicitly separated from conceptual diagrams and third-party asset authorship.

## Experience

- Explore the Apple case study: trace one case workflow from a REST request or an AI agent's tool call, compare response logic before and after it was unified for three applications, and step an identity migration across four services. Outcomes come from the supplied 2026 resume; the diagrams are not internal Apple architecture. See [Apple experience notes](docs/APPLE_EXPERIENCE.md).
- Replay a real Vigil run: 66 alerts across ten controls on a simulated market, each with its evidence and the public rules it is modelled on. The browser recomputes the report's SHA-256 fingerprint, its Merkle root, and each alert's inclusion proof, and shows all three fail when one word of a copy is changed. See [Vigil section notes](docs/VIGIL.md).
- Follow the signal through three camera-linked stages, or explore each chapter manually. Drag a perception obstacle, interrupt simulated workers, and scrub a source-rigged pick/place cycle.
- Inspect, explode, isolate, hide, and search the 15 source-mesh assemblies of one concept vehicle.
- Orbit, zoom, switch viewing angles, and choose daylight or studio lighting. Scrolling over the 3D stage moves the page; zoom with the buttons, a pinch, or Ctrl/Command + scroll.
- Locally hosted assets/fonts, Meshopt geometry, WebP textures, demand rendering, and capped DPR. 3D code and models are requested only once the visitor scrolls near them.
- Employer-first introduction and experience links, a responsive 3D lab, keyboard controls, reduced motion, failed-model recovery, WebGL and no-JavaScript fallbacks.
- Resume-backed Apple, Splunk, and EcoCar experience; interactive illustrative failover sandbox.
- Server rack and motherboard are credited preview images, not interactive geometry. Their Sketchfab archives require a signed-in download before conversion can proceed.

These are public visual assets, not Chibundu's hardware designs or a complete disassembly guide. No passport/headshot is used. See [model notes](docs/MODEL_NOTES.md) and [asset research](docs/ASSET_RESEARCH.md).

## Development

Requires Node 22.18+ (tested with Node 26) and npm. The lab test imports TypeScript using Node's built-in type stripping.

```sh
npm ci
npm run dev -- --host 127.0.0.1 --port 4175
npm run build
npm run verify:layout
npm run verify:lab
npm run verify:a11y
npm run verify:apple
npm run verify:vigil
```

Each suite starts its own production preview of `dist/`, so build first and run them one at a time. Use `BASE_URL=https://example.com/ npm run verify:layout` for another target. Put `VERIFY_SLOWDOWN=4` in front of any of them to rehearse a slow machine: WebGL is rendered in software and each page's main thread runs four times slower, which is where waits that only hold on a fast computer, and motion that depends on the frame rate, fail first. On macOS they use installed Chrome; elsewhere run `npx playwright install --with-deps chromium`. Screenshots and JSON results go to ignored folders under `test-artifacts/`.

The layout suite uses port 4276; `TEST_CASE=mobile` runs one configuration. The ten configurations cover desktop, laptop, tablet, mobile, small mobile, landscape, reduced motion, unavailable WebGL, a failed model request, and disabled JavaScript. All 15 selectable assemblies are exercised on desktop. It also checks that scrolling passes through the 3D stage, that a view change glides and comes to rest, that the parts ease apart instead of being placed, and that auto-rotation carries on after a view preset. Results are in `test-artifacts/collection/`. Browser emulation is not a claim of physical-device testing or a measured 60 FPS guarantee.

The lab suite uses port 4277 and covers nine configurations. `CASE=mobile npm run verify:lab` selects one. Screenshots and results are in `test-artifacts/motion/`. It checks that no 3D code or model is requested before the lab is scrolled near, then camera-linked navigation, direct 3D dragging, rendered changes, failover/recovery, robot scrubbing/replay, the guided sequence, and inspector round trips. See [experience notes](docs/INTELLIGENCE_IN_MOTION.md).

The accessibility suite uses port 4278, with seven viewport/preference configurations and eight state scans each. It covers contrast, keyboard focus, 320 px reflow, text enlargement/spacing, selected-hover states, forced colors, and control sizing. Reports retain checks requiring manual review. See [design and accessibility decisions](docs/DESIGN_ACCESSIBILITY.md); these checks are not a WCAG certification.

The Apple suite uses port 4279. Nine configurations exercise the three case-study interactions, keyboard tabs, state/reset behavior, reflow, enlarged text, reduced motion, forced colors, and operation without WebGL. Five axe scans per configuration focus on the featured section; the separate accessibility suite still audits the whole page. `CASE=mobile npm run verify:apple` selects one configuration. Screenshots and reports go to `test-artifacts/apple/` and are retained by CI.

The Vigil suite uses port 4280 and nine configurations; `CASE=mobile npm run verify:vigil` selects one. It downloads the served report itself, checks its SHA-256 against the fingerprint published in the Vigil repository, and compares every headline figure, control lane, alert, and trader row on the page with it. It then steps and filters alerts, makes the page's one-word edit independently and compares the resulting hash, restores the original, drives the time slider and the replay, and runs four section-scoped axe scans per configuration. A ninth configuration blocks the report and checks the section fails politely. Results are in `test-artifacts/vigil/`.

## Asset Pipeline

The optimized GLBs are included, so a normal build does not require Python, MuJoCo, network downloads, or source conversions.

```sh
node scripts/fetch-assets.mjs
python3 -m venv test-artifacts/asset-venv
test-artifacts/asset-venv/bin/python -m pip install -r scripts/asset-requirements.txt
node scripts/prepare-assets.mjs
test-artifacts/asset-venv/bin/python scripts/build-panda-motion.py
node scripts/prepare-panda-motion.mjs
```

Upstream revisions are pinned. `public/models/manifest.json` records optimized file hashes and source node names. Full original license texts are in `public/licenses/`; conversion and grouping details are in model notes. Runtime never loads textures, fonts, decoders, or models from third-party CDNs.

`public/vigil/quickstart.json` is a byte-for-byte copy of `docs/examples/quickstart.json` from the [Vigil repository](https://github.com/ChibunduAwandu/vigil). The page checks its SHA-256 against the published fingerprint, so the file must never be reformatted; `.prettierignore` and `.gitattributes` keep tools away from it, and the Vigil suite fails if a single byte differs.

## Publishing

Production: [chibunduawandu.com](https://chibunduawandu.com). Keep the current hostname and SSL configuration.

The December 28, 2026 release was published with the [Hostinger CLI](https://github.com/hostinger/api-cli): `npm run build`, then `hostinger up dist --domain chibunduawandu.com --dry-run` to see the plan, and the same command with `--yes` in place of `--dry-run` to deploy. It replaces the whole document root with the contents of `dist/`: files from earlier releases are removed, and anything on the server that is not in `dist/` is lost, so list the server's files first. Hostinger keeps weekly file backups of the account. The CLI records the target in `.hostinger/site.json`, which Git ignores because it names the hosting account.

The repository's own script deploys over SSH instead. `scripts/deploy-hostinger.sh` requires `HOSTINGER_HOST`, `HOSTINGER_PORT`, `HOSTINGER_USER`, `HOSTINGER_PATH`, and optionally `HOSTINGER_KEY`. It checks the existing SSH known-hosts entry, backs up the site outside the document root, uploads only release files, retains old hashed assets, and atomically replaces `index.html` last. It then removes a short, fixed list of files that earlier releases shipped and this one no longer uses; the list is the `retired` array in the script, the script refuses to run if the release itself contains one of them, and `DEPLOY_DRY_RUN=1` names the ones present on the server without touching anything. No `rsync --delete`, DNS changes, or certificate changes are used. Restore the backup's index and overwritten or removed public files for rollback.

The GitHub workflow builds and verifies each main push, and can be started on any branch with `gh workflow run deploy.yml --ref <branch>`. It runs all five suites even when one fails, so a single run reports on each; any failure fails the job and withholds the build from publishing. Automatic deployment is opt-in via repository variable `HOSTINGER_DEPLOY_ENABLED=true` and secrets `HOSTINGER_SSH_KEY`, `HOSTINGER_KNOWN_HOSTS`, `HOSTINGER_HOST`, `HOSTINGER_PORT`, `HOSTINGER_USER`, `HOSTINGER_PATH`. Verify the host key out of band; never commit credentials. With no secrets configured, CI tests run but deployment is skipped.

The contact CTA opens an email composer; it does not fabricate a sent-message state. The first version's `contact.php` endpoint is no longer shipped and is on the retired list. The resume PDF is the supplied 2026 file, copied unchanged.
