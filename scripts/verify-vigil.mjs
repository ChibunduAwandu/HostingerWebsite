import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import AxeBuilder from "@axe-core/playwright";
import {
  launchVerificationBrowser,
  reapplyForcedColors,
  textBelowFloor,
} from "./verification-browser.mjs";

const base = process.env.BASE_URL || "http://127.0.0.1:4280/";
const out = "test-artifacts/vigil";
await fs.mkdir(out, { recursive: true });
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
        "4280",
        "--strictPort",
      ],
      { stdio: "pipe" },
    );
const results = [];
let closeBrowser;

/** SHA-256 of the example report as published in the Vigil repository. */
const published =
  "899390c1b7bf7339b520018762da8fa415d161a6627f739108d52cd7a83734e8";
const sha256 = (data) => createHash("sha256").update(data).digest("hex");
const digest = (...parts) =>
  createHash("sha256").update(Buffer.concat(parts)).digest();
// RFC 6962 Merkle root, written here independently of the page's implementation.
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
const rootOfReport = (text, alerts) =>
  merkleRoot(
    alertSlices(text, alerts).map((alert) =>
      digest(Buffer.from([0]), Buffer.from(alert, "utf8")),
    ),
  ).toString("hex");
const metricValue = (value) =>
  value === null
    ? "none"
    : typeof value === "boolean"
      ? value
        ? "yes"
        : "no"
      : typeof value === "number"
        ? value.toLocaleString("en-US", { maximumFractionDigits: 3 })
        : value;
const titleCase = (value) => value.charAt(0) + value.slice(1).toLowerCase();

async function audit(page, name, forced) {
  await reapplyForcedColors(page, forced);
  const report = await new AxeBuilder({ page })
    .include("#vigil")
    .withTags([
      "wcag2a",
      "wcag2aa",
      "wcag21a",
      "wcag21aa",
      "wcag22aa",
      "best-practice",
    ])
    .analyze();
  await fs.writeFile(
    `${out}/${name}.json`,
    JSON.stringify(
      {
        violations: report.violations,
        incomplete: report.incomplete,
        passes: report.passes.map((p) => p.id),
      },
      null,
      2,
    ),
  );
  assert.deepEqual(
    report.violations.map((v) => ({
      id: v.id,
      targets: v.nodes.map((n) => n.target),
      reasons: v.nodes.map((n) => n.failureSummary),
    })),
    [],
    name,
  );
  const layout = await page.evaluate(() => {
    const issues = [];
    if (document.documentElement.scrollWidth > innerWidth + 1)
      issues.push("Horizontal page overflow");
    // The timeline marks are pointer shortcuts; the stepper reaches every alert they do.
    for (const el of document.querySelectorAll(
      "#vigil button:not(.vigil-mark), #vigil summary, #vigil input",
    )) {
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      if (r.width < 43 || r.height < 43)
        issues.push(`Small target: ${el.textContent || el.ariaLabel}`);
      if (r.left < -1 || r.right > innerWidth + 1)
        issues.push(`Clipped target: ${el.textContent || el.ariaLabel}`);
    }
    // Stand-alone links. Links inside a sentence are covered by axe's target-size rule.
    for (const el of document.querySelectorAll(
      ".vigil-header a, .vigil-rules a",
    )) {
      const r = el.getBoundingClientRect();
      if (r.width && r.height < 24)
        issues.push(`Small link: ${el.textContent}`);
    }
    for (const el of document.querySelectorAll(
      ".vigil-board, .vigil-detail, .vigil-verify, .vigil-facts, .vigil-ledger article, .vigil-lane-label, .vigil-checks li, .vigil-traders table",
    )) {
      if (el.scrollWidth > el.clientWidth + 2)
        issues.push(`Text overflow: ${el.className || el.tagName}`);
    }
    const detail = document
      .querySelector(".vigil-detail")
      .getBoundingClientRect();
    const verify = document
      .querySelector(".vigil-verify")
      .getBoundingClientRect();
    if (
      Math.min(detail.right, verify.right) -
        Math.max(detail.left, verify.left) >
        1 &&
      Math.min(detail.bottom, verify.bottom) -
        Math.max(detail.top, verify.top) >
        1
    )
      issues.push("The alert and the verification panel overlap");
    return issues;
  });
  assert.deepEqual(layout, [], `${name} layout`);
  assert.deepEqual(await textBelowFloor(page), [], `${name} small text`);
  results.push({
    name,
    violations: 0,
    manualReview: report.incomplete.map((v) => v.id),
  });
  console.log(`PASS ${name}`);
}

try {
  if (server)
    await new Promise((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error("Preview startup timed out")),
        15000,
      );
      server.once("exit", (code) => {
        clearTimeout(timer);
        reject(new Error(`Preview exited ${code}`));
      });
      server.stdout.on("data", (data) => {
        if (data.toString().includes("4280")) {
          clearTimeout(timer);
          resolve();
        }
      });
    });
  const launched = await launchVerificationBrowser({
    executablePath,
    headless: true,
  });
  closeBrowser = launched.close;
  for (const config of [
    { name: "desktop", width: 1440 },
    { name: "tablet", width: 768 },
    { name: "mobile", width: 390 },
    { name: "reflow-320", width: 320 },
    { name: "text-200", width: 1280, text: true },
    { name: "text-spacing", width: 390, spacing: true },
    { name: "reduced-motion", width: 390, reduced: true },
    { name: "forced-colors", width: 390, forced: true },
    { name: "report-unavailable", width: 390, unavailable: true },
  ].filter((c) => !process.env.CASE || c.name === process.env.CASE)) {
    const context = await launched.browser.newContext({
      viewport: { width: config.width, height: 1000 },
      reducedMotion: config.reduced ? "reduce" : "no-preference",
      forcedColors: config.forced ? "active" : "none",
    });
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    page.setDefaultNavigationTimeout(15000);
    const errors = [],
      writes = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("request", (request) => {
      if (!["GET", "HEAD"].includes(request.method()))
        writes.push(request.url());
    });
    // The report as the site serves it, read here without the page's help.
    const served = await context.request.get(
      new URL("/vigil/quickstart.json", base).href,
    );
    assert.equal(served.status(), 200);
    const bytes = await served.body();
    assert.equal(
      sha256(bytes),
      published,
      "The served report is not byte-for-byte the one published in the repository",
    );
    const report = JSON.parse(bytes.toString("utf8"));
    const catalogue = report.rulebook.controls_run;
    assert.equal(
      rootOfReport(bytes.toString("utf8"), report.alerts),
      report.alerts_merkle_root,
      "The root stated in the report is not the Merkle root of its alerts",
    );
    // The report is held back until the board has been read as it stands without it.
    let release;
    const held = new Promise((resolve) => (release = resolve));
    await page.route("**/vigil/quickstart.json", async (route) => {
      if (config.unavailable) return route.abort();
      await held;
      await route.continue();
    });
    await page.goto(`${base}#vigil`, { waitUntil: "load" });
    await page.evaluate(() => document.fonts.ready);
    if (config.text)
      await page.addStyleTag({ content: "html{font-size:200%!important}" });
    if (config.spacing)
      await page.addStyleTag({
        content:
          "*{line-height:1.5!important;letter-spacing:.12em!important;word-spacing:.16em!important}p{margin-bottom:2em!important}",
      });
    const section = page.locator("#vigil");
    const board = section.getByTestId("vigil-board");
    await section.scrollIntoViewIfNeeded();
    const check = (state) =>
      audit(page, `${config.name}-${state}`, config.forced);
    const capture = async (file) => {
      await board.scrollIntoViewIfNeeded();
      await page.screenshot({ path: `${out}/${file}` });
    };
    assert.equal(
      await section
        .getByRole("link", { name: /Read the code on GitHub/ })
        .getAttribute("href"),
      "https://github.com/ChibunduAwandu/vigil",
    );
    assert.match(
      await section.locator(".vigil-source-note").innerText(),
      /not affiliated with or endorsed by Optiver/,
    );
    // Every headline figure is the report's own.
    const number = (value) => value.toLocaleString("en-US");
    assert.deepEqual(
      await section.locator(".vigil-facts dd").allTextContents(),
      [
        number(report.match.events),
        number(Object.keys(catalogue).length),
        number(report.alerts.length),
        number(report.summary.integrity.trade_reports_checked),
      ],
    );
    assert.equal(Math.round(report.match.duration_seconds / 60), 15);
    assert.equal(Object.keys(catalogue).length, 10);
    assert.equal(Object.keys(report.summary.by_control).length, 7);
    assert.equal(report.summary.integrity.discrepancies, 0);
    assert.equal(report.match.teams.length, 9);
    assert.equal(report.summary.participants_flagged.length, 6);
    const lanes = section.locator(".vigil-lane");
    const laneTitles = () =>
      lanes.evaluateAll((items) =>
        items.map((item) => [
          item.dataset.control,
          item.querySelector(".vigil-control-title").textContent,
        ]),
      );
    const expectedLanes = Object.entries(catalogue).map(([id, control]) => [
      id,
      control.title,
    ]);
    if (config.unavailable) {
      await section
        .locator('[data-testid="vigil-board"][data-state="failed"]')
        .waitFor();
      assert.match(
        await board.getByRole("alert").innerText(),
        /could not be loaded/,
      );
      assert.match(
        await board.getByRole("link", { name: /GitHub/ }).getAttribute("href"),
        /ChibunduAwandu\/vigil\/blob\/main\/docs\/examples\/quickstart\.md$/,
      );
      assert.equal(await board.locator(".vigil-mark").count(), 0);
      await reapplyForcedColors(page, config.forced);
      const scan = await new AxeBuilder({ page }).include("#vigil").analyze();
      assert.deepEqual(
        scan.violations.map((v) => v.id),
        [],
        "report-unavailable",
      );
      assert.deepEqual(await textBelowFloor(page), []);
      assert(
        await page
          .getByRole("heading", { name: "Chibundu Awandu" })
          .first()
          .isVisible(),
        "The rest of the page must survive a missing report",
      );
      results.push({ name: config.name, violations: 0 });
      console.log(`PASS ${config.name}`);
      await context.close();
      continue;
    }
    // Before the report arrives the lanes come from a list built into the page. It must
    // agree with the report's own catalogue, in name and in order.
    await lanes.nth(expectedLanes.length - 1).waitFor();
    assert.notEqual(await board.getAttribute("data-state"), "ready");
    assert.deepEqual(
      await laneTitles(),
      expectedLanes,
      "built-in control list",
    );
    assert.equal(await board.locator(".vigil-mark").count(), 0);
    assert(
      await board.getByRole("button", { name: "Next alert" }).isDisabled(),
      "Nothing to step through before the report arrives",
    );
    release();
    await section
      .locator('[data-testid="vigil-board"][data-state="ready"]')
      .waitFor();
    await page.waitForLoadState("networkidle");
    assert.deepEqual(
      await laneTitles(),
      expectedLanes,
      "report's control list",
    );
    const okay = (name, value) =>
      board
        .locator(`[data-check="${name}"][data-ok="${value}"]`)
        .waitFor({ timeout: 10000 });
    const codes = (name) =>
      board.locator(`[data-check="${name}"] code`).allTextContents();
    const ordered = report.alerts
      .map((alert, index) => ({ alert, index }))
      .sort(
        (a, b) => a.alert.time_start - b.alert.time_start || a.index - b.index,
      );
    const selected = async () => {
      const id = await board.getAttribute("data-selected");
      return report.alerts.find((alert) => alert.alert_id === id);
    };
    const showsAlert = async (alert) => {
      const detail = board.getByTestId("vigil-detail");
      assert.equal(await board.getAttribute("data-selected"), alert.alert_id);
      assert.equal(
        await detail.getByRole("heading", { level: 4 }).innerText(),
        alert.title,
      );
      assert.equal(
        await detail.locator(".vigil-description").innerText(),
        alert.description,
      );
      assert.equal(
        await detail.locator(".vigil-severity").innerText(),
        titleCase(alert.severity),
      );
      assert.match(
        await detail.locator(".vigil-who").innerText(),
        new RegExp(`Trader ${alert.competitor}`),
      );
      assert.deepEqual(
        await detail
          .locator(".vigil-metrics > div")
          .evaluateAll((items) =>
            items.map((item) => [
              item.querySelector("dt").textContent,
              item.querySelector("dd").textContent,
            ]),
          ),
        Object.entries(alert.metrics).map(([key, value]) => [
          key.replace(/_/g, " "),
          metricValue(value),
        ]),
      );
      const evidence = await detail.locator(".vigil-evidence").innerText();
      if (alert.evidence.length)
        assert(
          evidence.includes(`#${alert.evidence[0]}`),
          `evidence for ${alert.alert_id}`,
        );
      else assert.match(evidence, /No single event/);
      assert.deepEqual(
        await detail
          .locator(".vigil-rules a")
          .evaluateAll((links) =>
            links.map((link) => link.getAttribute("href")),
          ),
        alert.regulations.map((key) => report.regulations_cited[key].url),
      );
      assert.equal(
        await detail.locator(".vigil-alert-id").innerText(),
        alert.alert_id,
      );
    };

    // 1. What is on the page is what the report says.
    for (const [id] of Object.entries(catalogue)) {
      const lane = section.locator(`.vigil-lane[data-control="${id}"]`);
      const count = report.summary.by_control[id] ?? 0;
      assert.equal(await lane.locator(".vigil-mark").count(), count, id);
      assert.equal(
        await lane.locator(".vigil-count").innerText(),
        count ? String(count) : "none",
      );
      assert.equal(await lane.getByRole("button").count(), count ? 1 : 0);
    }
    assert.equal(
      await board.locator(".vigil-mark").count(),
      report.alerts.length,
    );
    assert.equal(
      await board
        .locator(
          '.vigil-mark:not([tabindex="-1"]), .vigil-track:not([aria-hidden="true"])',
        )
        .count(),
      0,
      "Timeline marks must stay out of the tab order",
    );
    const first = report.alerts.find((alert) => alert.control === "MKT-01");
    await showsAlert(first);

    // 2. The three integrity checks, against values computed here in Node.
    await okay("fingerprint", true);
    await okay("root", true);
    await okay("proof", true);
    assert.deepEqual(await codes("fingerprint"), [published, published]);
    assert.deepEqual(await codes("root"), [
      report.alerts_merkle_root,
      report.alerts_merkle_root,
    ]);
    assert.match(
      await board.locator('[data-check="proof"]').innerText(),
      new RegExp(
        `leaf ${report.alerts.indexOf(first) + 1} of ${report.alerts.length}`,
      ),
    );
    await check("ready");
    await capture(`${config.name}-board.png`);

    // 3. Stepping walks the alerts in the order they were raised, and wraps.
    const position = board.getByTestId("vigil-position");
    const at = ordered.findIndex(({ alert }) => alert === first);
    assert.equal(
      await position.innerText(),
      `Alert ${at + 1} of ${ordered.length}`,
    );
    await board.getByRole("button", { name: "Next alert" }).click();
    await showsAlert(ordered[(at + 1) % ordered.length].alert);
    await okay("proof", true);
    await board.getByRole("button", { name: "Previous alert" }).click();
    await board.getByRole("button", { name: "Previous alert" }).click();
    await showsAlert(ordered[(at - 1 + ordered.length) % ordered.length].alert);
    assert.match(
      await board.getByTestId("vigil-announcement").innerText(),
      /severity/,
    );

    if (config.name === "desktop") {
      // Every alert's proof, not only the few this run happens to stop on.
      const seen = new Set();
      for (let i = 0; i < report.alerts.length; i++) {
        await board.getByRole("button", { name: "Next alert" }).click();
        await okay("proof", true);
        seen.add(await board.getAttribute("data-selected"));
      }
      assert.equal(
        seen.size,
        report.alerts.length,
        "The stepper must reach every alert",
      );
    }

    // 4. A lane narrows the stepper to one control.
    const closing = report.alerts.filter((alert) => alert.control === "MKT-04");
    const lane = board.getByRole("button", { name: /MKT-04/ });
    await lane.click();
    assert.equal(await lane.getAttribute("aria-pressed"), "true");
    assert.equal(
      await position.innerText(),
      `Alert 1 of ${closing.length} in MKT-04`,
    );
    await showsAlert(closing[0]);
    await okay("proof", true);
    await check("control-filter");
    await lane.click();
    assert.equal(await lane.getAttribute("aria-pressed"), "false");
    assert.match(await position.innerText(), /of 66$/);
    if (config.name === "desktop") {
      // The session-wide finding is one long bar; its middle is unobstructed.
      await board
        .locator('.vigil-lane[data-control="MKT-05"] .vigil-mark')
        .click();
      await showsAlert(
        report.alerts.find((alert) => alert.control === "MKT-05"),
      );
    }

    // 5. Tampering with a copy is caught by all three checks, and the page hashes exactly
    //    the edit it describes.
    await okay("proof", true);
    const target = await selected();
    // The same one-word edit, made here on the served bytes without the page's help.
    const original = bytes.toString("utf8");
    const start = original.indexOf(`{"alert_id":"${target.alert_id}"`);
    assert(start > 0, "alert not found in the served report");
    const field = `"severity":"${target.severity}"`;
    const fieldAt = original.indexOf(field, start);
    const to = target.severity === "LOW" ? "INFO" : "LOW";
    const edited =
      original.slice(0, fieldAt) +
      `"severity":"${to}"` +
      original.slice(fieldAt + field.length);
    assert.equal(
      JSON.parse(edited).alerts.find(
        (alert) => alert.alert_id === target.alert_id,
      ).severity,
      to,
    );
    await board.getByRole("button", { name: "Tamper with this alert" }).click();
    await section
      .locator('[data-testid="vigil-board"][data-tampered="true"]')
      .waitFor();
    await okay("fingerprint", false);
    await okay("root", false);
    await okay("proof", false);
    assert.deepEqual(await codes("fingerprint"), [
      sha256(Buffer.from(edited, "utf8")),
      published,
    ]);
    const [tamperedRoot, statedRoot] = await codes("root");
    assert.equal(tamperedRoot, rootOfReport(edited, report.alerts));
    assert.notEqual(tamperedRoot, report.alerts_merkle_root);
    assert.equal(statedRoot, report.alerts_merkle_root);
    assert.match(
      await board.getByTestId("vigil-tamper-note").innerText(),
      new RegExp(
        `changed from ${titleCase(target.severity)} to ${titleCase(to)}`,
      ),
    );
    await check("tampered");
    await capture(`${config.name}-tampered.png`);
    await board.getByRole("button", { name: "Restore the original" }).click();
    await okay("fingerprint", true);
    await okay("root", true);
    await okay("proof", true);
    // Moving to another alert also discards the edited copy.
    await board.getByRole("button", { name: "Tamper with this alert" }).click();
    await okay("root", false);
    await board.getByRole("button", { name: "Next alert" }).click();
    await okay("root", true);
    await okay("proof", true);
    assert.equal(await board.getAttribute("data-tampered"), "false");

    // 6. The time slider and the replay.
    const raised = board.getByTestId("vigil-raised");
    const slider = board.getByRole("slider", { name: "Match time" });
    const replay = board.getByRole("button", { name: /replay/i });
    await slider.focus();
    await slider.press("Home");
    assert.equal(await raised.innerText(), "0 of 66 alerts by 0:00");
    assert.equal(await board.locator(".vigil-mark.is-pending").count(), 66);
    await slider.press("End");
    assert.match(await raised.innerText(), /^66 of 66 alerts by 1[45]:/);
    assert.equal(await board.locator(".vigil-mark.is-pending").count(), 0);
    if (config.reduced) {
      assert(
        await replay.isDisabled(),
        "Replay must not run in reduced motion",
      );
      assert(
        await board.getByText(/Reduced motion is on/).isVisible(),
        "Reduced motion needs an explanation",
      );
    } else {
      await replay.click();
      await section
        .locator('[data-testid="vigil-board"][data-playing="true"]')
        .waitFor();
      await page.waitForTimeout(700);
      const partial = Number((await raised.innerText()).split(" ")[0]);
      assert(partial < 66, "The replay did not start from the beginning");
      if (config.name === "desktop") {
        await section
          .locator('[data-testid="vigil-board"][data-playing="false"]')
          .waitFor({ timeout: 30000 });
        assert.match(await raised.innerText(), /^66 of 66 alerts by 1[45]:/);
        assert.match(
          await board.getByTestId("vigil-announcement").innerText(),
          /Replay finished\. 66 alerts/,
        );
      } else {
        await board.getByRole("button", { name: "Pause replay" }).click();
        assert.equal(await board.getAttribute("data-playing"), "false");
        // The readout is drawn a render behind the replay's clock, so on a slow machine its
        // last step can land just after the pause. Let it land, then require it to stay.
        let paused = await raised.innerText();
        for (let same = 0, tries = 0; same < 3; tries++) {
          assert(tries < 40, "The replay kept running after Pause");
          await page.waitForTimeout(150);
          const now = await raised.innerText();
          same = now === paused ? same + 1 : 0;
          paused = now;
        }
        await page.waitForTimeout(600);
        assert.equal(await raised.innerText(), paused, "Pause did not hold");
        await board.getByRole("button", { name: "Resume replay" }).waitFor();
        await slider.focus();
        await slider.press("End");
      }
    }

    // 7. Who was flagged.
    const traders = board.locator(".vigil-traders");
    await traders.locator("summary").click();
    assert.match(
      await traders.locator("summary").innerText(),
      /6 of 9 traders/,
    );
    assert.equal(await traders.locator("tbody tr").count(), 9);
    for (const [name, trader] of Object.entries(report.participants)) {
      const row = traders.locator("tbody tr").filter({
        has: page.getByRole("rowheader", { name, exact: true }),
      });
      assert.equal(
        await row.locator("td").first().innerText(),
        String(trader.alerts),
        name,
      );
      assert.equal(
        await row.locator("td").nth(1).innerText(),
        trader.controls_triggered.join(", ") || "None",
        name,
      );
      assert.match(
        await row.locator("td").last().innerText(),
        trader.exchange.status === "OK" ? /No breach/ : /Breach/,
      );
    }
    await check("traders");
    assert.deepEqual(errors, [], "Browser runtime errors");
    assert.deepEqual(writes, [], "The report must never be sent anywhere");
    await context.close();
  }
} finally {
  await fs.writeFile(
    `${out}/results${process.env.CASE ? `-${process.env.CASE}` : ""}.json`,
    JSON.stringify(results, null, 2),
  );
  await closeBrowser?.();
  server?.kill();
}
