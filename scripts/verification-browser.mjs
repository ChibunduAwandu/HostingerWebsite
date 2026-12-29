import { chromium, firefox, webkit } from "playwright";

/**
 * VERIFY_BROWSER=webkit runs a suite in Safari's engine, VERIFY_BROWSER=firefox in Firefox's
 * (`npx playwright install webkit firefox` first). The default is Chrome.
 */
export const engineName = process.env.VERIFY_BROWSER || "chromium";
const engine = { chromium, firefox, webkit }[engineName];
if (!engine)
  throw new Error(
    `VERIFY_BROWSER must be chromium, webkit or firefox, not "${engineName}"`,
  );

/** Visible text rendered below the site's 12px floor. */
export function textBelowFloor(page, floor = 12) {
  return page.evaluate((floor) => {
    const found = [];
    for (const el of document.querySelectorAll("body *")) {
      if (el.closest("svg, noscript, dialog:not([open])")) continue;
      const text = [...el.childNodes]
        .filter((node) => node.nodeType === Node.TEXT_NODE)
        .map((node) => node.textContent)
        .join("")
        .trim();
      if (!text) continue;
      const style = getComputedStyle(el);
      const box = el.getBoundingClientRect();
      // Skip hidden nodes and the 1px screen-reader-only clip.
      if (style.visibility === "hidden" || box.width <= 1 || box.height <= 1)
        continue;
      const size = parseFloat(style.fontSize);
      if (size < floor) found.push(`${size}px "${text.slice(0, 40)}"`);
    }
    return found;
  }, floor);
}

/**
 * Chrome stops painting emulated forced colours, while still matching the media query, once a
 * screenshot taller than the viewport has been captured. That leaves a state no visitor can
 * reach: the page's own forced-colours rules applied over its ordinary backgrounds. Call this
 * before auditing so a scan measures what a high-contrast visitor actually sees.
 */
export async function reapplyForcedColors(page, forced) {
  if (forced) await page.emulateMedia({ forcedColors: "active" });
}

/**
 * VERIFY_SLOWDOWN=4 rehearses a hosted CI runner on a fast machine: WebGL is rendered in
 * software and every page's main thread runs that many times slower. Waits that only hold
 * on a fast machine, and motion that depends on the frame rate, fail here first.
 */
const slowdown = Number(process.env.VERIFY_SLOWDOWN) || 1;

function slowEveryPage(browser) {
  const newContext = browser.newContext.bind(browser);
  browser.newContext = async (...args) => {
    const context = await newContext(...args);
    context.on("page", (page) =>
      context
        .newCDPSession(page)
        .then((session) =>
          session.send("Emulation.setCPUThrottlingRate", { rate: slowdown }),
        )
        .catch((error) =>
          console.warn(`A page was not slowed down: ${error.message}`),
        ),
    );
    return context;
  };
}

export async function launchVerificationBrowser(options) {
  if (engineName !== "chromium") {
    if (slowdown > 1)
      throw new Error("VERIFY_SLOWDOWN needs Chrome: it is not offered here.");
    console.log(`Running in ${engineName} instead of Chrome.`);
    // The path and switches the caller passes are Chrome's.
    options = { headless: options.headless };
  }
  if (slowdown > 1)
    console.log(
      `Rehearsing a slow machine: software WebGL, main thread ${slowdown}x slower.`,
    );
  // Own a separate process so test teardown never waits on Chrome's GUI shutdown.
  const server = await engine.launchServer({
    ...options,
    host: "127.0.0.1",
    args: [
      ...(options.args ?? []),
      ...(slowdown > 1
        ? ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"]
        : []),
    ],
  });
  const close = async () => {
    const child = server.process();
    // Chrome helpers can inherit a pipe after the main process has exited.
    // Release only this owned process's pipes so Playwright observes `close`.
    const releasePipes = () =>
      child.stdio.forEach((stream) => stream?.destroy());
    if (child.exitCode !== null || child.signalCode !== null) releasePipes();
    else child.once("exit", releasePipes);
    await server.kill();
  };
  try {
    const browser = await engine.connect(server.wsEndpoint());
    if (slowdown > 1) slowEveryPage(browser);
    return { browser, close };
  } catch (error) {
    await close();
    throw error;
  }
}
