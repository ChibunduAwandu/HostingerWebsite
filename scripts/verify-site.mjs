// The browser suite for the whole site. It drives a production build through sixteen
// configurations and checks what a visitor would: that the world renders and travels, that
// every chapter fits its screen (at thirty window and phone sizes), that each control does
// what it says, that the Vigil proof is the real one, that a struggling device is given a
// lighter scene, and that the page still reads without motion, WebGL or JavaScript.
//
//   npm run build && npm run verify            every configuration
//   CASE=phone npm run verify                  one configuration
//   PART=devices npm run verify                one of the parts CI runs side by side
//   VERIFY_BROWSER=webkit npm run verify       in Safari's engine (or firefox) instead of Chrome
//   BASE_URL=https://example.com/ npm run verify   another deployment (skips the weight check)
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
import AxeBuilder from "@axe-core/playwright";
import sharp from "sharp";
import {
  engineName,
  launchVerificationBrowser,
  reapplyForcedColors,
  textBelowFloor,
} from "./verification-browser.mjs";

const PORT = 4276;
const base = process.env.BASE_URL || `http://127.0.0.1:${PORT}/`;
const local = !process.env.BASE_URL;
// Chrome's run is the reference; another engine's goes beside it.
const out =
  engineName === "chromium"
    ? "test-artifacts/site"
    : `test-artifacts/site-${engineName}`;
// Waits are written for a fast machine and stretched for a slow one: by VERIFY_SLOWDOWN when
// rehearsing one here (see verification-browser.mjs), or by VERIFY_PATIENCE on a runner that
// is slow already.
const patience = Math.max(
  1,
  Number(process.env.VERIFY_SLOWDOWN) || 1,
  Number(process.env.VERIFY_PATIENCE) || 1,
);
const ms = (value) => value * patience;

const CHAPTERS = [
  { id: "top", title: /Chibundu\s*Awandu/i },
  { id: "perception", title: /Teaching a car to see/i },
  {
    id: "platform",
    title: /One workflow, open to applications and AI agents/i,
  },
  { id: "resilience", title: /Forty servers, and a fix that holds/i },
  { id: "markets", title: /A market that keeps its own evidence/i },
  { id: "contact", title: /Let's talk\s*engineering/i },
];

/** Browser windows on common laptops and monitors, in CSS pixels. */
const WINDOWS = [
  [1024, 640],
  [1024, 768],
  [1180, 820],
  [1280, 600],
  [1280, 650],
  [1280, 720],
  [1280, 800],
  [1366, 650],
  [1366, 768],
  [1440, 790],
  [1440, 900],
  [1536, 730],
  [1600, 860],
  [1680, 940],
  [1920, 950],
  [1920, 1080],
  [2560, 1300],
  [3440, 1300],
];
/** Phones and tablets held upright, with and without the browser's own bars showing. */
const PHONES = [
  [320, 568],
  [360, 640],
  [375, 553],
  [375, 667],
  [390, 664],
  [390, 844],
  [412, 915],
  [430, 932],
  [600, 960],
  [768, 1024],
  [820, 1180],
  [1080, 1920],
];

const CASES = [
  { name: "desktop", viewport: { width: 1440, height: 900 }, play: "full" },
  { name: "laptop", part: "devices", viewport: { width: 1280, height: 720 } },
  {
    name: "tablet",
    part: "devices",
    viewport: { width: 820, height: 1180 },
    touch: true,
  },
  {
    name: "tablet-landscape",
    part: "devices",
    viewport: { width: 1180, height: 820 },
    touch: true,
  },
  {
    name: "phone",
    part: "devices",
    viewport: { width: 390, height: 844 },
    touch: true,
    scale: 2,
    play: "buttons",
  },
  {
    name: "small-phone",
    part: "devices",
    viewport: { width: 320, height: 568 },
    touch: true,
    scale: 2,
  },
  {
    name: "landscape-phone",
    part: "devices",
    viewport: { width: 844, height: 390 },
    touch: true,
    scale: 2,
  },
  {
    name: "reduced-motion",
    part: "settings",
    viewport: { width: 1440, height: 900 },
    reduced: true,
  },
  {
    name: "forced-colors",
    part: "settings",
    viewport: { width: 1280, height: 800 },
    forced: true,
  },
  {
    name: "no-webgl",
    part: "settings",
    viewport: { width: 1440, height: 900 },
    webgl: false,
  },
  {
    name: "no-javascript",
    part: "settings",
    viewport: { width: 1280, height: 800 },
    js: false,
  },
  // The browser's frames rationed, as a struggling device and a power-saving one give them.
  {
    name: "frame-rate",
    part: "settings",
    viewport: { width: 1440, height: 900 },
    pacing: true,
  },
  // One page resized through the windows people really have, judged on layout alone: with
  // motion on, and with it off (the paused notes take room of their own).
  {
    name: "window-sizes",
    viewport: { width: 1440, height: 900 },
    sizes: WINDOWS,
  },
  {
    name: "window-sizes-still",
    viewport: { width: 1440, height: 900 },
    sizes: WINDOWS,
    reduced: true,
  },
  {
    name: "phone-sizes",
    viewport: { width: 390, height: 664 },
    sizes: PHONES,
    touch: true,
    scale: 2,
  },
  {
    name: "phone-sizes-still",
    viewport: { width: 390, height: 664 },
    sizes: PHONES,
    touch: true,
    scale: 2,
    reduced: true,
  },
];

/**
 * The parts the suite can be run in, one job each on a hosted CI runner. A runner has no GPU
 * and draws the scene in software at about two frames a second, so what takes eleven minutes
 * on a laptop takes well over two hours there in one go. A configuration that names no part
 * is a part by itself, so a new one is run in CI without the workflow being told about it.
 */
const partOf = (c) => c.part ?? c.name;
const PARTS = [...new Set(CASES.map(partOf))];

/** The configurations asked for: every one, those of one part (PART), or those named (CASE). */
function wantedCases() {
  const names = process.env.CASE ? process.env.CASE.split(",") : null;
  const part = process.env.PART || null;
  for (const name of names ?? [])
    assert(
      CASES.some((c) => c.name === name),
      `CASE: no configuration is called "${name}". There are: ${CASES.map((c) => c.name).join(", ")}`,
    );
  assert(
    !part || PARTS.includes(part),
    `PART: no part is called "${part}". There are: ${PARTS.join(", ")}`,
  );
  const wanted = CASES.filter(
    (c) => (!names || names.includes(c.name)) && (!part || partOf(c) === part),
  );
  assert(wanted.length, `none of ${names} is in the part "${part}"`);
  return wanted;
}

/** SHA-256 of the example report as published in the Vigil repository. */
const PUBLISHED_REPORT =
  "899390c1b7bf7339b520018762da8fa415d161a6627f739108d52cd7a83734e8";

// ---------- The Vigil proof, worked out here independently of the page's own code ----------

const digest = (...parts) =>
  createHash("sha256").update(Buffer.concat(parts)).digest();
/** RFC 6962 Merkle tree hash. */
const merkleRoot = (leaves) => {
  if (leaves.length === 0) return digest();
  if (leaves.length === 1) return leaves[0];
  let split = 1;
  while (split * 2 < leaves.length) split *= 2;
  return digest(
    Buffer.from([1]),
    merkleRoot(leaves.slice(0, split)),
    merkleRoot(leaves.slice(split)),
  );
};
/** How many sibling hashes take leaf `index` of `size` to the root. */
const pathLength = (index, size) => {
  if (size <= 1) return 0;
  let split = 1;
  while (split * 2 < size) split *= 2;
  return (
    1 +
    (index < split
      ? pathLength(index, split)
      : pathLength(index - split, size - split))
  );
};
// Each alert exactly as it is written in the file. The report is canonical JSON with sorted
// keys, so every alert opens with its id and the array is followed by the stated root.
const alertSlices = (text, alerts) => {
  const starts = alerts.map((alert) =>
    text.indexOf(`{"alert_id":"${alert.alert_id}"`),
  );
  const end = text.indexOf('],"alerts_merkle_root"');
  assert(starts.every((at) => at > 0) && end > 0, "unexpected report layout");
  return starts.map((at, i) =>
    text.slice(at, i + 1 < starts.length ? starts[i + 1] - 1 : end),
  );
};
const rootOf = (slices) =>
  merkleRoot(
    slices.map((alert) => digest(Buffer.from([0]), Buffer.from(alert, "utf8"))),
  ).toString("hex");
const clock = (seconds) => {
  const s = Math.round(seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

async function readReport() {
  const response = await fetch(new URL("vigil/quickstart.json", base));
  assert.equal(response.status, 200, "the Vigil report is served");
  const bytes = Buffer.from(await response.arrayBuffer());
  assert.equal(
    createHash("sha256").update(bytes).digest("hex"),
    PUBLISHED_REPORT,
    "the served report is byte for byte the one published in the Vigil repository",
  );
  const text = bytes.toString("utf8");
  const report = JSON.parse(text);
  const slices = alertSlices(text, report.alerts);
  assert.equal(
    rootOf(slices),
    report.alerts_merkle_root,
    "the report's Merkle root is the root of its alerts",
  );
  // The page opens on the most serious finding, the earliest one if several tie.
  const ranks = ["LOW", "MEDIUM", "HIGH", "CRITICAL"];
  const order = report.alerts
    .map((_, i) => i)
    .sort((a, b) => report.alerts[a].time_start - report.alerts[b].time_start);
  const first = order.reduce(
    (best, i) =>
      ranks.indexOf(report.alerts[i].severity) >
      ranks.indexOf(report.alerts[best].severity)
        ? i
        : best,
    order[0],
  );
  const alert = report.alerts[first];
  const edited = [...slices];
  edited[first] = slices[first].replace(
    `"severity":"${alert.severity}"`,
    `"severity":"${alert.severity === "LOW" ? "INFO" : "LOW"}"`,
  );
  assert.notEqual(edited[first], slices[first], "the edit changes the alert");
  assert.notEqual(
    rootOf(edited),
    report.alerts_merkle_root,
    "an edited alert no longer hashes to the published root",
  );
  return {
    report,
    order,
    first,
    alert,
    hashes: pathLength(first, report.alerts.length),
  };
}

// ---------- Helpers ----------

/** What went wrong on the page while a case ran: errors, failed or foreign requests. */
function watch(page) {
  const problems = [];
  const origin = new URL(base).origin;
  page.on("console", (message) => {
    if (message.type() === "error") problems.push(`console: ${message.text()}`);
  });
  page.on("pageerror", (error) => problems.push(`page error: ${error}`));
  page.on("requestfailed", (request) =>
    problems.push(
      `failed: ${request.url()} ${request.failure()?.errorText ?? ""}`,
    ),
  );
  page.on("response", (response) => {
    if (response.status() >= 400)
      problems.push(`${response.status()}: ${response.url()}`);
  });
  // The car is most of a first visit: each load of the page fetches it once.
  let cars = 0;
  page.on("framenavigated", (frame) => {
    if (frame === page.mainFrame()) cars = 0;
  });
  page.on("request", (request) => {
    const url = request.url();
    if (/^(data|blob|about):/.test(url)) return;
    // Everything the page needs is served by the site itself.
    if (new URL(url).origin !== origin) problems.push(`third party: ${url}`);
    const file = new URL(url).pathname;
    // The weight budget counts one subset of each typeface, so the page may ask for no other.
    if (/\.woff2?$/.test(file) && !/-latin-(wdth|wght)-normal/.test(file))
      problems.push(`an extra font subset: ${file}`);
    if (file.endsWith("/models/car.glb") && ++cars > 1)
      problems.push(`the car model was requested ${cars} times`);
  });
  return problems;
}

/**
 * A finger dragged up the screen scrolls the page, whether it starts on the scene or on the
 * words: nothing in the 3D layer or the sheet may swallow the gesture. (Real touch input
 * needs Chrome's own protocol, so this is checked there only.)
 */
async function dragScrolls(page) {
  const session = await page.context().newCDPSession(page);
  const { width, height } = page.viewportSize();
  const found = [];
  for (const [where, start] of [
    ["the scene", 0.36],
    ["the words", 0.8],
  ]) {
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(ms(300));
    const x = Math.round(width / 2);
    const from = height * start;
    const to = from - height * 0.24;
    await session.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [{ x, y: Math.round(from) }],
    });
    for (let step = 1; step <= 10; step++) {
      await session.send("Input.dispatchTouchEvent", {
        type: "touchMove",
        touchPoints: [{ x, y: Math.round(from + ((to - from) * step) / 10) }],
      });
      await page.waitForTimeout(16);
    }
    await session.send("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [],
    });
    await page.waitForTimeout(ms(500));
    const moved = await page.evaluate(() => window.scrollY);
    if (moved < height * 0.1)
      found.push(
        `a finger dragged up over ${where} moved the page ${Math.round(moved)} px`,
      );
  }
  await session.detach();
  await page.evaluate(() => window.scrollTo(0, 0));
  return found;
}

/**
 * Runs in the page before anything else and takes over its animation frames. "uneven" hands
 * on one of the browser's frames after one to four sixtieths of a second (about 26 a second,
 * badly paced, as a device that is struggling draws them). "even" gives thirty a second from
 * a timer, as a phone saving power does: a timer, because a headless browser's own frames
 * need not come at a rate that divides into thirty. The gaps it really gave are kept in
 * `__gaps` for the suite to read.
 */
function rationFrames(mode) {
  const native = window.requestAnimationFrame.bind(window);
  const waiting = new Map();
  let handle = 0;
  let before = 0;
  window.__gaps = [];
  window.requestAnimationFrame = (callback) => {
    waiting.set(++handle, callback);
    return handle;
  };
  window.cancelAnimationFrame = (id) => waiting.delete(id);
  const give = (time) => {
    const now = performance.now();
    if (before) window.__gaps.push(now - before);
    before = now;
    const callbacks = [...waiting.values()];
    waiting.clear();
    for (const callback of callbacks) callback(time);
  };
  if (mode === "even") {
    const period = 1000 / 30;
    let due = performance.now() + period;
    const beat = () => {
      give(performance.now());
      due += period;
      setTimeout(beat, Math.max(0, due - performance.now()));
    };
    setTimeout(beat, period);
    return;
  }
  const gaps = [1, 3, 2, 4, 1, 2, 3, 2];
  let given = 0;
  let last = -Infinity;
  const tick = (time) => {
    if (time - last >= (gaps[given % gaps.length] * 1000) / 60 - 4) {
      last = time;
      given++;
      give(time);
    }
    native(tick);
  };
  native(tick);
}

/**
 * The watch on the frame rate (src/world/World.tsx). A device that draws badly paced frames,
 * fewer than forty a second, is stepped down to the lightest scene, which must still draw;
 * one that is simply held to an even thirty keeps the scene it started with.
 */
async function runPacing(context, c, notes) {
  const open = async (mode) => {
    const page = await context.newPage();
    const problems = watch(page);
    await page.addInitScript(rationFrames, mode);
    await page.goto(base, { waitUntil: "load" });
    await assert.doesNotReject(
      page.waitForFunction(() => !document.querySelector(".intro"), null, {
        timeout: ms(60000),
      }),
      `the opening curtain lifts with ${mode} frames`,
    );
    return { page, problems };
  };
  const tier = (page) =>
    page.evaluate(() => sessionStorage.getItem("world-tier"));

  const struggling = await open("uneven");
  await assert.doesNotReject(
    struggling.page.waitForFunction(
      () => sessionStorage.getItem("world-tier") === "low",
      null,
      { timeout: ms(40000) },
    ),
    "a device that struggles is stepped down to the lightest scene",
  );
  await struggling.page.waitForTimeout(ms(1500));
  assert.equal(
    await struggling.page.locator(".stage--ok canvas").count(),
    1,
    "the lightest scene is still running",
  );
  const look = await sceneLook(struggling.page);
  await struggling.page.screenshot({
    path: `${out}/${c.name}-lightest.jpg`,
    type: "jpeg",
    quality: 80,
  });
  assert(
    look.spread > 6,
    `the lightest scene is drawn (brightness spread ${look.spread.toFixed(1)})`,
  );
  assert.deepEqual(
    struggling.problems,
    [],
    "nothing went wrong while the scene was made lighter",
  );
  await struggling.page.close();

  const held = await open("even");
  await held.page.evaluate(() => {
    window.__gaps.length = 0;
  });
  // Three of the watch's windows, after its pause at the start.
  await held.page.waitForTimeout(ms(11000));
  const gaps = await held.page.evaluate(() => window.__gaps.slice());
  const late = gaps.filter((gap) => gap <= 29 || gap >= 38).length;
  if (late > 7 || gaps.length < 200) {
    // The watch asks for nine frames in ten on the beat in each of its windows. A machine
    // too slow to be given an even thirty cannot show what the page does with one.
    notes.remark = `the even-thirty half was skipped: ${late} of ${gaps.length} frames came off the beat on this machine`;
  } else {
    assert.equal(
      await tier(held.page),
      null,
      "a device held to an even thirty frames a second keeps its scene",
    );
    notes.remark = `stepped down when struggling, kept its scene when held to an even thirty (${late} of ${gaps.length} frames off the beat)`;
  }
  assert.deepEqual(
    held.problems,
    [],
    "nothing went wrong with the frames held to thirty",
  );
  await held.page.close();
}

async function goToChapter(page, index, settle = 1400) {
  await page.evaluate(
    ([index, count]) => {
      const node = document.querySelector(`[data-chapter="${index}"]`);
      const top = node.getBoundingClientRect().top + window.scrollY;
      const part = index === 0 ? 0 : index === count - 1 ? 1 : 0.45;
      window.scrollTo(0, top + node.offsetHeight * part);
    },
    [index, CHAPTERS.length],
  );
  await page
    .locator(`[data-chapter="${index}"][data-live]`)
    .waitFor({ state: "attached", timeout: ms(30000) });
  // The words fade in as the camera arrives: nothing is judged until they are fully there.
  await page.waitForFunction(
    (index) =>
      Number(
        getComputedStyle(
          document.querySelector(`[data-chapter="${index}"] .chapter__stick`),
        ).opacity,
      ) > 0.98,
    index,
    { timeout: ms(30000) },
  );
  await page.waitForTimeout(ms(settle));
}

/**
 * Everything about the visible chapter that can be judged from boxes on the screen. As the
 * page arrives nothing may need scrolling inside the chapter; once the visitor has unfolded
 * the long copy (`unfolded`) the words may scroll in place, as long as their box is in reach.
 */
function layoutProblems(page, index, c, unfolded = false) {
  return page.evaluate(
    ([index, id, touch, unfolded]) => {
      const found = [];
      const width = window.innerWidth;
      const height = window.innerHeight;
      const chapter = document.querySelector(`[data-chapter="${index}"]`);
      const name = (el) =>
        `${el.tagName.toLowerCase()}${el.className && typeof el.className === "string" ? "." + el.className.split(" ")[0] : ""} "${(el.getAttribute("aria-label") || el.textContent || "").trim().replace(/\s+/g, " ").slice(0, 40)}"`;
      const shown = (el) => {
        const box = el.getBoundingClientRect();
        if (box.width <= 1 || box.height <= 1) return false;
        for (let node = el; node; node = node.parentElement) {
          const style = getComputedStyle(node);
          if (style.display === "none" || style.visibility === "hidden")
            return false;
          if (Number(style.opacity) < 0.5) return false;
        }
        return true;
      };

      if (document.documentElement.scrollWidth > width + 1)
        found.push(
          `the page scrolls sideways (${document.documentElement.scrollWidth} > ${width})`,
        );

      // The boxes that scroll in place when a window is too small for their words.
      const scrolling = new Set();
      for (const box of chapter.querySelectorAll(
        ".panel, .chapter__sheet, .evidence",
      )) {
        if (!shown(box) || !/auto|scroll/.test(getComputedStyle(box).overflowY))
          continue;
        const hidden = box.scrollHeight - box.clientHeight;
        if (hidden <= 1) continue;
        scrolling.add(box);
        const edge = box.getBoundingClientRect();
        if (!unfolded) {
          // Said with its numbers, read in the same instant: what the box holds, its limit,
          // how far the chapter has faded in, and the part that reaches lowest.
          const floor = edge.top + box.clientTop + box.clientHeight;
          let lowest = null;
          for (const el of box.querySelectorAll("*")) {
            const bottom = el.getBoundingClientRect().bottom;
            if (shown(el) && (!lowest || bottom > lowest.bottom))
              lowest = { el, bottom };
          }
          const gap = lowest && Math.round((lowest.bottom - floor) * 10) / 10;
          found.push(
            `has to scroll: ${name(box)} hides ${hidden} px (${box.scrollHeight} px in a box of ${box.clientHeight}, limit ${getComputedStyle(box).maxHeight}, in a ${width}x${height} window with the chapter shown ${chapter.dataset.show}${lowest ? `; ${name(lowest.el)} ends ${Math.abs(gap)} px ${gap < 0 ? "above" : "below"} the box's floor` : ""})`,
          );
        }
        if (edge.top < -1 || edge.bottom > height + 1)
          found.push(
            `off screen: the scrolling ${name(box)} [${Math.round(edge.top)}, ${Math.round(edge.bottom)}]`,
          );
      }
      const scrolled = (el) =>
        [...scrolling].some((box) => box !== el && box.contains(el));
      const hud = [...document.querySelectorAll(".hud a, .hud button")].filter(
        shown,
      );

      // The chapter's words: all of them on the screen, none under the page's own controls.
      for (const el of chapter.querySelectorAll("*")) {
        if (el.closest(".sr-only, svg, canvas")) continue;
        const text = [...el.childNodes].some(
          (node) => node.nodeType === Node.TEXT_NODE && node.textContent.trim(),
        );
        if (!text || !shown(el)) continue;
        // Inside a box that is scrolling, what matters is the box.
        if (scrolled(el)) continue;
        const box = el.getBoundingClientRect();
        if (
          box.left < -1 ||
          box.right > width + 1 ||
          box.top < -1 ||
          box.bottom > height + 1
        )
          found.push(
            `off screen: ${name(el)} [${Math.round(box.left)}, ${Math.round(box.top)}, ${Math.round(box.right)}, ${Math.round(box.bottom)}]`,
          );
        for (const control of hud) {
          if (control.contains(el)) continue;
          const q = control.getBoundingClientRect();
          const w = Math.min(box.right, q.right) - Math.max(box.left, q.left);
          const h = Math.min(box.bottom, q.bottom) - Math.max(box.top, q.top);
          if (w > 2 && h > 2)
            found.push(
              `words under a control: ${name(el)} and ${name(control)}`,
            );
        }
      }

      const title = document.getElementById(`${id}-title`);
      if (!title || !shown(title)) found.push("the chapter title is not shown");

      // Controls: on the screen, big enough to hit, not under anything, not on each other.
      const controls = [
        ...document.querySelectorAll(".hud a, .hud button, .rail a"),
        ...chapter.querySelectorAll("a, button"),
      ].filter(shown);
      const floor = touch ? 40 : 24;
      for (const el of controls) {
        if (scrolled(el)) continue;
        const box = el.getBoundingClientRect();
        if (
          box.left < -1 ||
          box.right > width + 1 ||
          box.top < -1 ||
          box.bottom > height + 1
        ) {
          found.push(`control off screen: ${name(el)}`);
          continue;
        }
        const inline = getComputedStyle(el).display === "inline";
        if (!inline && (box.width < floor - 0.5 || box.height < floor - 0.5))
          found.push(
            `small target: ${name(el)} ${Math.round(box.width)}x${Math.round(box.height)}`,
          );
        const top = document.elementFromPoint(
          box.left + box.width / 2,
          box.top + box.height / 2,
        );
        if (top && top !== el && !el.contains(top) && !top.contains(el))
          found.push(`covered: ${name(el)} is under ${name(top)}`);
      }
      for (let a = 0; a < controls.length; a++)
        for (let b = a + 1; b < controls.length; b++) {
          if (
            controls[a].contains(controls[b]) ||
            controls[b].contains(controls[a]) ||
            scrolled(controls[a]) ||
            scrolled(controls[b])
          )
            continue;
          const p = controls[a].getBoundingClientRect();
          const q = controls[b].getBoundingClientRect();
          const w = Math.min(p.right, q.right) - Math.max(p.left, q.left);
          const h = Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top);
          if (w > 2 && h > 2)
            found.push(
              `overlap: ${name(controls[a])} and ${name(controls[b])}`,
            );
        }
      // The title is not under the header's controls.
      if (title)
        for (const el of document.querySelectorAll(".hud a, .hud button")) {
          if (!shown(el)) continue;
          const p = title.getBoundingClientRect();
          const q = el.getBoundingClientRect();
          const w = Math.min(p.right, q.right) - Math.max(p.left, q.left);
          const h = Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top);
          if (w > 2 && h > 2) found.push(`the title runs under ${name(el)}`);
        }
      return found;
    },
    [index, CHAPTERS[index].id, Boolean(c.touch), unfolded],
  );
}

/**
 * Open what the chapter folds away, judge the layout again, and fold it back. `keep` is
 * called with what was found while the copy is still unfolded, to record the screen then.
 */
async function unfoldedProblems(page, index, c, keep) {
  const found = [];
  const more = page.locator(`[data-chapter="${index}"] .more:visible`);
  for (let i = 0; i < (await more.count()); i++) {
    const button = more.nth(i);
    const label = (await button.textContent()).trim();
    await (c.touch ? button.tap() : button.click());
    await page.waitForTimeout(ms(200));
    const unfolded = [];
    if ((await button.getAttribute("aria-expanded")) !== "true")
      unfolded.push(`"${label}" did not unfold`);
    for (const problem of await layoutProblems(page, index, c, true))
      unfolded.push(`with "${label}" unfolded, ${problem}`);
    if (unfolded.length) await keep?.(unfolded, true);
    found.push(...unfolded);
    await (c.touch ? button.tap() : button.click());
    await page.waitForTimeout(ms(150));
    if ((await button.getAttribute("aria-expanded")) !== "false")
      found.push(`"${label}" did not fold back`);
  }
  return found;
}

async function audit(page, name, c, include) {
  await reapplyForcedColors(page, c.forced);
  let builder = new AxeBuilder({ page }).withTags([
    "wcag2a",
    "wcag2aa",
    "wcag21a",
    "wcag21aa",
    "wcag22aa",
    "best-practice",
  ]);
  if (include) builder = builder.include(include);
  const report = await builder.analyze();
  await fs.writeFile(
    `${out}/${name}.axe.json`,
    JSON.stringify(
      {
        violations: report.violations,
        incomplete: report.incomplete.map((item) => ({
          id: item.id,
          nodes: item.nodes.map((node) => node.target),
        })),
        passes: report.passes.map((pass) => pass.id),
      },
      null,
      2,
    ),
  );
  return {
    incomplete: report.incomplete.length,
    violations: report.violations.map(
      (violation) =>
        `accessibility: ${violation.id} at ${violation.nodes
          .map((node) => node.target.join(" "))
          .join(
            ", ",
          )} (${violation.nodes[0]?.failureSummary?.replace(/\s+/g, " ") ?? ""})`,
    ),
  };
}

/** The scene alone, with the page's words hidden: its spread of brightness and a thumbnail. */
async function sceneLook(page) {
  const style = await page.addStyleTag({
    content:
      "main, .hud, .rail, #labels, .hint, .intro, .skip { visibility: hidden !important; }",
  });
  const shot = await page.screenshot({ type: "png" });
  await style.evaluate((node) => node.remove());
  const { data } = await sharp(shot)
    .resize(64, 40, { fit: "fill" })
    .greyscale()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const mean = data.reduce((sum, value) => sum + value, 0) / data.length;
  const spread = Math.sqrt(
    data.reduce((sum, value) => sum + (value - mean) ** 2, 0) / data.length,
  );
  return { mean, spread, data };
}
const difference = (a, b) =>
  a.reduce((sum, value, i) => sum + Math.abs(value - b[i]), 0) / a.length;

const statusOf = (page, index) =>
  page.locator(`[data-chapter="${index}"] p.sr-only[role="status"]`);
const press = (page, c, name, scope = page) => {
  const button = scope.getByRole("button", { name, exact: true });
  return c.touch ? button.tap() : button.click();
};

/** The hint beside the pointer, once the scene has had two frames to answer a move. */
const hintShown = (page) =>
  page.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() =>
          requestAnimationFrame(() =>
            resolve(document.querySelector(".hint--on")?.textContent ?? ""),
          ),
        ),
      ),
  );

/**
 * Wait for the scene to come to rest under a pointer that has stopped. The camera leans
 * toward the pointer over about a second of its own clock, and that clock runs slow once a
 * frame takes longer than a tenth of a second: so wait for the time and for a dozen frames.
 */
const comeToRest = (page) =>
  page.evaluate(
    () =>
      new Promise((resolve) => {
        const start = performance.now();
        let frames = 0;
        const tick = () =>
          ++frames >= 12 && performance.now() - start >= 1200
            ? resolve()
            : requestAnimationFrame(tick);
        requestAnimationFrame(tick);
      }),
  );

/**
 * Sweep the pointer over the scene until the hint beside it matches, and say where. The
 * sweep runs back and forth, so the pointer never jumps across the scene, and a match counts
 * only if it is still there once the camera has settled. Something small and far away can
 * slide under the pointer while the camera leans and be gone again a few frames later: a
 * fast machine clicks it in time, a slow one clicks where it was.
 */
async function findInScene(page, c, pattern) {
  const { width, height } = c.viewport;
  const columns = [];
  for (let x = 0.4; x <= 0.96; x += 0.03) columns.push(x);
  for (let y = 0.24, row = 0; y <= 0.92; y += 0.04, row++)
    for (const x of row % 2 ? [...columns].reverse() : columns) {
      await page.mouse.move(width * x, height * y);
      if (!pattern.test(await hintShown(page))) continue;
      await comeToRest(page);
      const hint = await hintShown(page);
      if (pattern.test(hint)) return { x: width * x, y: height * y, hint };
    }
  return null;
}
async function clickInScene(page, c, pattern) {
  const spot = await findInScene(page, c, pattern);
  assert(spot, `nothing in the scene offers "${pattern.source}"`);
  await page.mouse.click(spot.x, spot.y);
  // Leave the scene so a later click on a button is not also a click on the road.
  await page.mouse.move(8, c.viewport.height - 8);
  return spot;
}

/** Press a button from the keyboard and check it still has focus while it is busy. */
async function pressWithKeyboard(page, name, scope = page) {
  const button = scope.getByRole("button", { name, exact: true });
  await button.focus();
  await page.keyboard.press("Enter");
  await page.waitForTimeout(250);
  assert(
    await button
      .evaluate((node) => node === document.activeElement)
      .catch(() => false),
    `"${name}" keeps keyboard focus after it is pressed`,
  );
}

// ---------- Each station's controls ----------

async function playPerception(page, c) {
  const status = statusOf(page, 1);
  const overlay = page.getByRole("button", { name: "What the car sees" });
  await assert.doesNotReject(overlay.waitFor());
  assert.equal(await overlay.getAttribute("aria-pressed"), "true");
  await press(page, c, "What the car sees");
  assert.equal(await overlay.getAttribute("aria-pressed"), "false");
  if (!c.touch) {
    await page.keyboard.press("p");
    assert.equal(
      await overlay.getAttribute("aria-pressed"),
      "true",
      "the P key switches the overlay",
    );
  } else await press(page, c, "What the car sees");

  await press(page, c, "Send someone across");
  await assert.doesNotReject(
    status.filter({ hasText: "1 sent across so far." }).waitFor({
      state: "attached",
      timeout: ms(5000),
    }),
    "sending someone across is counted",
  );
  // The car notices, gives way, and drives on once the road is clear.
  await assert.doesNotReject(
    status
      .filter({ hasText: /Giving way|Stopped for a pedestrian/ })
      .waitFor({ state: "attached", timeout: ms(40000) }),
    "the car gives way to the person sent across",
  );
  await assert.doesNotReject(
    status
      .filter({ hasText: "Road clear" })
      .waitFor({ state: "attached", timeout: ms(60000) }),
    "the car drives on afterwards",
  );
  if (c.play === "full") {
    await clickInScene(page, c, /send someone across/i);
    await assert.doesNotReject(
      status.filter({ hasText: "2 sent across so far." }).waitFor({
        state: "attached",
        timeout: ms(5000),
      }),
      "a click on the road sends someone across",
    );
  }
  if (c.touch) {
    // A finger on the road does the same. Where the road is on the screen depends on the
    // camera, so a few spots above the sheet of words are tried.
    const { width, height } = c.viewport;
    let sent = false;
    for (const [x, y] of [
      [0.5, 0.3],
      [0.45, 0.36],
      [0.55, 0.25],
      [0.4, 0.4],
      [0.5, 0.2],
    ]) {
      await page.touchscreen.tap(width * x, height * y);
      sent = await status
        .filter({ hasText: "2 sent across so far." })
        .waitFor({ state: "attached", timeout: ms(1500) })
        .then(
          () => true,
          () => false,
        );
      if (sent) break;
    }
    assert(sent, "a tap on the road sends someone across");
  }
}

async function playPlatform(page, c) {
  const status = statusOf(page, 2);
  const told = (text, wait = 40000) =>
    status
      .filter({ hasText: text })
      .waitFor({ state: "attached", timeout: ms(wait) });
  await press(page, c, "Send as an application");
  await assert.doesNotReject(
    told("answered 1 of your requests over REST and 0 over MCP"),
    "a request sent as an application comes back over REST",
  );
  await press(page, c, "Send as an AI agent");
  await assert.doesNotReject(
    told("answered 1 of your requests over REST and 1 over MCP"),
    "a request sent as an agent comes back over MCP",
  );
  for (let moved = 1; moved <= 4; moved++) {
    await press(page, c, "Migrate a service");
    await assert.doesNotReject(
      told(`${moved} of 4 services on the new identity.`, 5000),
    );
  }
  await press(page, c, "Start the migration over");
  await assert.doesNotReject(
    told("0 of 4 services on the new identity.", 5000),
  );
  if (c.play === "full") {
    await clickInScene(page, c, /send a request from this application/i);
    await assert.doesNotReject(
      told("answered 2 of your requests over REST"),
      "a click on an application sends its request",
    );
    await clickInScene(page, c, /call a tool as the agent/i);
    await assert.doesNotReject(
      told("and 2 over MCP"),
      "a click on the agent calls a tool",
    );
    await clickInScene(page, c, /move the next service/i);
    await assert.doesNotReject(
      told("1 of 4 services on the new identity.", 5000),
      "a click on a service migrates it",
    );
  }
}

async function playResilience(page, c) {
  const status = statusOf(page, 3);
  const told = (text, wait = 40000) =>
    status
      .filter({ hasText: text })
      .waitFor({ state: "attached", timeout: ms(wait) });
  if (c.touch) await press(page, c, "Run the fix");
  else {
    // The button is busy while the fix runs, and must not let go of focus.
    const run = page.getByRole("button", { name: /Run the fix|Run it again/ });
    await run.focus();
    await page.keyboard.press("Enter");
    await page.waitForTimeout(250);
    assert(
      await run.evaluate((node) => node === document.activeElement),
      "the run button keeps keyboard focus while the fix runs",
    );
  }
  await assert.doesNotReject(
    told("48 of 48 servers secured. Run 1: 48 changed, 0 left alone."),
    "the first run secures every server",
  );
  await press(page, c, "Run it again");
  await assert.doesNotReject(
    told("48 of 48 servers secured. Run 2: nothing to change."),
    "a second run changes nothing",
  );
  await press(page, c, "Knock four out of line");
  await assert.doesNotReject(told("44 of 48 servers secured.", 5000));
  await assert.doesNotReject(told("4 out of line.", 5000));
  await press(page, c, "Run it again");
  await assert.doesNotReject(
    told("48 of 48 servers secured. Run 3: 4 changed, 44 left alone."),
    "the next run repairs only what drifted",
  );
  await press(page, c, "Switch one off");
  await assert.doesNotReject(
    told("You have switched off 1;", 5000),
    "a server can be switched off",
  );
  if (c.play === "full") {
    await clickInScene(page, c, /switch this server off/i);
    await assert.doesNotReject(
      told("You have switched off 2;", 5000),
      "a click on a server switches it off",
    );
  }
}

async function playMarkets(page, c, vigil, live = true) {
  const { report, order, first, alert, hashes } = vigil;
  const total = report.alerts.length;
  const status = statusOf(page, 4);
  await assert.doesNotReject(
    status
      .filter({
        hasText: `${total} alerts found; ${report.summary.participants_flagged.length} of ${report.match.teams.length} traders flagged.`,
      })
      .waitFor({ state: "attached", timeout: ms(60000) }),
    "the sweep finds every alert in the report",
  );
  const card = page.getByRole("group", { name: "The chosen alert" });
  const place = order.indexOf(first) + 1;
  await assert.doesNotReject(
    card.getByText(`Alert ${place} of ${total}`).waitFor(),
    "the card opens on the most serious alert",
  );
  assert.equal(
    (await card.locator(".evidence__title").textContent()).trim(),
    alert.title,
  );
  assert.equal(
    (await card.locator(".tag").textContent()).trim(),
    alert.severity,
  );
  assert.equal(
    (await card.locator(".evidence__meta").textContent()).trim(),
    `${alert.control} · ${alert.competitor} · ${clock(alert.time_start)} into the match`,
  );
  const result = card.locator(".evidence__result");
  const says = (text) =>
    result.filter({ hasText: text }).waitFor({ timeout: ms(30000) });
  const word = hashes === 1 ? "hash" : "hashes";
  const holds = `Proof holds: ${hashes} ${word} take this alert to the root in the report, ${report.alerts_merkle_root.slice(0, 10)}…`;
  await assert.doesNotReject(says("Not checked yet."));
  if (c.touch) await press(page, c, "Check the proof", card);
  else await pressWithKeyboard(page, "Check the proof", card);
  await assert.doesNotReject(says(holds), "the untouched alert's proof holds");

  await press(page, c, "Edit the alert", card);
  await assert.doesNotReject(
    says(
      `Severity changed from ${alert.severity} to ${alert.severity === "LOW" ? "INFO" : "LOW"} in a copy of the report.`,
    ),
  );
  await press(page, c, "Check the proof", card);
  await assert.doesNotReject(
    says(
      `Proof fails: with the severity changed, ${hashes} ${word} no longer reach the root in the report.`,
    ),
    "an edited alert's proof fails",
  );
  await press(page, c, "Undo the edit", card);
  await press(page, c, "Check the proof", card);
  await assert.doesNotReject(
    says(holds),
    "undoing the edit restores the proof",
  );

  // Stepping goes through the alerts in the order they happened, and wraps.
  const next = report.alerts[order[place % total]];
  await press(page, c, "Next alert", card);
  await assert.doesNotReject(
    card.getByText(`Alert ${(place % total) + 1} of ${total}`).waitFor(),
  );
  assert.equal(
    (await card.locator(".evidence__title").textContent()).trim(),
    next.title,
  );
  await assert.doesNotReject(says("Not checked yet."));
  await press(page, c, "Previous alert", card);
  await assert.doesNotReject(
    card.getByText(`Alert ${place} of ${total}`).waitFor(),
  );

  if (!live) return;
  if (c.play === "full") {
    const before = (
      await card.locator(".evidence__count").textContent()
    ).trim();
    await clickInScene(page, c, /read this alert/i);
    await assert.doesNotReject(
      page.waitForFunction(
        (before) =>
          document.querySelector(".evidence__count")?.textContent.trim() !==
          before,
        before,
        { timeout: ms(5000) },
      ),
      "a click on a marker opens its alert",
    );
  }
  await press(page, c, "Replay the sweep");
  await assert.doesNotReject(
    status
      .filter({ hasText: "Sweeping the recorded match for alerts." })
      .waitFor({ state: "attached", timeout: ms(5000) }),
    "the sweep can be replayed",
  );
  await assert.doesNotReject(
    status
      .filter({ hasText: `${total} alerts found;` })
      .waitFor({ state: "attached", timeout: ms(60000) }),
  );
}

async function checkContact(page) {
  const contact = page.locator('[data-chapter="5"]');
  const href = (name) =>
    contact.getByRole("link", { name }).first().getAttribute("href");
  assert.match(await href(/Email me/), /^mailto:[^@\s]+@[^@\s]+$/);
  assert.equal(await href(/Résumé/), "/Chibundu_Awandu_Resume.pdf");
  assert.equal(await href(/GitHub/), "https://github.com/ChibunduAwandu");
  assert.match(await href(/LinkedIn/), /^https:\/\/www\.linkedin\.com\/in\//);
}

async function checkCredits(page, c, name) {
  const opener = page.getByRole("button", { name: "Credits", exact: true });
  await (c.touch ? opener.tap() : opener.click());
  const dialog = page.getByRole("dialog", {
    name: "What is real here, and what is illustration.",
  });
  await assert.doesNotReject(dialog.waitFor(), "the credits open");
  assert(
    await dialog.evaluate((node) => node.contains(document.activeElement)),
    "focus moves into the credits",
  );
  for (const text of [
    "CC BY 4.0",
    "Darmstadt Graphics Group GmbH",
    "It is not affiliated with or endorsed by Optiver.",
    "This example was not anchored on a public chain.",
    "The hall's 48 servers stand in for the 40+ in my résumé.",
    "It shows no Apple systems, names, traffic or data",
  ])
    assert(
      (await dialog.textContent()).includes(text),
      `the credits say: ${text}`,
    );
  for (const file of [
    "licenses/ASSET-CREDITS.txt",
    "licenses/CC-BY-4.0.txt",
    "licenses/archivo-OFL.txt",
    "licenses/jetbrains-mono-OFL.txt",
  ])
    assert.equal(
      (await fetch(new URL(file, base))).status,
      200,
      `${file} is served`,
    );
  assert.deepEqual(
    (await audit(page, `${name}-credits`, c, "dialog")).violations,
    [],
    "the credits pass the accessibility scan",
  );
  await page.screenshot({ path: `${out}/${name}-credits.jpg`, type: "jpeg" });
  await page.keyboard.press("Escape");
  await assert.doesNotReject(
    dialog.waitFor({ state: "detached" }),
    "Escape closes the credits",
  );
  assert(
    await opener.evaluate((node) => node === document.activeElement),
    "focus returns to the Credits button",
  );
}

/** Tab through the whole page: what takes focus, in what order, and whether it shows. */
async function checkKeyboard(page) {
  // A fresh visit, so focus starts where a keyboard user's does: before everything.
  await page.goto(base, { waitUntil: "load" });
  await page.waitForFunction(() => !document.querySelector(".intro"), null, {
    timeout: ms(60000),
  });
  const stops = [];
  let within = null;
  for (let i = 0; i < 70; i++) {
    // Safari keeps plain Tab for form fields unless the visitor has turned on its "Press Tab
    // to highlight each item" setting; Option+Tab reaches everything either way.
    await page.keyboard.press(engineName === "webkit" ? "Alt+Tab" : "Tab");
    await page.waitForTimeout(60);
    // Give the camera time to travel when focus moves into another chapter.
    const chapter = await page.evaluate(
      () =>
        document.activeElement
          ?.closest?.("[data-chapter]")
          ?.getAttribute("data-chapter") ?? null,
    );
    if (chapter !== within) await page.waitForTimeout(ms(1200));
    within = chapter;
    const stop = await page.evaluate(() => {
      const el = document.activeElement;
      if (!el || el === document.body) return null;
      const style = getComputedStyle(el);
      const box = el.getBoundingClientRect();
      return {
        name: (el.getAttribute("aria-label") || el.textContent || "")
          .trim()
          .replace(/\s+/g, " "),
        chapter: el.closest("[data-chapter]")?.getAttribute("data-chapter"),
        outlined:
          style.outlineStyle !== "none" && parseFloat(style.outlineWidth) >= 2,
        hidden: Boolean(el.closest('[aria-hidden="true"]')),
        onScreen:
          box.width > 1 &&
          box.bottom > 0 &&
          box.top < window.innerHeight &&
          box.right > 0 &&
          box.left < window.innerWidth,
      };
    });
    if (!stop) break;
    if (stops.length && stop.name === stops[0].name) break;
    stops.push(stop);
  }
  const names = stops.map((stop) => stop.name);
  assert.equal(names[0], "Skip to content", "the skip link comes first");
  for (const expected of [
    "Résumé (PDF, opens in a new tab)",
    "Start the drive",
    "What the car sees",
    "Send as an application",
    "Migrate a service",
    "Run the fix",
    "Check the proof",
    "Email me",
    "Credits",
  ])
    assert(
      names.includes(expected),
      `Tab reaches "${expected}" (got: ${names.join(" | ")})`,
    );
  // Chapters are visited in reading order.
  const visited = stops
    .map((stop) => stop.chapter)
    .filter((chapter) => chapter !== undefined && chapter !== null)
    .map(Number);
  assert.deepEqual(
    visited,
    [...visited].sort((a, b) => a - b),
    "focus moves through the chapters in order",
  );
  for (const stop of stops) {
    assert(stop.outlined, `"${stop.name}" shows a focus outline`);
    assert(
      !stop.hidden,
      `"${stop.name}" is not hidden from assistive technology`,
    );
    assert(stop.onScreen, `"${stop.name}" is on screen when it takes focus`);
  }
  return names;
}

// ---------- The cases ----------

async function runNoJavaScript(page, c) {
  await page.goto(base, { waitUntil: "load" });
  const main = page.locator("noscript main, main.nojs");
  // With scripting off the browser parses <noscript> content into the page.
  await assert.doesNotReject(
    page.getByRole("heading", { level: 1, name: "Chibundu Awandu" }).waitFor(),
    "the page has its heading without JavaScript",
  );
  assert.equal(await page.getByRole("heading", { level: 2 }).count(), 4);
  assert.equal(
    await page
      .getByRole("link", { name: "my résumé" })
      .first()
      .getAttribute("href"),
    "/Chibundu_Awandu_Resume.pdf",
  );
  assert.match(
    await page.getByRole("link", { name: "email me" }).getAttribute("href"),
    /^mailto:/,
  );
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth + 1,
    ),
    "the plain page does not scroll sideways",
  );
  await page.screenshot({
    path: `${out}/${c.name}.jpg`,
    type: "jpeg",
    fullPage: true,
  });
  await main.first().waitFor();
  return { chapters: 0 };
}

async function runCase(browser, c, vigil) {
  const context = await browser.newContext({
    viewport: c.viewport,
    deviceScaleFactor: c.scale ?? 1,
    hasTouch: Boolean(c.touch),
    // Firefox has no mobile emulation: there a phone is a small window with a touch screen.
    ...(engineName === "firefox" ? {} : { isMobile: Boolean(c.touch) }),
    reducedMotion: c.reduced ? "reduce" : "no-preference",
    forcedColors: c.forced ? "active" : "none",
    javaScriptEnabled: c.js !== false,
  });
  // A tap or a click waits for the page to draw, so its limit stretches like the others.
  context.setDefaultTimeout(ms(30000));
  if (c.webgl === false)
    await context.addInitScript(() => {
      const real = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (kind, ...rest) {
        return /webgl/i.test(String(kind))
          ? null
          : real.call(this, kind, ...rest);
      };
    });
  const page = await context.newPage();
  const problems = watch(page);
  const notes = { incomplete: 0, looks: [] };
  // What can be judged chapter by chapter is gathered here, so one run names everything.
  const soft = [];
  try {
    if (process.env.WARMUP_BROWSER === "1") {
      // Allow the host's normal automatic browser check to finish in this session.
      // This does not bypass a CAPTCHA or change hosting security configuration.
      await page.goto(base, { waitUntil: "domcontentloaded" });
      await page.waitForTimeout(8000);
      problems.length = 0;
    }
    if (c.js === false) {
      await runNoJavaScript(page, c);
      assert.deepEqual(problems, [], "nothing went wrong on the page");
      return notes;
    }
    if (c.pacing) {
      await runPacing(context, c, notes);
      return notes;
    }
    if (c.sizes) {
      notes.sizes = await runSizes(page, c, soft);
      assert.deepEqual(soft, [], `${c.name}: every window size fits`);
      assert.deepEqual(problems, [], "nothing went wrong on the page");
      return notes;
    }

    await page.goto(base, { waitUntil: "load" });
    const live = c.webgl !== false;
    // The curtain lifts once the scene is ready, or at once when there is no scene.
    await assert.doesNotReject(
      page.waitForFunction(() => !document.querySelector(".intro"), null, {
        timeout: ms(60000),
      }),
      "the opening curtain lifts",
    );
    await assert.doesNotReject(
      page
        .locator(live ? ".stage--ok" : ".stage--none")
        .waitFor({ state: "attached", timeout: ms(30000) }),
      live ? "the scene is running" : "the page carries on without WebGL",
    );
    assert.equal(
      await page.locator(".stage canvas").count(),
      live ? 1 : 0,
      "one canvas when there is a scene, none when there is not",
    );

    // The way out to the résumé is always on screen.
    const resume = page.locator(".hud--top a[href$='.pdf']");
    assert.equal(
      (await fetch(new URL("Chibundu_Awandu_Resume.pdf", base))).status,
      200,
      "the résumé is served",
    );

    if (c.touch && engineName === "chromium")
      soft.push(...(await dragScrolls(page)).map((p) => `${c.name}: ${p}`));

    let previous = null;
    for (let index = 0; index < CHAPTERS.length; index++) {
      const chapter = CHAPTERS[index];
      const label = `${c.name}-${index}-${chapter.id}`;
      const note = (problems) =>
        soft.push(...problems.map((problem) => `${label}: ${problem}`));
      await goToChapter(page, index, c.reduced || !live ? 500 : 1700);
      assert.match(
        (await page.locator(`#${chapter.id}-title`).textContent()).replace(
          /\s+/g,
          " ",
        ),
        chapter.title,
      );
      await page.screenshot({
        path: `${out}/${label}.jpg`,
        type: "jpeg",
        quality: 80,
      });
      if (!(await resume.isVisible()))
        note(["the résumé link is not on screen"]);
      note(await layoutProblems(page, index, c));
      note(
        (await textBelowFloor(page)).map(
          (text) => `text below 12 px: ${JSON.stringify(text)}`,
        ),
      );
      const scan = await audit(page, label, c);
      notes.incomplete += scan.incomplete;
      note(scan.violations);
      note(await unfoldedProblems(page, index, c));
      if (live && !c.forced) {
        const look = await sceneLook(page);
        notes.looks.push(Number(look.spread.toFixed(1)));
        if (look.spread <= 6)
          note([
            `the scene is not drawn (brightness spread ${look.spread.toFixed(1)})`,
          ]);
        if (previous && difference(look.data, previous) <= 3)
          note(["the camera has not moved on from the last chapter"]);
        previous = look.data;
      }

      if (c.reduced && index >= 1 && index <= 3) {
        // With motion off the scenes stand still and say how to start them.
        await assert.doesNotReject(
          page
            .locator(`[data-chapter="${index}"] .note--state`)
            .filter({ hasText: "Motion is paused" })
            .waitFor(),
          `${label}: the paused note is shown`,
        );
      }
      if (!live && index >= 1 && index <= 3)
        await assert.doesNotReject(
          page
            .locator(`[data-chapter="${index}"] .note--state`)
            .filter({ hasText: "needs WebGL" })
            .waitFor(),
          `${label}: the page says the scene needs WebGL`,
        );

      if (c.play) {
        if (index === 1) await playPerception(page, c);
        if (index === 2) await playPlatform(page, c);
        if (index === 3) await playResilience(page, c);
        if (index === 4) await playMarkets(page, c, vigil);
      } else if (index === 4 && (c.reduced || !live || c.name === "laptop")) {
        // The proof does not need the scene, or motion.
        await playMarkets(page, c, vigil, false);
      }
      if (index === 5) await checkContact(page);
    }

    if (live) {
      // Pausing stops the scenes and says so; playing starts them again.
      await goToChapter(page, 2, 800);
      const paused = Boolean(c.reduced);
      await press(page, c, paused ? "Play motion" : "Pause motion");
      const send = page.getByRole("button", { name: "Send as an application" });
      assert.equal(await send.isDisabled(), !paused);
      await press(page, c, paused ? "Pause motion" : "Play motion");
      assert.equal(await send.isDisabled(), paused);
    } else
      assert.equal(
        await page.getByRole("button", { name: /motion/i }).count(),
        0,
        "no motion switch without a scene",
      );

    await checkCredits(page, c, c.name);

    if (c.play === "full") {
      // The rail jumps to a station and moves focus to its heading.
      await page.getByRole("link", { name: "Markets", exact: true }).click();
      await assert.doesNotReject(
        page
          .locator('[data-chapter="4"][data-live]')
          .waitFor({ state: "attached", timeout: ms(20000) }),
        "the rail travels to a station",
      );
      assert.equal(
        await page.evaluate(() => document.activeElement?.id),
        "markets-title",
      );
      notes.tabOrder = await checkKeyboard(page);
    }

    assert.deepEqual(soft, [], `${c.name}: every chapter is in order`);
    assert.deepEqual(problems, [], `${c.name}: nothing went wrong on the page`);
    return notes;
  } catch (error) {
    // A step that stopped the case should not hide what the chapters before it showed.
    if (soft.length && !String(error?.message).includes(soft[0]))
      error.message += `\nAlso found before that:\n  ${soft.join("\n  ")}`;
    throw error;
  } finally {
    await context.close();
  }
}

/**
 * The numbers behind a layout finding, for reading afterwards: the window, how far the
 * chapter has faded in, and each box of its words (where it is, what it holds, its limit).
 */
function boxes(page, index) {
  return page.evaluate((index) => {
    const chapter = document.querySelector(`[data-chapter="${index}"]`);
    // What the viewport units come to here: a sheet's height limit is written in them.
    const ruler = document.createElement("div");
    ruler.style.cssText =
      "position:fixed;top:0;left:0;width:1px;visibility:hidden";
    document.body.append(ruler);
    const units = {};
    for (const unit of ["vh", "svh", "dvh"]) {
      ruler.style.height = `100${unit}`;
      units[unit] = ruler.getBoundingClientRect().height;
    }
    ruler.remove();
    const tenth = (value) => Math.round(value * 10) / 10;
    return {
      window: [window.innerWidth, window.innerHeight],
      units,
      chapter: {
        show: chapter.dataset.show,
        live: chapter.hasAttribute("data-live"),
        // How far through the chapter the page is scrolled (0 at its top, 1 at its end).
        scrolled:
          Math.round(
            (-chapter.getBoundingClientRect().top / chapter.offsetHeight) *
              1000,
          ) / 1000,
      },
      boxes: [
        ...chapter.querySelectorAll(
          ".chapter__stick, .chapter__sheet, .chapter__sheet > *, .panel > *",
        ),
      ].map((el) => {
        const box = el.getBoundingClientRect();
        const style = getComputedStyle(el);
        return {
          el: `${el.tagName.toLowerCase()}.${el.classList[0] ?? ""}`,
          ...(el.dataset.open ? { open: el.dataset.open } : {}),
          at: [box.left, box.top, box.width, box.height].map(tenth),
          holds: [el.clientHeight, el.scrollHeight],
          ...(style.display === "block" ? {} : { display: style.display }),
          ...(style.maxHeight === "none" ? {} : { limit: style.maxHeight }),
          ...(style.opacity === "1" ? {} : { opacity: style.opacity }),
          ...(style.transform === "none" ? {} : { moved: style.transform }),
        };
      }),
    };
  }, index);
}

/** One page, resized through common windows: every chapter must fit each of them. */
async function runSizes(page, c, soft) {
  await page.goto(base, { waitUntil: "load" });
  await page.waitForFunction(() => !document.querySelector(".intro"), null, {
    timeout: ms(60000),
  });
  for (const [width, height] of c.sizes) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(ms(350));
    for (let index = 0; index < CHAPTERS.length; index++) {
      const label = `${width}x${height} ${CHAPTERS[index].id}`;
      const file = `${out}/${c.name}-${width}x${height}-${CHAPTERS[index].id}`;
      // A finding is recorded the moment it is made, numbers first: the next step (unfolding
      // the copy, or folding it back) changes what is on the screen. `again` is what the
      // same check finds once the picture has been taken, a frame or more later.
      let kept = false;
      const keep = async (found, unfolded = false) => {
        if (kept) return;
        kept = true;
        const record = { found, ...(await boxes(page, index)) };
        await page.screenshot({
          path: `${file}.jpg`,
          type: "jpeg",
          quality: 80,
        });
        record.again = await layoutProblems(page, index, c, unfolded);
        await fs.writeFile(
          `${file}.boxes.json`,
          JSON.stringify(record, null, 2),
        );
      };
      try {
        await goToChapter(page, index, 250);
        const arriving = await layoutProblems(page, index, c);
        if (arriving.length) await keep(arriving);
        const unfolding = await unfoldedProblems(page, index, c, keep);
        soft.push(
          ...[...arriving, ...unfolding].map(
            (problem) => `${label}: ${problem}`,
          ),
        );
      } catch (error) {
        // The error names a selector at most: say which size and chapter it was.
        error.message = `${label}: ${error.message}`;
        throw error;
      }
    }
  }
  return c.sizes.length;
}

/** What a first visit has to download, from the build itself. */
async function weigh() {
  const files = [];
  const walk = async (dir) => {
    for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
      const file = path.join(dir, entry.name);
      if (entry.isDirectory()) await walk(file);
      else files.push(file);
    }
  };
  await walk("dist");
  const sized = await Promise.all(
    files.map(async (file) => {
      const bytes = await fs.readFile(file);
      const text = /\.(js|css|html|json|svg|txt|xml|webmanifest)$/.test(file);
      return {
        file: file.replace(/^dist\//, ""),
        bytes: bytes.length,
        sent: text ? gzipSync(bytes).length : bytes.length,
      };
    }),
  );
  const total = (test) =>
    sized
      .filter((item) => test(item.file))
      .reduce((sum, item) => sum + item.sent, 0);
  const weight = {
    script: total((file) => file.endsWith(".js")),
    style: total((file) => file.endsWith(".css")),
    car: total((file) => file === "models/car.glb"),
    // A browser takes one format of each typeface, and only the subsets the text uses.
    fonts: total((file) => /latin-(wdth|wght)-normal.*\.woff2$/.test(file)),
    everything: sized.reduce((sum, item) => sum + item.bytes, 0),
  };
  weight.firstVisit = weight.script + weight.style + weight.car + weight.fonts;
  assert(
    weight.script < 440_000,
    `scripts are ${weight.script} bytes compressed, over the 440 kB budget`,
  );
  assert(
    weight.car < 2_500_000,
    `the car model is ${weight.car} bytes, over the 2.5 MB budget`,
  );
  assert(
    weight.firstVisit < 3_200_000,
    `a first visit downloads ${weight.firstVisit} bytes, over the 3.2 MB budget`,
  );
  // The card shown when the link is shared: the file the page names is in the build, and
  // small enough for the preview fetchers that give up on large images.
  const head = await fs.readFile("dist/index.html", "utf8");
  for (const property of ["og:image", "twitter:image"]) {
    const named = head.match(
      new RegExp(`(?:property|name)="${property}"\\s+content="([^"]+)"`),
    )?.[1];
    assert(named, `index.html names its ${property}`);
    const card = sized.find(
      (item) => item.file === new URL(named).pathname.slice(1),
    );
    assert(card, `${named} is in the build`);
    assert(
      card.bytes < 300_000,
      `the link-preview image is ${card.bytes} bytes, over 300 kB`,
    );
  }
  // Nothing of the earlier site is shipped.
  for (const gone of [
    "models/panda-motion.glb",
    "models/manifest.json",
    "asset-previews",
    "licenses/khronos-marks.txt",
    "social-preview.png",
  ])
    assert(
      !sized.some((item) => item.file.startsWith(gone)),
      `${gone} is no longer shipped`,
    );
  return weight;
}

// ---------- Run ----------

// The workflow asks which parts there are and starts a job for each.
if (process.argv.includes("--parts")) {
  console.log(JSON.stringify(PARTS));
  process.exit(0);
}
const wanted = wantedCases();
await fs.mkdir(out, { recursive: true });
const chrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const executablePath = await fs.access(chrome).then(
  () => chrome,
  () => undefined,
);
const server = local
  ? spawn(
      process.execPath,
      [
        "node_modules/vite/bin/vite.js",
        "preview",
        "--host",
        "127.0.0.1",
        "--port",
        String(PORT),
        "--strictPort",
      ],
      { stdio: "pipe" },
    )
  : null;
const results = [];
let failed = 0;
let close;
try {
  if (server) {
    let ready = false;
    for (let i = 0; i < 80 && !ready; i++) {
      ready = await fetch(base).then(
        (response) => response.ok,
        () => false,
      );
      if (!ready) await new Promise((resolve) => setTimeout(resolve, 250));
    }
    assert(
      ready,
      "the preview server did not start: run `npm run build` first",
    );
  }
  const weight = local ? await weigh() : null;
  if (weight)
    console.log(
      `PASS weight: first visit ${(weight.firstVisit / 1e6).toFixed(2)} MB (scripts ${(weight.script / 1e3).toFixed(0)} kB, car ${(weight.car / 1e6).toFixed(2)} MB, fonts ${(weight.fonts / 1e3).toFixed(0)} kB, styles ${(weight.style / 1e3).toFixed(0)} kB)`,
    );
  const vigil = await readReport();
  console.log(
    `PASS report: ${vigil.report.alerts.length} alerts, root ${vigil.report.alerts_merkle_root.slice(0, 10)}…, checked independently`,
  );

  const launched = await launchVerificationBrowser({
    executablePath,
    headless: true,
    args:
      process.platform === "darwin"
        ? ["--ignore-gpu-blocklist", "--enable-gpu", "--use-angle=metal"]
        : ["--ignore-gpu-blocklist", "--enable-unsafe-swiftshader"],
  });
  close = launched.close;
  const chosen = wanted.filter((c) => {
    // Safari has no forced-colours mode to emulate.
    const skip = Boolean(c.forced) && engineName === "webkit";
    if (skip) console.log(`SKIP ${c.name}: ${engineName} has no such mode`);
    return !skip;
  });
  assert(chosen.length, `${engineName} runs none of what was asked for`);
  for (const c of chosen) {
    const started = Date.now();
    try {
      const notes = await runCase(launched.browser, c, vigil);
      const seconds = ((Date.now() - started) / 1000).toFixed(0);
      results.push({
        case: c.name,
        ok: true,
        seconds: Number(seconds),
        ...notes,
      });
      console.log(
        `PASS ${c.name} (${seconds} s${notes.incomplete ? `, ${notes.incomplete} accessibility checks left for a person` : ""}${notes.remark ? `; ${notes.remark}` : ""})`,
      );
    } catch (error) {
      failed++;
      results.push({
        case: c.name,
        ok: false,
        error: String(error?.message ?? error),
      });
      const where = String(error?.stack ?? "")
        .split("\n")
        .find((line) => line.includes("verify-site.mjs"));
      console.log(
        `FAIL ${c.name}: ${error?.message ?? error}\n  ${where?.trim() ?? ""}`,
      );
    }
  }
  await fs.writeFile(
    `${out}/results.json`,
    JSON.stringify({ base, weight, results }, null, 2),
  );
} finally {
  await close?.();
  server?.kill();
}
if (failed) {
  console.log(`${failed} of ${results.length} configurations failed.`);
  process.exit(1);
}
console.log(`All ${results.length} configurations passed.`);
