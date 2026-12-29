# Verification

What `npm run verify` checks, how to run it, and what the last run showed.

## Running it

```sh
npm run build
npm run verify                      # every configuration, about eleven minutes on a fast laptop
CASE=phone npm run verify           # one configuration (comma-separate for several)
PART=devices npm run verify         # one of the seven parts CI runs side by side
VERIFY_BROWSER=webkit npm run verify           # the same in Safari's engine
BASE_URL=https://example.com/ npm run verify   # another deployment; skips the build-weight check
VERIFY_SLOWDOWN=4 CASE=desktop npm run verify  # rehearse a slow machine (Chrome only)
```

The suite (`scripts/verify-site.mjs`) serves `dist/` itself on port 4276, so build first, do not rebuild while it runs, and run one suite at a time. On macOS it drives installed Chrome with the GPU; elsewhere it uses Playwright's Chromium with software WebGL (`npx playwright install --with-deps chromium`). Screenshots of every chapter, the axe reports and `results.json` go to `test-artifacts/site/`, which Git ignores and CI keeps for a week. A sweep that finds a layout problem saves the screen and the chapter's boxes as they were at that moment (`<sweep>-<size>-<chapter>.jpg` and `.boxes.json`).

A configuration reports everything it found in its chapters at once, with the step that stopped it if one did, so one run is enough to see what needs fixing.

Against a live host that puts a browser check in front of a first automated visit, as Hostinger's CDN does, add `WARMUP_BROWSER=1`: each configuration then opens the page once and waits eight seconds before it starts judging.

## What is checked

**Before any browser opens**

- The Vigil report: the suite downloads the served file, compares its SHA-256 with the fingerprint published in the Vigil repository, rebuilds the Merkle root with its own code, works out how many hashes the opening alert's proof needs, and confirms that a one-word edit changes the root. The page is later compared with these answers, not with its own.
- Build weight: scripts, styles, fonts and the car model against budgets; that the link-preview image the page names is in the build and under 300 kB; and that nothing from the old site is still shipped.

**Twelve devices and settings**

| Configuration    | Window     | Notes                                                           |
| ---------------- | ---------- | --------------------------------------------------------------- |
| desktop          | 1440 × 900 | every control, by button and by clicking the 3D scene; keyboard |
| laptop           | 1280 × 720 | plus the proof                                                  |
| tablet           | 820 × 1180 | touch                                                           |
| tablet-landscape | 1180 × 820 | touch                                                           |
| phone            | 390 × 844  | touch; every control by button, and a tap on the 3D road        |
| small-phone      | 320 × 568  | touch                                                           |
| landscape-phone  | 844 × 390  | touch                                                           |
| reduced-motion   | 1440 × 900 | the camera cuts, the scenes stand still and say so              |
| forced-colors    | 1280 × 800 | Windows high-contrast emulation                                 |
| no-webgl         | 1440 × 900 | the page without its scene; the proof still works               |
| no-javascript    | 1280 × 800 | the plain summary in `index.html`                               |
| frame-rate       | 1440 × 900 | the browser's frames rationed; see below                        |

In each of the first ten, for each of the six chapters:

- the opening curtain lifts, the scene is running (or the page says it cannot), and there is exactly one canvas;
- the chapter's heading is the right one and the résumé link is on screen;
- layout, judged from boxes on the screen: no sideways scrolling; every word and control inside the window; nothing that needs scrolling inside the chapter as it arrives; no words under the header's controls; no control covered by, or overlapping, another; targets at least 24 px, or 40 px on touch;
- the same again with the chapter's folded copy unfolded ("About this work", "About this scene"), where the words may scroll in place but their box must be in reach;
- no rendered text under 12 px;
- an axe scan with the WCAG 2 A/AA, 2.1 A/AA, 2.2 AA and best-practice rules and no exclusions;
- the scene is really drawn (the picture has a spread of brightness with the page's words hidden) and differs from the previous chapter's, so the camera has travelled.

Then the controls. The suite presses each one and waits for the outcome the page announces to screen readers:

- **Perception**: the overlay switches off and on (and with the P key); someone sent across is counted, the car gives way and then drives on; a click on the road (desktop) or a tap on it (phone) sends another.
- **Production AI**: a request sent as an application and one sent as an agent are both answered by the shared workflow; four services migrate one at a time and the migration starts over; on desktop the same by clicking an application, the agent and a service in the scene.
- **Resilience**: the first run of the fix changes 48 servers, the second changes nothing, four knocked out of line are the only four the third run changes; a server switched off by button, and on desktop by clicking it, is counted.
- **Markets**: the sweep finds all 66 alerts and the six flagged traders; the card shows the report's own title, trader and time for the opening alert; the proof holds with the number of hashes the suite worked out; after "Edit the alert" it fails; restored, it holds again; Next and Previous move through the alerts; on desktop a click on a marker in the scene opens its alert; the sweep replays.
- Buttons that are busy (the fix, the proof, the sweep) keep keyboard focus while they work.
- Pause motion stops the scenes and disables what needs them; Play brings them back.
- The credits open as a dialog with focus inside, carry the required statements and working licence links, pass their own axe scan, close on Escape and return focus to the button.
- Contact links point where they should.
- Clicks in the scene are made the way a person makes them: the pointer sweeps back and forth until the hint beside it offers the action, waits for the camera (which leans toward the pointer) to settle, and clicks only if the offer still stands.
- On the touch configurations, a finger dragged up the screen scrolls the page, whether it starts on the scene or on the words (Chrome only: real touch input needs its protocol).
- On desktop, a full Tab walk: the skip link comes first, every control is reached in chapter order, each shows a focus outline of at least 2 px and is on screen when focused.

Throughout, any console error, page error, failed request, response of 400 or more, or request to another origin fails the configuration. So does a second download of the car model in one page load, or a font file other than the two the weight budget counts.

**The frame-rate watch**

The page lowers its own quality when a device cannot keep up (`src/world/World.tsx`). `frame-rate` takes over the page's animation frames before it starts. First it hands them on unevenly, about 26 a second, as a struggling device draws them: the page must step down to its lightest scene, still draw it, and report no errors on the way. Then it gives an even thirty a second, as a phone in a low-power mode does: the page must keep the scene it started with. The suite reads back the gaps it really gave; on a machine too slow to be given an even thirty, the second half is skipped and the result line says so.

**Four sweeps of window sizes**

One page is resized through common windows and judged on layout alone, folded and unfolded, in every chapter. `window-sizes` covers eighteen laptop and monitor windows from 1024 × 640 to 3440 × 1300; `phone-sizes` covers twelve upright phone and tablet screens from 320 × 568 to 1080 × 1920, including the short viewports a phone browser leaves when its own bars are showing (375 × 553, 390 × 664). Each runs again with motion off (`-still`), because the paused notes take room of their own.

## Other browsers

`VERIFY_BROWSER=webkit` runs the suite in Playwright's build of WebKit, the engine inside Safari (`npx playwright install webkit` first). `VERIFY_BROWSER=firefox` is accepted too, after `npx playwright install firefox`, but has never completed a run: see the last run below. Results go to `test-artifacts/site-webkit/` or `test-artifacts/site-firefox/`, beside Chrome's. Four things differ:

- `forced-colors` is skipped in WebKit, which has no such mode.
- The finger-drag check is skipped outside Chrome.
- In WebKit the keyboard walk presses Option+Tab. Plain Tab skips links and buttons in Safari unless the visitor has turned on "Press Tab to highlight each item on a webpage"; Option+Tab reaches them either way.
- Firefox has no phone emulation, so there a phone is a small window with a touch screen.

It is the same engine as Safari, not the same browser: see "Not covered".

## Rehearsing a slow machine

`VERIFY_SLOWDOWN=4` makes Chrome render WebGL in software and runs each page's main thread four times slower; the suite stretches its waits to match. It is slow itself: allow nine minutes for `desktop` alone. It is a rehearsal of a hosted CI runner and a mild one: GitHub's runner draws about two frames a second where the rehearsal draws nine, and `desktop` takes 24 to 45 minutes there. CI itself sets `VERIFY_PATIENCE=3`, which stretches the waits without slowing anything further.

## In CI

The workflow (`.github/workflows/deploy.yml`) checks formatting and builds once, then runs the suite on that build in seven parts, each a job of its own: `desktop`, `devices` (the six other screens), `settings` (reduced motion, forced colours, no WebGL, no JavaScript and the rationed frame rate) and the four sweeps. A hosted runner has no GPU, so Chromium draws the scene in software there, and everything that waits on a frame slows down with it. As one job the suite would need over two hours.

Runners are not equally fast, and each job gets its own. In the four runs of 29 December `desktop` took 24 minutes twice, 39 once and 45 once, and a `phone-sizes` job that took 10 and 12 minutes in two runs was still going after 16 in a third. So every wait in the suite is stretched by `VERIFY_PATIENCE`, which the workflow sets to 3, and that includes the limit on a single tap or click (otherwise Playwright's own 30 seconds). An error in a sweep names the window size and the chapter it happened at.

The parts are named in the suite's own table of configurations (`part:`); a configuration that names none is a part by itself. The workflow asks the suite for the list (`node scripts/verify-site.mjs --parts`) and starts a job for each, so a new configuration is tested in CI without the workflow changing. `PART=devices npm run verify` runs one part here.

The jobs are pinned to `ubuntu-24.04`. Playwright installs its browser only on the Ubuntu releases it knows, and 1.60, the version in `package-lock.json`, does not know 26.04, which `ubuntu-latest` now is. Newer versions do (1.66.1 lists it); move the pin and Playwright together.

## Last run

29 December 2026, on the uncommitted working tree of the `threejs-world` branch: macOS 27.3 on an Apple M2 Max, Node 26, Playwright 1.60.

| Configuration      | Chrome 159  | WebKit 26.4 (Playwright) |
| ------------------ | ----------- | ------------------------ |
| desktop            | pass, 118 s | pass, 103 s              |
| laptop             | pass, 34 s  | pass, 37 s               |
| tablet             | pass, 25 s  | pass, 25 s               |
| tablet-landscape   | pass, 24 s  | pass, 23 s               |
| phone              | pass, 73 s  | pass, 68 s               |
| small-phone        | pass, 25 s  | pass, 24 s               |
| landscape-phone    | pass, 26 s  | pass, 25 s               |
| reduced-motion     | pass, 11 s  | pass, 14 s               |
| forced-colors      | pass, 19 s  | skipped                  |
| no-webgl           | pass, 7 s   | pass, 10 s               |
| no-javascript      | pass, 0 s   | pass, 0 s                |
| frame-rate         | pass, 26 s  | pass, 27 s               |
| window-sizes       | pass, 105 s | pass, 105 s              |
| window-sizes-still | pass, 45 s  | pass, 49 s               |
| phone-sizes        | pass, 85 s  | pass, 84 s               |
| phone-sizes-still  | pass, 51 s  | pass, 51 s               |

- **Chrome: all 16 configurations passed**, in about eleven minutes. Each of the ten that walk the chapters left 6 axe checks undecided, for a person.
- **WebKit: all 15 it runs passed.** The frame-rate case reported 6 of 330 frames off the beat; at 8 it would have skipped its second half.
- **Firefox: not run.** Playwright's Firefox would not start from the sandboxed shell these runs were made in (a macOS sandbox error at launch), so nothing is known about it.
- Weight: a first visit downloads 2.81 MB (scripts 376 kB compressed, the car 2.29 MB, fonts 142 kB, styles 9 kB).
- The report: 66 alerts, root `3988a684e5…`, and its SHA-256 matched the published fingerprint.
- Slowed machine (`VERIFY_SLOWDOWN=4`, where the page draws about nine frames a second and settles on its lightest scene): desktop passed in 524 s and phone in 181 s. `frame-rate` passed in 116 s with its second half skipped, as it reports when a machine cannot be given an even thirty.
- After the full runs the suite's way of clicking in the scene was changed (item 9 below). Only `desktop` clicks in the scene, so it was run again with the change: Chrome 127 s, WebKit 115 s and the slowed machine above, all passing. The table shows the full runs.
- The link-preview image was retaken after these runs. The rebuilt `dist/` was compared with the one that was run: every other file is byte-identical.
- Deployed to chibunduawandu.com the same day, from commit `70a4a41`. Every file of the build was then fetched from the live address: 26 of 27 are byte-identical, and the link-preview image is the same 1200 × 630 picture recompressed by the host's CDN (114 kB). Files only the old site had return 404.
- Against the live address (`BASE_URL`, with `WARMUP_BROWSER=1`), `desktop` and `phone` passed in Chrome (131 s, 82 s) and in WebKit (123 s, 77 s). The other configurations were not run there.
- On GitHub the suite ran four times on 29 December, on `ubuntu-24.04` runners with the Chromium 148 that Playwright 1.60 installs, software WebGL and `VERIFY_PATIENCE=3`:
  - As one job (`9cbcc2a`) it was cancelled at the job's 90-minute limit. The twelve configurations it reached all passed: desktop in 2340 s, laptop 342 s, tablet 303 s, tablet-landscape 257 s, phone 480 s, small-phone 153 s, landscape-phone 208 s, reduced-motion 277 s, forced-colors 187 s, no-webgl 16 s, no-javascript 0 s and frame-rate 107 s. The four sweeps were not reached, so the suite was split into parts (see "In CI").
  - In parts (`cac2475`) fifteen configurations passed and `phone-sizes` failed 16 minutes in, on a slow runner (item 10 below).
  - The run on `main` after the merge (`46391d6`) passed all sixteen, and so did the run on `a3b016f`, which carries the fix for item 10. Each took 26 minutes, and neither published anything: the deploy job is skipped while `HOSTINGER_DEPLOY_ENABLED` is unset.
  - In all four `frame-rate` skipped its second half, as it reports when a machine cannot be given an even thirty: every frame it sampled on a runner came off the beat.

The three runs in parts, in seconds:

| Configuration      | `cac2475`        | `main` (`46391d6`) | `a3b016f` |
| ------------------ | ---------------- | ------------------ | --------- |
| desktop            | 2696             | 1437               | 1452      |
| laptop             | 235              | 278                | 212       |
| tablet             | 207              | 249                | 188       |
| tablet-landscape   | 172              | 207                | 166       |
| phone              | 311              | 380                | 283       |
| small-phone        | 115              | 131                | 107       |
| landscape-phone    | 147              | 171                | 133       |
| reduced-motion     | 177              | 215                | 179       |
| forced-colors      | 132              | 155                | 131       |
| no-webgl           | 15               | 15                 | 15        |
| no-javascript      | 0                | 0                  | 0         |
| frame-rate         | 88               | 92                 | 85        |
| window-sizes       | 671              | 780                | 786       |
| window-sizes-still | 546              | 774                | 569       |
| phone-sizes        | failed after 989 | 694                | 623       |
| phone-sizes-still  | 588              | 966                | 956       |

What the runs behind this build caught, all since fixed:

1. On a 320 px phone the name ran off the right edge. The type now scales with the width.
2. Under 370 px the home link had no name for a screen reader, because its text was hidden. It is now hidden from sight only.
3. On a phone held sideways (844 × 390) two panels needed scrolling as they arrived, and unfolding "About this work" in Markets pushed the panel off the screen. The paddings are tighter there and the alert card scrolls in place.
4. In the short viewports a phone browser leaves (320 × 568, 375 × 553) the sheet outgrew its space once motion was paused. The read-outs fold behind "About this work" there.
5. Four font subsets the page never uses were downloaded as the scene started. The suite now fails on any font file beyond the two it budgets for.
6. The link-preview image was 392 kB. It is a 156 kB JPEG now, and the suite checks the file the page names.
7. In WebKit the car model was downloaded twice: the preload hint that Chrome matches to the loader's request was not matched there. The first script now starts one download and the scene reads it; the suite fails on a second request.
8. In WebKit, closing the credits left keyboard focus on the page, because Safari does not focus a button that is clicked. The page now hands focus back itself.
9. On the slowed machine the click on an alert marker missed every time. This one was the suite's fault, not the page's: the camera leans toward the pointer, the suite's pointer jumped across the scene at the start of each row, and a far-off marker that slid under it during the lean was gone before a slow machine could click. The sweep now runs back and forth and clicks only what is still under the pointer once the camera has settled.
10. On GitHub the one `phone-sizes` job that landed on a slow runner stopped at a tap that took more than 30 seconds, 16 minutes into the sweep, where the screens are largest and a frame takes longest to draw. The suite's fault again: that was Playwright's own limit for a single action, the one wait `VERIFY_PATIENCE` did not stretch. It does now, and an error in a sweep says which size and chapter it came from, which this one did not.

One finding from that job is not explained. Earlier in the same sweep the Perception sheet was reported as hiding 3 px as it arrived at 390 × 844, where it is about 410 px tall under a limit of 780. It has not happened again: not in the two runs on GitHub since, and not here with the sweep slowed to a runner's pace, in Chrome and in the Chromium version the runner uses. The finding now states its numbers (what the box holds, its limit, the window, how far the chapter has faded in, and the part that reaches lowest) and the sweep saves the chapter's boxes with it, so a second occurrence will say what overflowed.

Two more were found by looking, not by the suite, in contact sheets of the opening shot taken over 36 seconds: every twenty seconds or so someone crossed the road right past the camera and filled the frame, and the road's fine grain glittered. Nobody steps out unprompted during the opening shot now, a figure the camera comes right up to dissolves, and the road's highlights are filtered where its grain is smaller than a pixel.

## Not covered

- Safari itself, on a Mac or an iPhone. Playwright's WebKit is the same engine on a desktop GPU without Safari around it: its toolbar that collapses as you scroll, Low Power Mode, the memory limits of a phone and the keyboard settings of a real Mac are not in it. The page's handling of the first two (the pinned part of each chapter follows the visible height; a screen held to thirty frames keeps its quality) is written from how Safari is documented to behave and checked only by simulation.
- Physical phones. Touch, pixel density and window sizes are emulated on a desktop GPU, so nothing here says how fast the scene runs on a real handset. What the page does when frames arrive badly is checked; whether they do is not.
- Screen readers. Names, roles, live regions and focus are checked; how the page actually reads in VoiceOver, NVDA or TalkBack is not.
- Real high-contrast themes. Chrome's forced-colours emulation is checked.
- Automated checks are not WCAG certification. Each axe scan also lists checks it could not decide (contrast over the moving scene, mostly); they are counted in the output and left for a person.
