// Takes the link-preview image (public/social-card.jpg, 1200×630) from the site's own
// opening shot, so the card shown when the link is shared is what a visitor then sees.
//
//   npm run build && npm run social
import fs from "node:fs/promises";
import { spawn } from "node:child_process";
import sharp from "sharp";
import { launchVerificationBrowser } from "./verification-browser.mjs";

const PORT = 4275;
const base = process.env.BASE_URL || `http://127.0.0.1:${PORT}/`;
const chrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const executablePath = await fs.access(chrome).then(
  () => chrome,
  () => undefined,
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
        String(PORT),
        "--strictPort",
      ],
      { stdio: "pipe" },
    );
let close;
try {
  for (let i = 0; i < 80; i++) {
    if (
      await fetch(base).then(
        (response) => response.ok,
        () => false,
      )
    )
      break;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  const launched = await launchVerificationBrowser({
    executablePath,
    headless: true,
    args:
      process.platform === "darwin"
        ? ["--ignore-gpu-blocklist", "--enable-gpu", "--use-angle=metal"]
        : ["--ignore-gpu-blocklist", "--enable-unsafe-swiftshader"],
  });
  close = launched.close;
  const page = await launched.browser.newPage({
    viewport: { width: 1200, height: 630 },
    deviceScaleFactor: 1,
  });
  await page.goto(base, { waitUntil: "load" });
  await page.waitForFunction(() => !document.querySelector(".intro"), null, {
    timeout: 60000,
  });
  // The card shows the name and the car: the page's controls would only be clutter.
  await page.addStyleTag({
    content:
      ".hud, .rail, .cue, .hint, .skip, .hero .actions { display: none !important; }",
  });
  // Let the headlights' reflections and the rain settle into a typical frame.
  await page.waitForTimeout(2500);
  const shot = await page.screenshot({ type: "png" });
  // A photograph of a scene: JPEG keeps it well under the 300 kB some preview fetchers stop
  // at, and full-resolution colour keeps the edges of the name clean.
  await sharp(shot)
    .jpeg({ quality: 86, mozjpeg: true, chromaSubsampling: "4:4:4" })
    .toFile("public/social-card.jpg");
  const { size } = await fs.stat("public/social-card.jpg");
  console.log(`public/social-card.jpg: ${(size / 1000).toFixed(0)} kB`);
} finally {
  await close?.();
  server?.kill();
}
