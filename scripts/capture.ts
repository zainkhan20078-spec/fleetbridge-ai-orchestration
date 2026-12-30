/**
 * `npm run media`: rebuilds everything in docs/media from a fresh demo server.
 * Needs ffmpeg on the path and Playwright's Chromium.
 */
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { chromium, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { click, cut, ffmpeg, glide, park, pause, record, scrollBy, toGif, toMp4, type Recording } from "./capture/record";
import { startDemo, startSandbox, type DemoServer } from "./capture/server";

const ROOT = path.resolve(__dirname, "..");
const MEDIA = path.join(ROOT, "docs", "media");
const PORT = Number(process.env.CAPTURE_PORT || 3200);
const MAX_PNG = 400 * 1024;
const MAX_GIF = 5 * 1024 * 1024;

const report = (file: string, note = ""): void => {
  const size = statSync(path.join(MEDIA, file)).size;
  console.log(`${file}  ${Math.round(size / 1024)} KB  ${note}`);
};

/** Loaded, fonts in, and nothing left moving. */
async function settle(page: Page): Promise<void> {
  await page.waitForLoadState("networkidle");
  await page.evaluate("document.fonts.ready.then(() => true)");
  await pause(page, 600);
}

async function visit(page: Page, url: string): Promise<void> {
  await page.goto(url);
  await settle(page);
}

async function screenshot(page: Page, name: string): Promise<void> {
  await settle(page);
  const file = path.join(MEDIA, `${name}.png`);
  await page.screenshot({ path: file });
  if (statSync(file).size > MAX_PNG) {
    // An indexed palette is enough for a flat interface and about a third of the size.
    const full = `${file}.full.png`;
    renameSync(file, full);
    ffmpeg([
      "-i", full,
      "-vf", "split[a][b];[a]palettegen=stats_mode=single[p];[b][p]paletteuse=dither=none",
      "-frames:v", "1", "-update", "1", file,
    ]);
    rmSync(full);
  }
  report(`${name}.png`, statSync(file).size > MAX_PNG ? "over 400 KB" : "");
}

type Seed = { priya: string; failedEvent: string };

/** Gives every page something to show. All of it is sample data. */
async function seed(page: Page, base: string): Promise<Seed> {
  const post = async (url: string, data?: unknown) => {
    const response = await page.request.post(`${base}${url}`, { data: data ?? {} });
    return (await response.json()) as Record<string, unknown>;
  };

  for (const scenario of ["zapier-quote", "quote-sprinter", "shift-completed", "invoice-monitor"]) {
    await post("/api/simulate", { scenario });
  }
  // No pickup time, so that the events list has a failure to show.
  const failed = await post("/api/webhooks/limo-anywhere", {
    event_type: "Quote.Requested",
    event_id: "evt-missing-time",
    payload: {
      passenger_name: "Mr. Daniel Osei",
      pickup_datetime: "2027-01-12",
      pickup_location: "LAS Terminal 1",
      dropoff_location: "Bellagio",
      vehicle_type_requested: "Sedan",
    },
  });
  await post("/api/actions/ar-sweep");
  await post("/api/actions/daily-audit");

  const response = await page.request.get(`${base}/api/artifacts?q=Raghavan&kind=gmail_draft`);
  const { artifacts } = (await response.json()) as { artifacts: Array<{ id: string }> };
  return { priya: artifacts[0].id, failedEvent: String(failed.eventRowId) };
}

async function banners(browser: Browser): Promise<void> {
  // The file the app serves, inlined so that the banner needs no server or network.
  const font = readFileSync(path.join(ROOT, "src", "app", "fonts", "overpass-latin.woff2")).toString("base64");
  const html = readFileSync(path.join(__dirname, "capture", "banner.html"), "utf8").replace(
    "/*FONT*/",
    `@font-face{font-family:Overpass;font-weight:100 900;ascent-override:98%;descent-override:28%;line-gap-override:0%;src:url(data:font/woff2;base64,${font});}`,
  );

  for (const [name, width, height, scale] of [
    ["banner", 1600, 480, 2],
    ["social-preview", 1280, 640, 1],
  ] as const) {
    const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: scale });
    const page = await context.newPage();
    await page.setContent(html);
    await screenshot(page, name);
    await context.close();
  }
}

type Scene = { name: string; start: string; act: (page: Page) => Promise<void>; mp4?: boolean; wide?: boolean };

// Both are 16:10. The wider one is for scenes whose tables would be clipped at the narrower.
const NARROW = { width: 1280, height: 800 };
const WIDE = { width: 1440, height: 900 };

const scenes = (seeded: Seed): Scene[] => [
  {
    name: "hero",
    wide: true,
    start: "/",
    mp4: true,
    act: async (page) => {
      await click(page, page.getByRole("button", { name: "Deliver sample" }));
      const review = page.getByRole("link", { name: "Review drafts" });
      await review.waitFor();
      await pause(page, 1200);
      await glide(page, review);
      const list = page.getByRole("navigation", { name: "Waiting list" });
      await cut(page, async () => {
        await review.click();
        await list.waitFor();
        await settle(page);
      });
      const row = list.getByRole("link", { name: /Whitcombe/ }).first();
      await glide(page, row, { x: 0.88, y: 0.3 });
      await cut(page, async () => {
        await row.click();
        await page.getByText("m.whitcombe@meridiancapital.example").first().waitFor();
        await settle(page);
      });
      await pause(page, 1500);
      await scrollBy(page, 420);
      await pause(page, 1200);
      await scrollBy(page, -420);
      await click(page, page.getByRole("button", { name: "Approve draft" }));
      await page.getByRole("heading", { name: "Approved" }).waitFor();
    },
  },
  {
    name: "reject",
    start: `/outbox?tab=waiting&artifact=${seeded.priya}`,
    act: async (page) => {
      const note = page.getByRole("textbox", { name: "Note" });
      await click(page, note, { x: 0.9, y: 0.85 });
      await note.pressSequentially("Confirm the fare with the client before this goes out.", { delay: 50 });
      await pause(page, 900);
      await click(page, page.getByRole("button", { name: "Reject draft" }));
      await page.getByRole("heading", { name: "Rejected" }).waitFor();
    },
  },
  {
    name: "command-menu",
    wide: true,
    start: "/",
    act: async (page) => {
      const input = page.getByRole("combobox", { name: "Search pages, actions and drafts" });
      await page.keyboard.press("Control+K");
      await input.waitFor();
      await pause(page, 1500);
      await input.pressSequentially("oper", { delay: 180 });
      await pause(page, 900);
      await cut(page, async () => {
        await page.keyboard.press("Enter");
        await page.getByRole("heading", { level: 1, name: "Operations" }).waitFor();
        await settle(page);
      });
      await pause(page, 900);
      await page.keyboard.press("Control+K");
      await input.waitFor();
      await pause(page, 900);
      await input.pressSequentially("vasquez", { delay: 150 });
      await pause(page, 900);
      await cut(page, async () => {
        await page.keyboard.press("Enter");
        await page.getByRole("heading", { name: "Your decision" }).waitFor();
        await settle(page);
      });
    },
  },
  {
    name: "search",
    start: "/outbox?tab=all",
    act: async (page) => {
      const search = page.getByRole("searchbox", { name: "Search drafts" });
      await click(page, search);
      await search.pressSequentially("Canyon", { delay: 160 });
      const submit = page.getByRole("button", { name: "Search", exact: true });
      await glide(page, submit);
      await cut(page, async () => {
        await submit.click();
        await page.waitForURL(/q=Canyon/);
        await settle(page);
      });
      await pause(page, 1500);
      const events = page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Events" });
      await glide(page, events);
      await cut(page, async () => {
        await events.click();
        await page.getByRole("heading", { level: 1, name: "Events" }).waitFor();
        await settle(page);
      });
      const status = page.getByRole("combobox", { name: "Status" });
      await glide(page, status, { x: 0.8, y: 0.5 });
      await status.selectOption("failed");
      await pause(page, 700);
      const apply = page.getByRole("button", { name: "Apply filters" });
      await glide(page, apply);
      await cut(page, async () => {
        await apply.click();
        await page.waitForURL(/status=failed/);
        await settle(page);
      });
    },
  },
  {
    name: "daily-audit",
    wide: true,
    start: "/",
    act: async (page) => {
      await click(page, page.getByRole("button", { name: "Run daily audit" }));
      await page.getByText(/^Daily audit complete/).first().waitFor();
      await pause(page, 2000);
      const workflows = page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Workflows" });
      await glide(page, workflows);
      await cut(page, async () => {
        await workflows.click();
        await page.getByRole("heading", { level: 1, name: "Workflows" }).waitFor();
        await settle(page);
      });
      const history = page.getByRole("heading", { name: "Audit history" });
      const box = await history.boundingBox();
      await scrollBy(page, (box?.y ?? 900) - 120);
    },
  },
  {
    name: "knowledge",
    start: "/knowledge",
    act: async (page) => {
      const editor = page.getByRole("textbox", { name: /, XML$/ });
      await click(page, editor, { x: 0.93, y: 0.5 });
      await page.keyboard.press("Control+End");
      await editor.pressSequentially("\n<!-- Offer bottled water on airport pickups. -->", { delay: 40 });
      await pause(page, 700);
      await click(page, page.getByRole("button", { name: "Save new version" }));
      await page.getByText(/^Saved\./).waitFor();
      await pause(page, 1500);
      await click(page, page.getByRole("button", { name: /^Restore version \d+$/ }).first());
      await pause(page, 1200);
      await click(page, page.getByRole("button", { name: "Restore version", exact: true }));
      await page.getByText(/^Version \d+ restored\.$/).waitFor();
    },
  },
];

async function recordScene(context: BrowserContext, base: string, scene: Scene, work: string): Promise<void> {
  const page = await context.newPage();
  await page.setViewportSize(scene.wide ? WIDE : NARROW);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await visit(page, `${base}${scene.start}`);
  await park(page);

  const recording: Recording = await record(page, path.join(work, scene.name), async () => {
    await pause(page, 1200);
    await scene.act(page);
    await settle(page);
    await pause(page, 2000);
  });
  await page.close();
  if (errors.length > 0) throw new Error(`${scene.name}: ${errors.join("; ")}`);

  const gif = path.join(MEDIA, `${scene.name}.gif`);
  toGif(recording, gif);
  const outside = recording.seconds < 8 || recording.seconds > 20;
  const heavy = statSync(gif).size > MAX_GIF;
  report(`${scene.name}.gif`, `${recording.seconds.toFixed(1)} s${outside ? ", outside 8 to 20 s" : ""}${heavy ? ", over 5 MB" : ""}`);
  if (scene.mp4) {
    toMp4(recording, path.join(MEDIA, `${scene.name}.mp4`));
    report(`${scene.name}.mp4`);
  }
}

/**
 * Pictures of situations, for the manual. They add their own records, so they
 * are taken after everything that counts what is on the screen.
 */
async function situations(page: Page, base: string): Promise<void> {
  const send = async (event_type: string, payload: Record<string, unknown>) => {
    const response = await page.request.post(`${base}/api/webhooks/limo-anywhere`, {
      data: { event_type, event_id: `evt-manual-${Math.random().toString(36).slice(2)}`, payload },
    });
    if (!response.ok()) throw new Error(`${event_type}: ${response.status()}`);
  };
  const letter = async (q: string): Promise<string> => {
    const response = await page.request.get(`${base}/api/artifacts?kind=gmail_draft&q=${encodeURIComponent(q)}`);
    return ((await response.json()) as { artifacts: Array<{ id: string }> }).artifacts[0].id;
  };
  const picture = async (name: string, id: string) => {
    await visit(page, `${base}/outbox?artifact=${id}`);
    await screenshot(page, name);
  };
  const trip = (passenger_name: string, extra: Record<string, unknown>) => ({
    passenger_name,
    passenger_email: "guest@example.com",
    pickup_datetime: new Date(Math.ceil((Date.now() + 72 * 3600_000) / 3600_000) * 3600_000).toISOString(),
    pickup_location: "Harry Reid International Airport, Terminal 3",
    dropoff_location: "Wynn Las Vegas",
    vehicle_type_requested: "Sedan",
    quoted_fare: 135.6,
    flight_number: "DL1042",
    ...extra,
  });

  await send("Reservation.Created", trip("Ms. Grace Lindqvist", { reservation_id: "RES-MANUAL-1" }));
  const booked = await letter("Lindqvist");
  await page.request.post(`${base}/api/artifacts/${booked}/review`, { data: { decision: "approved" } });
  await send("Reservation.Cancelled", { reservation_id: "RES-MANUAL-1" });
  await picture("cancelled-after-approval", booked);

  await send("Quote.Requested", trip("Mr. Tomas Rivera", { dropoff_location: "12 Mesa Road, Pahrump, NV" }));
  await picture("fare-withheld", await letter("Rivera"));

  const invoice = {
    billing_contact_email: "accounts@desertbloom.example",
    corporate_name: "Desert Bloom Events",
    invoice_number: "PSS-2026-0555",
    invoice_id: "PSS-2026-0555",
  };
  await send("Invoice.PastDue", { ...invoice, balance_due: 4200, days_past_due: 45 });
  await send("Invoice.PastDue", { ...invoice, balance_due: 3000, days_past_due: 52 });
  await picture("reminder-out-of-date", await letter("PSS-2026-0555"));
}

/** Takes the connection warning from the sandbox, where an account can be made to fail. */
async function connectionWarning(browser: Browser): Promise<void> {
  const sandbox = await startSandbox(PORT, PORT + 10);
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
    const page = await context.newPage();
    await page.request.post(`${sandbox.url}/api/auth/login`, { data: { password: sandbox.password } });
    for (const [service, kind] of [
      ["google", "not_shared"],
      ["slack", "revoked"],
    ]) {
      await fetch(`${sandbox.pretend}/faults`, { method: "POST", body: new URLSearchParams({ service, kind }) });
    }
    await page.request.post(`${sandbox.url}/api/actions/daily-audit`, { data: {} });
    await visit(page, sandbox.url);
    const file = path.join(MEDIA, "connection-warning.png");
    await page.getByRole("region", { name: "A connection needs attention" }).screenshot({ path: file });
    report("connection-warning.png");
    await context.close();
  } finally {
    sandbox.stop();
  }
}

async function capture(server: DemoServer, browser: Browser, work: string): Promise<void> {
  const base = server.url;
  const desktop = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
  const page = await desktop.newPage();

  await visit(page, `${base}/login`);
  await screenshot(page, "login");
  await page.request.post(`${base}/api/auth/login`, { data: { password: server.password } });

  // next dev compiles a route on first use; do that before anything is on camera.
  for (const route of ["/", "/outbox", "/operations", "/events", "/workflows", "/knowledge", "/architecture"]) {
    await visit(page, `${base}${route}`);
  }
  const seeded = await seed(page, base);

  await banners(browser);
  for (const [name, route] of [
    ["overview", "/"],
    ["drafts", `/outbox?tab=waiting&artifact=${seeded.priya}`],
    ["operations", "/operations"],
    ["events", "/events"],
    ["event-detail", `/events/${seeded.failedEvent}`],
    ["workflows", "/workflows"],
  ]) {
    await visit(page, `${base}${route}`);
    await screenshot(page, name);
  }

  const session = await desktop.storageState();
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

  const camera = await browser.newContext({ viewport: NARROW, storageState: session });
  await camera.addInitScript({ path: path.join(__dirname, "capture", "pointer.js") });
  for (const scene of scenes(seeded)) await recordScene(camera, base, scene, work);
  await camera.close();

  // After the recording, so that the version history has entries.
  await visit(page, `${base}/knowledge`);
  await screenshot(page, "knowledge");

  await situations(page, base);
}

async function main(): Promise<void> {
  mkdirSync(MEDIA, { recursive: true });
  const work = mkdtempSync(path.join(tmpdir(), "liveryline-media-"));
  const server = await startDemo(PORT);
  try {
    const browser = await chromium.launch();
    try {
      await capture(server, browser, work);
      // Only one dev server can run in a folder.
      server.stop();
      await connectionWarning(browser);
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
