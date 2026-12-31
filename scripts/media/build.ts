/**
 * `npm run media`: rebuilds everything in docs/media from fresh demo and sandbox servers.
 * Needs ffmpeg on the path and Playwright's Chromium.
 * `npm run media -- pictures` rebuilds only the front page pictures, without ffmpeg.
 */
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { chromium, type Browser } from "@playwright/test";
import { seed, situations } from "./data";
import { MEDIA, report } from "./output";
import { visit } from "./page";
import { attentionPlate, decidePlate, diagrams, hero, overtakenPlate } from "./pictures";
import { recordings } from "./recordings";
import { consoleScreens, screenshot } from "./screens";
import { startDemo, startSandbox, type DemoServer } from "./server";

const PORT = Number(process.env.CAPTURE_PORT || 3200);
const PICTURES_ONLY = process.argv.includes("pictures");
const DESKTOP = { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 };

async function fromDemo(server: DemoServer, browser: Browser, work: string): Promise<void> {
  const base = server.url;
  const desktop = await browser.newContext(DESKTOP);
  const page = await desktop.newPage();

  await visit(page, `${base}/login`);
  if (!PICTURES_ONLY) await screenshot(page, "login");
  await page.request.post(`${base}/api/auth/login`, { data: { password: server.password } });

  // next dev compiles a route on first use; do that before anything is on camera.
  for (const route of ["/", "/outbox", "/operations", "/events", "/workflows", "/knowledge", "/architecture"]) {
    await visit(page, `${base}${route}`);
  }
  const seeded = await seed(page, base);
  const session = await desktop.storageState();

  await diagrams(browser);
  await hero(browser, session, base, seeded.priya);
  await decidePlate(browser, session, base);

  if (!PICTURES_ONLY) {
    await consoleScreens(page, base, seeded);

    const phone = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 2,
      isMobile: true,
      hasTouch: true,
      storageState: session,
    });
    const small = await phone.newPage();
    for (const [name, route] of [
      ["mobile-overview", "/"],
      ["mobile-draft", `/outbox?tab=waiting&artifact=${seeded.priya}`],
    ]) {
      await visit(small, `${base}${route}`);
      await screenshot(small, name);
    }
    await phone.close();

    const camera = await browser.newContext({ viewport: { width: 1280, height: 800 }, storageState: session });
    await camera.addInitScript({ path: path.join(__dirname, "pointer.js") });
    await recordings(camera, base, seeded, work);
    await camera.close();

    // After the recording, so that the version history has entries.
    await visit(page, `${base}/knowledge`);
    await screenshot(page, "knowledge");
  }

  const overtaken = await situations(page, base);
  if (!PICTURES_ONLY) {
    for (const [name, id] of [
      ["cancelled-after-approval", overtaken.cancelled],
      ["fare-withheld", overtaken.withheld],
      ["reminder-out-of-date", overtaken.outOfDate],
    ]) {
      await visit(page, `${base}/outbox?artifact=${id}`);
      await screenshot(page, name);
    }
  }
  await overtakenPlate(browser, await desktop.storageState(), base, overtaken.cancelled);
  await desktop.close();
}

/** The connection warnings come from the sandbox, where an account can be made to fail. */
async function fromSandbox(browser: Browser): Promise<void> {
  const sandbox = await startSandbox(PORT, PORT + 10);
  try {
    const context = await browser.newContext(DESKTOP);
    const page = await context.newPage();
    await page.request.post(`${sandbox.url}/api/auth/login`, { data: { password: sandbox.password } });
    const fail = async (service: string, kind: string) => {
      await fetch(`${sandbox.pretend}/faults`, { method: "POST", body: new URLSearchParams({ service, kind }) });
      await page.request.post(`${sandbox.url}/api/actions/daily-audit`, { data: {} });
    };

    await fail("claude", "auth");
    await attentionPlate(browser, await context.storageState(), sandbox.url);

    if (!PICTURES_ONLY) {
      await fetch(`${sandbox.pretend}/faults`, { method: "POST", body: new URLSearchParams({ clear: "1" }) });
      await fail("slack", "revoked");
      await fail("google", "not_shared");
      await visit(page, sandbox.url);
      await page
        .getByRole("region", { name: "A connection needs attention" })
        .screenshot({ path: path.join(MEDIA, "connection-warning.png") });
      report("connection-warning.png");
    }
    await context.close();
  } finally {
    sandbox.stop();
  }
}

async function main(): Promise<void> {
  mkdirSync(MEDIA, { recursive: true });
  const work = mkdtempSync(path.join(tmpdir(), "liveryline-media-"));
  const server = await startDemo(PORT);
  try {
    const browser = await chromium.launch();
    try {
      await fromDemo(server, browser, work);
      // Only one dev server can run in a folder.
      server.stop();
      await fromSandbox(browser);
    } finally {
      await browser.close();
    }
  } finally {
    server.stop();
    rmSync(work, { recursive: true, force: true });
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
