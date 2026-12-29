# Chibundu Awandu / Engineering Portfolio

Chibundu Awandu's portfolio, built as one continuous 3D world. Scrolling drives a camera along a road through four stations, each a running picture of a system he has worked on, and each one answers back.

| Station          | Work                                  | What you can do                                                                                                                                               |
| ---------------- | ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 01 Perception    | EcoCAR EV Challenge, 2022–2023        | Ride behind a car on a night street, switch on what it sees (boxes, track numbers, a bird's-eye view), and send someone across the road to watch it give way. |
| 02 Production AI | Apple, 2024–present                   | Send a request as an application or as an AI agent and watch both reach the same workflow; migrate four services to a new identity.                           |
| 03 Resilience    | Splunk and Apple                      | Switch a server off and watch its requests move to the neighbours; run a fix across 48 servers, then run it again and see it change nothing.                  |
| 04 Markets       | Vigil, personal project, 2023–present | Walk a recorded match as a street of order-book depth, open any of 66 real alerts, and check its Merkle proof in the browser. Edit the alert and it fails.    |

A résumé link stays on screen throughout, and the last chapter is contact.

## What is real and what is illustration

The street, the gateway and the server hall are simulations written for this page. They show the shape of the work and contain no employer data; the gateway in particular shows no Apple systems. The figures quoted in the text are the ones in the 2026 résumé.

The Vigil station is the exception. `public/vigil/quickstart.json` is a byte-for-byte copy of the example report in the [Vigil repository](https://github.com/ChibunduAwandu/vigil), and the proof is computed in the visitor's browser with WebCrypto. See [the Vigil notes](docs/VIGIL.md).

The same statements are in the site's Credits panel, with the asset credits.

## How it is built

Vite, React 18, TypeScript, three.js through React Three Fiber, and `postprocessing` for bloom, grain and tone mapping.

- **One canvas behind the page.** `src/world/World.tsx` is a fixed full-screen canvas. The page over it is ordinary HTML: tall chapters whose words stay pinned while the camera moves (`src/ui/Chapter.tsx`). Scrolling is native; nothing hijacks the wheel.
- **The camera** (`src/world/CameraRig.tsx`) reads the scroll position as a chapter number and flies between hand-set shots. On an upright screen it stands further back and the words move to a sheet under the scene.
- **Layouts.** Three, chosen by the window's shape rather than by device: wide and tall shows everything; a laptop-sized window draws the type in and folds each station's note behind a button; an upright screen (or a very short window) folds the paragraph too. The rules are in `src/styles/site.css`, and the camera switches at the same 6:5 aspect ratio.
- **Stations** live in `src/stations/<name>/`. Each has a state file with no drawing in it (the simulation), a scene file that draws that state, and a panel with the words, buttons and read-outs. Every 3D interaction has a matching button, so nothing needs a mouse.
- **Shared kit** in `src/world/`: a fixed pool of lights that the nearest station drives (`lights.tsx`), one planar mirror for every wet floor (`Mirror.tsx`), sky, fog and dust (`Atmosphere.tsx`), the lit road between stations (`Route.tsx`), and HTML captions pinned to points in the scene (`labels.ts`).
- **Quality tiers** (`src/world/quality.ts`): three levels of pixel ratio, anti-aliasing, particles and reflections. Phones and tablets start in the middle (at the bottom if they report little memory), and any device steps down if it cannot keep up. A screen that is simply held to an even thirty frames a second, as a phone in a low-power mode is, keeps the scene it has.
- **Fallbacks.** Reduced motion or the Pause button stops world time and cuts the camera between fixed views. Without WebGL the page keeps its words, links and the Vigil proof. Without JavaScript `index.html` carries a plain summary.
- **Loading.** The first script is about 65 kB compressed and shows the page; three.js, the scene and the car load beside it (the first script starts the car's download itself, once, and the scene's loader reads that same download). A first visit downloads about 2.8 MB, most of it the car. If the car cannot be had, the page carries on without the scene. Everything is served from the site itself: no CDN, no analytics, no third-party requests.

Everything in the world is generated in code except the car.

## Development

Requires Node 22.18+ (tested with Node 26) and npm.

```sh
npm ci
npm run dev -- --host 127.0.0.1 --port 4175
npm run build
npm run verify
```

`npm run verify` is the browser suite. It serves `dist/` itself, so build first. It drives the site through sixteen configurations: twelve devices and settings (desktop, laptop, tablet upright and on its side, phone, small phone, phone on its side, reduced motion, forced colours, no WebGL, no JavaScript, and a rationed frame rate) and four sweeps that resize one page through thirty common window and phone sizes, with motion on and off. It checks that the scene renders and travels, that each chapter fits its screen folded and unfolded, that every control does what it says, that a finger dragged over the scene scrolls the page, that the Vigil proof matches one worked out independently in Node, that a struggling device is given a lighter scene, and that the page passes axe's WCAG A/AA rules. `CASE=phone npm run verify` runs one configuration, `PART=devices npm run verify` one of the seven parts the suite is split into for CI, and `BASE_URL=https://example.com/ npm run verify` tests another deployment. Screenshots and reports go to `test-artifacts/site/`, which Git ignores. Details and the latest results are in [the verification notes](docs/VERIFICATION.md).

On macOS the suite uses installed Chrome; elsewhere run `npx playwright install --with-deps chromium`. `VERIFY_BROWSER=webkit npm run verify` runs the same suite in Playwright's build of Safari's engine (`npx playwright install webkit` first), with its artefacts in `test-artifacts/site-webkit/`. `VERIFY_BROWSER=firefox` is accepted too but has not yet completed a run. `VERIFY_SLOWDOWN=4` rehearses a slow machine in Chrome (software WebGL, main thread four times slower).

Code is formatted with Prettier's defaults: `npm run format`.

## Assets

The built car model is committed, so a normal build needs no downloads.

```sh
npm run assets   # fetch the pinned source, then rebuild public/models/car.glb
npm run social   # retake public/social-card.jpg from the built site
```

The car is the Khronos glTF sample "CarConcept" (© 2024 Darmstadt Graphics Group GmbH, Eric Chadwick, CC BY 4.0). `scripts/prepare-assets.mjs` removes the Khronos and 3D Commerce logos, the number plate, the cabin, the engine and the alternative paint schemes, resizes textures to WebP and compresses the geometry, and fails if a logo texture is still in the file. Type is Archivo and JetBrains Mono (SIL Open Font License), installed from npm and served locally. Full credits and licence texts are in `public/licenses/`.

`public/vigil/quickstart.json` must never be reformatted: the page hashes each alert's bytes exactly as they are in the file, so a reformatted copy would fail every proof, and the suite checks the file's SHA-256 against the fingerprint published in the Vigil repository. `.prettierignore` and `.gitattributes` keep tools away from it.

## Publishing

Production: [chibunduawandu.com](https://chibunduawandu.com), on Hostinger. Keep the current hostname and SSL configuration. Pushing to `main` does not publish.

With the [Hostinger CLI](https://github.com/hostinger/api-cli): `npm run build`, then `hostinger up dist --domain chibunduawandu.com --dry-run` to see the plan, and the same command with `--yes` in place of `--dry-run` to deploy. It replaces the whole document root with the contents of `dist/`: anything on the server that is not in `dist/` is lost, so list the server's files first. Hostinger keeps weekly file backups of the account. The CLI records the target in `.hostinger/site.json`, which Git ignores because it names the hosting account.

The repository's own script deploys over SSH instead. `scripts/deploy-hostinger.sh` requires `HOSTINGER_HOST`, `HOSTINGER_PORT`, `HOSTINGER_USER`, `HOSTINGER_PATH`, and optionally `HOSTINGER_KEY`. It checks the existing SSH known-hosts entry, backs up the site outside the document root, uploads only release files, retains old hashed assets, and atomically replaces `index.html` last. It then removes a fixed list of files that earlier releases shipped and this one no longer uses; the list is the `retired` array in the script, the script refuses to run if the release itself contains one of them, and `DEPLOY_DRY_RUN=1` names the ones present on the server without touching anything. No `rsync --delete`, DNS changes, or certificate changes are used.

The GitHub workflow checks formatting and builds once, then runs the suite on that build in seven jobs side by side. It runs on each push to `main` and can be started on any branch with `gh workflow run deploy.yml --ref <branch>`. GitHub's runners have no GPU and draw the scene in software, so the suite would need over two hours there as one job; in parts the longest takes 24 to 45 minutes, depending on the runner it lands on. Automatic deployment is opt-in via repository variable `HOSTINGER_DEPLOY_ENABLED=true` and secrets `HOSTINGER_SSH_KEY`, `HOSTINGER_KNOWN_HOSTS`, `HOSTINGER_HOST`, `HOSTINGER_PORT`, `HOSTINGER_USER`, `HOSTINGER_PATH`. Verify the host key out of band; never commit credentials. With no secrets configured, CI tests run but deployment is skipped.

The contact button opens an email composer; nothing is sent from the page. The résumé PDF is the supplied 2026 file, copied unchanged.
