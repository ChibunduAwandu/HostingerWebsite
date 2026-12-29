import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import { spawn } from "node:child_process";
import {
  launchVerificationBrowser,
  textBelowFloor,
} from "./verification-browser.mjs";
import sharp from "sharp";

const base = process.env.BASE_URL || "http://127.0.0.1:4276/";
const out = path.resolve(
  process.env.TEST_OUTPUT || "test-artifacts/collection",
);
const server = process.env.BASE_URL
  ? null
  : spawn(
      process.execPath,
      [
        "node_modules/vite/bin/vite.js",
        "preview",
        "--host",
        "127.0.0.1",
        "--port",
        "4276",
        "--strictPort",
      ],
      { stdio: "pipe" },
    );
if (server) {
  await new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error("Preview startup timed out")),
      15000,
    );
    server.once("exit", (code) => {
      clearTimeout(timer);
      reject(new Error(`Preview exited ${code}`));
    });
    server.stdout.on("data", (chunk) => {
      if (chunk.toString().includes("4276")) {
        clearTimeout(timer);
        resolve();
      }
    });
  });
}
const macChrome =
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const executablePath =
  process.env.CHROME_PATH ||
  (await fs.access(macChrome).then(
    () => macChrome,
    () => undefined,
  ));
const { browser, close: closeBrowser } = await launchVerificationBrowser({
  executablePath,
  headless: true,
});
const results = [];
await fs.mkdir(out, { recursive: true });
const hash = (buffer) => createHash("sha256").update(buffer).digest("hex");

async function layout(page, label) {
  const state = await page.evaluate(() => {
    const rects = [
      ".stage-column",
      ".inspector",
      ".exhibit-intro",
      ".site-header",
      ".study-links",
    ].map((selector) => ({
      selector,
      ...document.querySelector(selector).getBoundingClientRect().toJSON(),
    }));
    const overflows = rects.filter(
      (r) => r.width < 10 || r.left < -1 || r.right > innerWidth + 1,
    );
    const overlap = [];
    for (let i = 0; i < rects.length; i++)
      for (let j = i + 1; j < rects.length; j++) {
        const a = rects[i],
          b = rects[j];
        if (
          Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 &&
          Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1
        )
          overlap.push([a.selector, b.selector]);
      }
    const stage = document.querySelector(".stage-view").getBoundingClientRect();
    const bar = document.querySelector(".assembly-bar").getBoundingClientRect();
    const controls = [
      ...document.querySelectorAll(
        ".view-tools button, .assembly-bar button, .assembly-bar input",
      ),
    ].map((e) => e.getBoundingClientRect());
    const controlOverlap = controls.some((a, i) =>
      controls
        .slice(i + 1)
        .some(
          (b) =>
            Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 &&
            Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1,
        ),
    );
    return {
      overflows,
      overlap,
      controlOverlap,
      documentWidth: document.documentElement.scrollWidth,
      width: innerWidth,
      stageWidth: stage.width,
      stageHeight: stage.height,
      barGap: bar.top - stage.bottom,
      controlsOutside: controls.some(
        (r) =>
          r.left < -1 ||
          r.right > innerWidth + 1 ||
          r.width < 20 ||
          r.height < 20,
      ),
    };
  });
  assert.deepEqual(state.overflows, [], `${label}: panel bounds`);
  assert.deepEqual(state.overlap, [], `${label}: panels overlap`);
  assert(!state.controlOverlap, `${label}: controls overlap`);
  assert(
    state.documentWidth <= state.width + 1,
    `${label}: horizontal overflow`,
  );
  assert(
    state.stageWidth > 200 && state.stageHeight >= 280,
    `${label}: unusable stage`,
  );
  assert(
    state.barGap >= -1 && state.barGap < 30,
    `${label}: controls detached from stage`,
  );
  assert(!state.controlsOutside, `${label}: controls clipped or too small`);
  assert.deepEqual(await textBelowFloor(page), [], `${label}: small text`);
  return state;
}

// Share of pixels that differ between two screenshots of the same element.
async function changedShare(before, after) {
  const [a, b] = await Promise.all(
    [before, after].map((image) => sharp(image).removeAlpha().raw().toBuffer()),
  );
  if (a.length !== b.length) return 1;
  let changed = 0;
  for (let i = 0; i < a.length; i += 3)
    if (
      Math.abs(a[i] - b[i]) +
        Math.abs(a[i + 1] - b[i + 1]) +
        Math.abs(a[i + 2] - b[i + 2]) >
      30
    )
      changed++;
  return changed / (a.length / 3);
}

// Waits until the stage has shown the same picture for about a second, however long the
// renderer takes to get there, and returns that picture.
async function atRest(page, canvas) {
  let last = await canvas.screenshot();
  for (let matches = 0, tries = 0; tries < 60; tries++) {
    await page.waitForTimeout(350);
    const next = await canvas.screenshot();
    matches = (await changedShare(last, next)) < 0.0005 ? matches + 1 : 0;
    if (matches === 3) return next;
    last = next;
  }
  throw new Error("The stage never came to rest");
}

// Scrolling must pass through the 3D stage untouched; zooming takes an explicit gesture
// (Ctrl + wheel, pinch) or the zoom buttons.
async function verifyStageScrolling(page, touch) {
  const canvas = page.locator(".stage-view canvas");
  await canvas.evaluate((element) => {
    const box = element.getBoundingClientRect();
    window.scrollBy({
      top: box.top + box.height / 2 - innerHeight / 2,
      behavior: "instant",
    });
  });
  const box = await canvas.boundingBox();
  const x = Math.round(box.x + box.width / 2);
  const y = Math.round(box.y + box.height / 2);
  const scrollTop = () => page.evaluate(() => window.scrollY);
  const home = await scrollTop();
  if (!touch) await page.mouse.move(x, y);
  await page.waitForTimeout(300);
  const frame = await canvas.screenshot();
  if (touch) {
    const client = await page.context().newCDPSession(page);
    const send = (type, touchPoints) =>
      client.send("Input.dispatchTouchEvent", { type, touchPoints });
    await send("touchStart", [{ x, y: y + 70 }]);
    for (let i = 1; i <= 35; i++) {
      await send("touchMove", [{ x, y: y + 70 - i * 4 }]);
      await page.waitForTimeout(10);
    }
    await send("touchEnd", []);
    await page.waitForTimeout(900);
    assert(
      (await scrollTop()) - home > 60,
      "A swipe on the stage did not scroll the page",
    );
  } else {
    await page.mouse.wheel(0, 240);
    await page.waitForTimeout(700);
    assert(
      (await scrollTop()) - home > 120,
      "The stage swallowed a wheel scroll",
    );
  }
  await page.evaluate(
    (top) => window.scrollTo({ top, behavior: "instant" }),
    home,
  );
  await page.waitForTimeout(500);
  assert(
    (await changedShare(frame, await canvas.screenshot())) < 0.005,
    "Scrolling past the stage moved the model",
  );
  if (!touch) {
    await page.keyboard.down("Control");
    for (let i = 0; i < 6; i++) await page.mouse.wheel(0, -120);
    await page.keyboard.up("Control");
    await page.waitForTimeout(1000);
    assert.equal(await scrollTop(), home, "Ctrl + wheel scrolled the page");
    assert(
      (await changedShare(frame, await canvas.screenshot())) > 0.02,
      "Ctrl + wheel did not zoom the model",
    );
    await flown(page, () =>
      page.getByRole("button", { name: "Reset exhibit" }).click(),
    );
  }
  await page.getByRole("button", { name: "Zoom in", exact: true }).click();
  await page.waitForTimeout(350);
  assert(
    (await changedShare(frame, await atRest(page, canvas))) > 0.02,
    "Zoom in did not change the rendered model",
  );
  await page.getByRole("button", { name: "Zoom out", exact: true }).click();
  await page.waitForTimeout(350);
  assert(
    (await changedShare(frame, await atRest(page, canvas))) < 0.02,
    "Zoom out did not return to the starting view",
  );
}

async function ready(page, count) {
  await page
    .locator(
      `[data-testid="exhibit-stage"][data-ready="true"][data-parts="${count}"]`,
    )
    .waitFor({ timeout: 30000 });
  assert.equal(
    await page.locator(".model-fallback").count(),
    0,
    "Unexpected WebGL fallback",
  );
  await page.waitForTimeout(1400);
}

// Runs an action that sends the camera to a pose and waits until it has arrived. The stage
// counts its arrivals, so this neither guesses how long a flight takes on a slow machine nor
// misses one that reduced motion completes within a frame.
async function flown(page, action) {
  const canvas = page.locator(".stage-view canvas");
  const before = Number(await canvas.getAttribute("data-arrivals")) || 0;
  await action();
  await page.waitForFunction((count) => {
    const data = document.querySelector(".stage-view canvas")?.dataset;
    return data && Number(data.arrivals) > count && data.camera === "settled";
  }, before);
}

// Runs an action that moves the model's parts, waits until they are at rest, and returns how
// long the stage says the move took, in milliseconds.
async function partsMoved(page, action) {
  const canvas = page.locator(".stage-view canvas");
  await canvas.evaluate((element) => delete element.dataset.partsSettledIn);
  await action();
  await page.locator(".stage-view canvas[data-parts-settled-in]").waitFor();
  return Number(await canvas.getAttribute("data-parts-settled-in"));
}

// Parts must travel to their places. Started from rest, the first frame used to carry them
// the whole way, because demand rendering counts the pause before it as that frame's length.
async function verifyPartsEase(page) {
  const press = (name) =>
    page.getByRole("button", { name, exact: true }).click();
  await page.locator(".stage-view").scrollIntoViewIfNeeded();
  await page.mouse.move(2, 2);
  await page.waitForTimeout(2000);
  const took = await partsMoved(page, () =>
    flown(page, () => press("Explode model")),
  );
  assert(
    took >= 400,
    `The parts separated in ${took} ms; they should ease apart, not be placed`,
  );
  await partsMoved(page, () => flown(page, () => press("Reset exhibit")));
}

// A view change the visitor asks for must travel there, not jump, and must come to rest.
async function verifyViewGlide(page) {
  const press = (name) =>
    page.getByRole("button", { name, exact: true }).click();
  const started = Date.now();
  await flown(page, () => press("Side"));
  const seconds = (Date.now() - started) / 1000;
  assert(
    seconds > 0.6 && seconds < 8,
    `The Side view took ${seconds.toFixed(2)} s to reach; a glide takes about one second`,
  );
  const stage = page.locator(".stage-view canvas");
  const settled = await stage.screenshot();
  await page.waitForTimeout(400);
  assert(
    (await changedShare(settled, await stage.screenshot())) < 0.005,
    "The camera kept moving after reporting that it had settled",
  );
  // A zoom asked for in mid-flight changes the flight's course; it must still arrive, and
  // arrive closer than the same view without the zoom.
  await flown(page, () => press("Front"));
  const front = await stage.screenshot();
  await flown(page, () => press("Side"));
  await flown(page, async () => {
    await press("Front");
    await page.locator('.stage-view canvas[data-camera="moving"]').waitFor();
    await press("Zoom in");
  });
  await page.waitForTimeout(300);
  assert(
    (await changedShare(front, await stage.screenshot())) > 0.02,
    "A zoom pressed during a view change was lost",
  );
  await press("Zoom out");
  await page.waitForTimeout(350);
  await atRest(page, stage);
  await flown(page, () => press("Perspective"));
}

async function verifyRotationSurvivesPreset(page) {
  const stage = page.locator(".stage-view canvas");
  await flown(page, () =>
    page.getByRole("button", { name: "Front", exact: true }).click(),
  );
  // Let any momentum left from the flight die away first, so that only a rotation that is
  // still being driven can move the picture.
  await page.waitForTimeout(3000);
  const reference = await stage.screenshot();
  // The turn per frame is fixed, so a slow renderer turns slowly. Poll for long enough that
  // it still shows, while a rotation that has stopped fails.
  let turned = 0;
  for (let i = 0; i < 80 && turned <= 0.01; i++) {
    await page.waitForTimeout(700);
    turned = await changedShare(reference, await stage.screenshot());
  }
  assert(turned > 0.01, "Auto-rotation stalled after a view preset was chosen");
}

async function exerciseModel(page, id, count, options) {
  await ready(page, count);
  if (id === "car" && options.label === "desktop") {
    const canvas = page.locator("canvas");
    await canvas.scrollIntoViewIfNeeded();
    const box = await canvas.boundingBox();
    await canvas.click({
      position: { x: box.width * 0.5, y: box.height * 0.58 },
    });
    await page.locator(".selected-part").waitFor();
    await page.getByRole("button", { name: "Clear selection" }).click();
    const frame = await canvas.screenshot();
    const currentBox = await canvas.boundingBox();
    await page.mouse.move(
      currentBox.x + currentBox.width * 0.5,
      currentBox.y + currentBox.height * 0.5,
    );
    await page.mouse.down();
    await page.mouse.move(
      currentBox.x + currentBox.width * 0.6,
      currentBox.y + currentBox.height * 0.55,
      { steps: 12 },
    );
    await page.mouse.up();
    await page.waitForTimeout(1000);
    assert.notEqual(
      hash(frame),
      hash(await canvas.screenshot()),
      "Pointer orbit did not change the rendered model",
    );
    // No pause for the drag's momentum to die away: a reset must cancel it. The scroll check
    // that follows compares against this pose and fails if the camera is still drifting.
    await flown(page, () =>
      page.getByRole("button", { name: "Reset exhibit" }).click(),
    );
  }
  if (id === "car" && ["desktop", "mobile"].includes(options.label))
    await verifyStageScrolling(page, options.label === "mobile");
  assert.equal(
    await page.locator(".part-row").count(),
    count,
    `${id}: source assembly count`,
  );
  await page.locator(".stage-view").scrollIntoViewIfNeeded();
  const before = await page.locator(".stage-view").screenshot({
    path: path.join(out, `${options.label}-${id}-assembled.png`),
  });
  await page
    .getByRole("button", { name: "Explode model", exact: true })
    .click();
  assert.equal(
    await page
      .getByRole("slider", { name: "Assembly separation" })
      .inputValue(),
    "100",
  );
  await page.waitForTimeout(options.reduced ? 200 : 1400);
  const after = await page.locator(".stage-view").screenshot({
    path: path.join(out, `${options.label}-${id}-exploded.png`),
  });
  assert.notEqual(
    hash(before),
    hash(after),
    `${id}: rendered pixels unchanged after explode`,
  );
  await layout(page, `${options.label}/${id}/exploded`);
  await page.getByRole("slider", { name: "Assembly separation" }).press("Home");
  await page
    .getByRole("slider", { name: "Assembly separation" })
    .press("ArrowRight");
  assert.equal(
    await page
      .getByRole("slider", { name: "Assembly separation" })
      .inputValue(),
    "1",
  );
  const names = await page
    .locator(".part-row span:nth-child(2)")
    .allTextContents();
  for (const label of options.everyPart ? names : names.slice(0, 1)) {
    await page.locator(".part-row").filter({ hasText: label }).click();
    assert.equal(
      await page.locator(".selected-part strong").textContent(),
      label,
    );
    await page.getByRole("button", { name: "Isolate", exact: true }).click();
    assert.match(
      await page.locator(".index-footer").textContent(),
      new RegExp(`1 / ${count}`),
    );
    await layout(page, `${id}/${label}/isolated`);
    if (label === names[0]) {
      await page.waitForTimeout(1200);
      await page.locator(".stage-view").screenshot({
        path: path.join(out, `${options.label}-${id}-isolated.png`),
      });
    }
    await page.getByRole("button", { name: "Hide", exact: true }).click();
  }
  await page.locator(".index-footer button").click();
  assert.match(
    await page.locator(".index-footer").textContent(),
    new RegExp(`${count} / ${count}`),
  );
  await page.getByRole("textbox", { name: "Search components" }).fill(names[0]);
  assert.equal(await page.locator(".part-row").count(), 1);
  await page
    .getByRole("textbox", { name: "Search components" })
    .fill("no-such-component");
  assert.equal(await page.locator(".part-row").count(), 0);
  await flown(page, () =>
    page.getByRole("button", { name: "Reset exhibit", exact: true }).click(),
  );
  assert.equal(
    await page
      .getByRole("slider", { name: "Assembly separation" })
      .inputValue(),
    "0",
  );
}

async function runCase(name, viewport, options = {}) {
  const context = await browser.newContext({
    viewport,
    reducedMotion: options.reduced ? "reduce" : "no-preference",
    isMobile: viewport.width < 541,
    hasTouch: viewport.width < 541,
  });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  page.setDefaultNavigationTimeout(15000);
  if (process.env.WARMUP_BROWSER === "1") {
    // Allow the host's normal automatic browser check to finish in this session.
    // This does not bypass a CAPTCHA or change hosting security configuration.
    await page.goto(`${base.split("#")[0]}#explorer`, {
      waitUntil: "domcontentloaded",
    });
    await page
      .getByRole("heading", { level: 2, name: "Component explorer" })
      .waitFor({ timeout: 30000 });
    await page.goto("about:blank");
  }
  const errors = [],
    requests = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  page.on("response", (r) => {
    if (r.url().startsWith(base) && r.status() >= 400 && !options.brokenAsset)
      errors.push(`${r.status()} ${r.url()}`);
  });
  page.on("request", (r) => requests.push(r.url()));
  if (options.fallback)
    await page.addInitScript(() => {
      const original = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (type, ...args) {
        return type.startsWith("webgl")
          ? null
          : original.call(this, type, ...args);
      };
    });
  if (options.brokenAsset)
    await page.route("**/models/car.glb", (route) =>
      route.fulfill({ status: 503, body: "Fixture: unavailable model" }),
    );
  try {
    await page.goto(`${base.split("#")[0]}#explorer`, {
      waitUntil: "networkidle",
    });
    await page.getByRole("heading", { level: 1 }).waitFor();
    const fallback = options.fallback || options.brokenAsset;
    if (fallback) {
      await page.locator(".model-fallback img").waitFor();
      assert(
        !(await page
          .getByRole("button", { name: "Explode model", exact: true })
          .isEnabled()),
      );
      await page.locator(".part-row").first().click();
      assert(await page.locator(".selected-part").isVisible());
    } else {
      await ready(page, 15);
      assert(
        !requests.some((r) => /models\/(hand|go2|panda)\.glb/.test(r)),
        "A retired exhibit model was requested",
      );
    }
    const initialLayout = await layout(page, name);
    await page.locator(".compute-assets").scrollIntoViewIfNeeded();
    await page.waitForFunction(() =>
      [...document.querySelectorAll(".compute-assets img")].every(
        (image) => image.complete && image.naturalWidth > 0,
      ),
    );
    await page.screenshot({
      path: path.join(out, `${name}-page.png`),
      fullPage: true,
    });
    if (!fallback) {
      if (name === "desktop") await verifyPartsEase(page);
      await exerciseModel(page, "car", 15, {
        label: name,
        everyPart: name === "desktop",
        ...options,
      });
      if (name === "desktop") await verifyViewGlide(page);
      for (const view of ["Front", "Side", "Top", "Perspective"]) {
        await page.getByRole("button", { name: view, exact: true }).click();
        assert.equal(
          await page
            .getByRole("button", { name: view, exact: true })
            .getAttribute("aria-pressed"),
          "true",
        );
      }
      await page
        .getByRole("button", { name: "Toggle studio lighting" })
        .click();
      assert(await page.locator(".dark-stage").isVisible());
      await page.waitForTimeout(1200);
      if (name === "desktop")
        await page
          .locator(".stage-view")
          .screenshot({ path: path.join(out, "dark-stage.png") });
      await page
        .getByRole("button", { name: "Toggle studio lighting" })
        .click();
      if (options.reduced)
        assert(
          !(await page
            .getByRole("button", { name: "Auto rotate model" })
            .isEnabled()),
        );
      else {
        await page.getByRole("button", { name: "Auto rotate model" }).click();
        assert.equal(
          await page
            .getByRole("button", { name: "Auto rotate model" })
            .getAttribute("aria-pressed"),
          "true",
        );
        if (name === "desktop" || name === "mobile")
          await verifyRotationSurvivesPreset(page);
      }
      await page.getByRole("button", { name: "Reset exhibit" }).click();
    }
    await page
      .getByRole("button", { name: "Credits & how to explore" })
      .click();
    assert(await page.getByRole("dialog").isVisible());
    assert.deepEqual(await textBelowFloor(page), [], `${name}: dialog text`);
    assert.match(
      await page.locator("dialog").textContent(),
      /not a disassembly guide/,
    );
    await page.keyboard.press("Escape");
    assert(!(await page.locator("dialog").isVisible()));
    assert.match(
      await page.evaluate(() => document.activeElement.textContent),
      /Credits/,
    );
    await page
      .getByRole("button", { name: "Fail worker 2", exact: true })
      .click();
    assert.equal(await page.getByText("50% share", { exact: true }).count(), 2);
    await page
      .getByRole("button", { name: "Recover worker 2", exact: true })
      .click();
    assert.equal(
      await page.getByText("33.3% share", { exact: true }).count(),
      3,
    );
    for (const id of ["engineer", "vigil", "connect"]) {
      await page
        .getByRole("navigation", { name: "Main navigation" })
        .locator(`a[href="#${id}"]`)
        .click();
      await page.waitForTimeout(options.reduced ? 50 : 700);
      assert.equal(new URL(page.url()).hash, `#${id}`);
    }
    const resume = await context.request.get(
      new URL("/Chibundu_Awandu_Resume.pdf", base).href,
    );
    assert.equal(resume.status(), 200);
    assert.equal((await resume.body()).subarray(0, 4).toString(), "%PDF");
    assert.equal(
      await page.locator(".email-link").getAttribute("href"),
      "mailto:chibunduawandu@gmail.com",
    );
    for (const image of await page.locator(".compute-assets img").all())
      assert(await image.evaluate((e) => e.complete && e.naturalWidth > 0));
    if (!options.brokenAsset)
      assert.deepEqual(errors, [], `${name}: browser errors`);
    if (fallback)
      assert.equal(
        await page.locator(".model-fallback img").getAttribute("src"),
        "/asset-previews/car.webp",
      );
    results.push({ name, status: "passed", viewport, layout: initialLayout });
    console.log(`PASS ${name}`);
  } catch (error) {
    await page
      .screenshot({
        path: path.join(out, `${name}-failure.png`),
        fullPage: true,
      })
      .catch(() => {});
    results.push({ name, status: "failed", error: error.message, errors });
    console.error(`FAIL ${name}: ${error.message}`);
  } finally {
    await context.close();
  }
}

try {
  const cases = [
    ["desktop", 1440, 1000],
    ["laptop", 1280, 720],
    ["tablet", 768, 1024],
    ["mobile", 390, 844],
    ["small-mobile", 320, 568],
    ["landscape", 844, 390],
    ["reduced-motion", 390, 844, { reduced: true }],
    ["no-webgl", 390, 844, { fallback: true }],
    ["failed-model", 390, 844, { brokenAsset: true }],
  ];
  for (const [name, width, height, options] of cases.filter(
    (c) => !process.env.TEST_CASE || c[0] === process.env.TEST_CASE,
  ))
    await runCase(name, { width, height }, options);
  if (!process.env.TEST_CASE || process.env.TEST_CASE === "no-javascript") {
    const context = await browser.newContext({ javaScriptEnabled: false });
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    await page.goto(base, { waitUntil: "domcontentloaded", timeout: 15000 });
    assert(
      await page.getByRole("heading", { name: "Chibundu Awandu" }).isVisible(),
    );
    assert(
      await page.getByRole("link", { name: "Read my resume" }).isVisible(),
    );
    results.push({ name: "no-javascript", status: "passed" });
    console.log("PASS no-javascript");
    // The owned browser process closes this final context in teardown. Chrome can
    // otherwise hang closing a JavaScript-disabled context after WebGL contexts.
  }
} finally {
  await closeBrowser();
  server?.kill();
  await fs.writeFile(
    path.join(out, "results.json"),
    JSON.stringify({ base, results }, null, 2),
  );
}
assert(
  results.every((r) => r.status === "passed"),
  `Verification failed. See ${out}/results.json`,
);
console.log(`All ${results.length} verification configurations passed.`);
