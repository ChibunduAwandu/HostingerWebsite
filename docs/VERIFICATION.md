# Collection Verification

## December 28, 2026 update

Tested with installed Chrome on macOS. This update was published to chibunduawandu.com on December 28, 2026, straight from the working tree, and committed afterwards; CI has not run on it. Everything below this section records the September 12, 2026 release; where the two differ, this section describes the current code.

What changed:

- The explorer holds one model, the concept vehicle. The layout suite exercises its 15 assemblies and no longer switches exhibits; the no-WebGL and failed-model cases check the vehicle's preview. The check for clipped robot geometry went with the robots.
- Choosing a view now glides the camera for about a second, paced by the clock, and auto-rotation resumes when it arrives. A zoom pressed in mid-flight changes the flight's course instead of being dropped.
- The model's parts now ease to their places. Pressed from rest, "Explode model" used to place every part in its first frame, because a demand-rendered frame reports the whole pause before it as its duration.
- A view change or reset now cancels whatever turn the controls still owe from a drag. Damping pays that off a share per frame, so on a slow device it outlasted the flight and carried the camera past the view.
- The lab's 3D mounts only when it is within one screen of the viewport. The lab suite first asserts that no Three.js chunk or model has been requested and no canvas mounted, then scrolls to it. The accessibility suite scrolls to it before waiting for it, and waits for the Vigil report so its whole-page scans cover that section loaded.
- The Apple suite was rewritten for the new studies ([notes](APPLE_EXPERIENCE.md)) and a Vigil suite added ([notes](VIGIL.md)).
- Forced colors: Chrome stops painting emulated forced colors after a screenshot taller than the viewport while still matching the media query, which made axe report contrast failures no visitor could see. The Apple, Vigil, and accessibility suites re-apply the emulation before every scan. The September forced-colors failure in the Apple suite was this artifact.
- Selectors that became ambiguous once the page gained a second slider, a second Vigil link, and a second reduced-motion note were scoped by name or section.

### Motion checks

The layout suite has five checks for the explorer's motion. Each was run against a build with its fix removed and failed as intended; the last fails only in the slow rehearsal described below, because a fast machine pays the debt off before it shows.

| Check                                                              | Failure when the fix is removed                                       |
| ------------------------------------------------------------------ | --------------------------------------------------------------------- |
| A view change takes about a second, then holds still               | "The Side view took 0.08 s to reach; a glide takes about one second"  |
| A zoom pressed in mid-flight still arrives zoomed                  | "A zoom pressed during a view change was lost"                        |
| The model is still turning after a preset is chosen while rotating | "Auto-rotation stalled after a view preset was chosen"                |
| The parts take time to separate                                    | "The parts separated in 17 ms; they should ease apart, not be placed" |
| A reset straight after a drag leaves the camera at rest            | "Scrolling past the stage moved the model" (slow rehearsal only)      |

### Rehearsing a slow machine

`VERIFY_SLOWDOWN=4` in front of any suite command makes Chrome render WebGL in software and runs each page's main thread four times slower. It approximates a hosted CI runner; it is not one.

The first rehearsal failed in two suites. The layout suite found the camera drifting after a reset, which was the damping defect above. The lab suite timed out waiting for its guided sequence, which is paced by timers and simply runs longer on a slow machine. Both were hidden by waits that only hold on a fast computer, so the waits changed:

- After a camera move the layout suite waits for the stage's own count of completed flights instead of a fixed delay.
- Zoom checks wait until the stage has shown the same picture for about a second.
- The lab suite allows a minute for each step of the guided sequence and the robot cycle, and asserts only that the step is reached.
- Picture comparisons poll until the picture changes instead of sampling once after a short pause.

The lab suite also gained the 12 px text check in each chapter, which the other four suites already had.

### Results

On the final build at normal speed: TypeScript and Vite build pass; layout 10 of 10 configurations; lab 9 of 9; accessibility 56 scans with zero violations; Apple 45 scans with zero violations; Vigil 33 scans with zero violations. The five suites take about 8 minutes on an M2 Max.

On the same build under the slow rehearsal the counts are the same. Layout, lab, and Vigil each passed twice; accessibility and Apple passed once on this build and once on the one before it. A slow pass takes about 25 minutes, 9 to 11 of them in the lab suite, where each configuration presses a slider key 150 times and every press redraws the scene in software.

The Vigil suite failed once in the rehearsal before its pause check was corrected. The readout is drawn one render behind the replay's clock, so on a slow machine its last step can land just after Pause, and the check sampled it too early. It now waits for the readout to stop and then requires it to stay. Run against a build whose replay loop is never cancelled, the corrected check fails with "The replay kept running after Pause".

No stylesheet declares a font size under 12 px, and all five suites measure rendered text against that floor.

Defects the suites caught while this update was written, all fixed: the two motion defects above; a pressed-and-hovered Vigil lane label at 1.99:1 contrast; stepper buttons shrinking below 44 px and the trader table overflowing at 320 px; the header navigation overflowing under widened text spacing once it had a fourth link, and that link's 28 px target.

Build output: application entry 223 KB (70 KB gzip), stylesheet 67 KB (13 KB gzip), lab scene 32 KB, explorer 26 KB, shared 3D helpers 262 KB, Three.js 700 KB, car model 3.4 MB, robot-arm animation 0.6 MB, Vigil report 61 KB. Vite still reports its large-chunk advisory for Three.js.

First-visit weight, measured in Chrome with no network delay: before any scrolling a 1440 x 900 desktop makes 10 requests for 428 KB of decoded content and an emulated Pixel 7 makes 9 for 367 KB, with no canvas and no 3D code or model. The desktop figure includes the 61 KB Vigil report, which is fetched once that section is within two screens. Reaching the lab adds about 4.4 MB (Three.js, the 3D helpers, the lab scene, and the car model).

The September build, measured the same way on the live site just before this update replaced it: 15 requests and 4.7 MB on the desktop, 13 requests and 4.6 MB on the phone, with Three.js, the explorer, and the car model all requested on arrival.

`npm audit --omit=dev` reports one advisory, in `cross-spawn`, which `@react-three/drei` lists through `cross-env`. It is a Node process helper and is not in the browser bundle. The full audit lists four more, all in build and test tooling (`vite`, `sharp`, `semver`, `source-map-js`). No dependency version was changed in this update; `npm audit fix` would move Vite, so it wants its own build and verification pass.

### Deployment

Published on December 28, 2026 with the Hostinger CLI: `hostinger up dist --domain chibunduawandu.com`, first with `--dry-run`. It replaces the whole document root. Before it ran, the server's folder was listed through Hostinger's API: it held only files from earlier builds of this repository, with no `.htaccess` or other hidden file, and Hostinger's weekly backup of December 24 holds that state.

Checked on the live site afterwards:

- The page is the new build. Of its 39 files, 38 are byte-identical to the build the suites passed. The 39th, `social-preview.png`, is re-encoded by Hostinger's CDN on the way out; decoded, all 756,000 pixels match.
- The server's file list holds those 39 files and nothing else. The 13 retired files and three sampled bundles from older builds return 404.
- Plain HTTP redirects to HTTPS.

`scripts/deploy-hostinger.sh` was not used. Its removal of retired files has only been run against a local scratch folder, never over SSH, so its first real use should be a dry run.

### Not covered

Safari, Firefox, physical phones, screen readers, and real high-contrast themes.

CI has not run on this update, and four of the five suites have never run in CI at all. Only the layout suite has, in its September form, where it took 13 minutes on the hosted runner. The run for the last pushed commit failed in that suite and its logs have expired. The rehearsal above is the nearest local substitute, so the first CI run needs watching; the workflow can be started on a branch with `gh workflow run deploy.yml --ref <branch>` before anything reaches `main`.

Two changes to the workflow make that first run more useful. Every suite now runs even when an earlier one fails, so one run reports on all five, where the September failure in the layout suite hid the other three. A failed suite still fails the job, and the build is then not offered for publishing. The verify job's time limit was raised from 20 to 90 minutes; each suite has its own timeouts, so the limit only guards against a runner that stops responding.

## September 12, 2026 record

The subsequent employer-facing redesign and its accessibility testing are recorded in [design and accessibility decisions](DESIGN_ACCESSIBILITY.md), with the later [featured Apple case study](APPLE_EXPERIENCE.md) documented separately. The production observations below describe the earlier published release.

This records the original collection release and its regression suite, which also passes with the new laboratory. The later local Intelligence in Motion implementation and its additional nine-configuration suite are described in [the experience notes](INTELLIGENCE_IN_MOTION.md). Build sizes and Hostinger observations below refer to the earlier published collection, not an assertion that the new laboratory has been deployed.

September 12, 2026. Production build tested with installed Chrome on macOS. This is browser emulation, not physical mobile-device certification.

### Automated Checks

The full ten-configuration suite passed: 1440x1000 desktop, 1280x720 laptop, 768x1024 tablet, 390x844 mobile, 320x568 small mobile, 844x390 landscape, reduced motion, no WebGL, failed GLB request with recovery to another exhibit, and JavaScript disabled.

Checks include all four model loads on desktop/mobile; 62 unique source assemblies selected, isolated, and hidden on desktop; keyboard separation; search/empty results/reset; viewing presets; studio lighting; rotation controls; source-dialog focus return; failover/recovery simulation; resume response/PDF signature; email destination; image loading; no horizontal overflow, overlapping main panels, or overlapping controls; and browser/network errors. Separate desktop regression coverage verifies pointer picking and drag-to-orbit through changed rendered pixels. Desktop and mobile coverage also verifies that a wheel or swipe over the stage scrolls the page without moving the model, that Ctrl + wheel and the zoom buttons do zoom it, and that no visible text falls below 12 px. A targeted no-WebGL regression switches exhibits and confirms a static preview rather than a stuck loading overlay.

Generated screenshots and machine-readable results are in ignored `test-artifacts/collection/`, with targeted checks in `test-artifacts/pointer/` and `test-artifacts/fallback-switch/`. CI reruns the suite and retains verification artifacts for seven days.

### Visual Review

Assembled and exploded views were inspected for the car and robots, including mobile captures. Visual inspection caught and corrected quantized-attribute deformation that a successful TypeScript build alone could not catch. A final review also corrected upper-edge clipping of fully exploded robot links; the test now checks the top image band for clipped geometry. Model switching retains one Canvas to avoid false context-loss failures. The updated resume was rendered and checked as one page. The 1200x630 social image is a screenshot of the actual local application in a dedicated capture layout.

### Build and Release

- TypeScript and Vite production build pass.
- Production dependency audit reports zero known vulnerabilities.
- Application entry: approximately 174 KB uncompressed / 56 KB gzip.
- Lazy 3D module: approximately 285 KB; separate Three.js chunk: approximately 700 KB. Vite still reports its large-chunk advisory.
- Four GLBs together: approximately 5 MB; only the selected model is downloaded. No measured universal FPS guarantee is asserted.
- Hostinger dry run validates the allowlisted release and preserves document-root permissions, existing configuration, and prior assets. Deployment creates an external backup and switches the index last.

### Boundaries

No real contact email is sent during automated testing. The visible contact CTA is a mailto link. The failover study is a UI simulation, not backend infrastructure testing. Robot poses are static source poses with illustrative assembly motion, not physical dynamics or model inference. Rack and motherboard are licensed previews pending signed-in model downloads. Safari, Firefox, and real iOS/Android devices have not been tested in this run.

Hostinger can present an automatic browser-check page on the first visit. The initial live mobile run completed its interactions but its strict error check flagged that page's 403 and favicon response. Hosting security was not disabled. `WARMUP_BROWSER=1` allows a normal first navigation to complete the host's automatic check before measuring a subsequent visit in the same browser session; warmed-session results must not be described as first-visit results. No CAPTCHA is solved or bypassed.
