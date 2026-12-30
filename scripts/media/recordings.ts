/** The recordings: product.gif and .mp4 for the front page, the rest for the user guide. */
import { statSync } from "node:fs";
import path from "node:path";
import type { BrowserContext, Page } from "@playwright/test";
import { MEDIA, report } from "./output";
import { settle, visit } from "./page";
import { click, cut, glide, park, pause, record, scrollBy, toGif, toMp4, type Recording } from "./record";

export type Seeded = { priya: string; invoice: string };

type Scene = { name: string; start: string; act: (page: Page) => Promise<void>; mp4?: boolean; wide?: boolean; offset?: number; css?: string; tail?: number };

// Both are 16:10. The wider one is for scenes whose tables would be clipped at the narrower.
const NARROW = { width: 1280, height: 800 };
const WIDE = { width: 1440, height: 900 };

const scenes = (seeded: Seeded): Scene[] => [
  // The recording on the front page. It starts on a decision, not on a table. Nothing is
  // scrolled: a moving page would triple the size of the GIF.
  {
    name: "product",
    start: `/outbox?tab=waiting&artifact=${seeded.priya}`,
    // Past the page title and tabs.
    offset: 180,
    mp4: true,
    // A narrower list and less padding beside the letter keep each address on one line.
    css: 'div:has(>nav[aria-label="Waiting list"]){grid-template-columns:280px minmax(0,1fr)!important}article>div:first-child,article>div:nth-child(3){padding-inline:16px!important}article dd{text-wrap:balance}',
    // With the pause after the cut, the last picture stays for about a second and a half.
    tail: 450,
    act: async (page) => {
      await pause(page, 700);
      await click(page, page.getByRole("button", { name: "Approve draft" }));
      await page.getByRole("heading", { name: "Approved" }).waitFor();
      await pause(page, 1200);
      const next = page.getByRole("navigation", { name: "Waiting list" }).getByRole("link", { name: /Vasquez/ });
      await glide(page, next, { x: 0.88, y: 0.3 });
      await cut(page, async () => {
        await next.click();
        await page.getByText("e.vasquez@atlasindustrial.example").first().waitFor();
        await settle(page);
        await page.evaluate("window.scrollTo(0, 180)");
      });
    },
  },
  {
    name: "reject",
    start: `/outbox?tab=waiting&artifact=${seeded.invoice}`,
    act: async (page) => {
      const note = page.getByRole("textbox", { name: "Note" });
      await click(page, note, { x: 0.9, y: 0.85 });
      await note.pressSequentially("Confirm the balance with accounts before this goes out.", { delay: 50 });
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
  if (scene.css) await page.addStyleTag({ content: scene.css });
  if (scene.offset) await page.evaluate(`window.scrollTo(0, ${scene.offset})`);
  await park(page);

  const recording: Recording = await record(page, path.join(work, scene.name), async () => {
    await pause(page, 1200);
    await scene.act(page);
    await settle(page);
    await pause(page, scene.tail ?? 2000);
  });
  await page.close();
  if (errors.length > 0) throw new Error(`${scene.name}: ${errors.join("; ")}`);

  const gif = path.join(MEDIA, `${scene.name}.gif`);
  toGif(recording, gif);
  const front = scene.name === "product";
  const outside = recording.seconds < 8 || recording.seconds > (front ? 14 : 20);
  const heavy = statSync(gif).size > (front ? 2.5 : 5) * 1024 * 1024;
  report(`${scene.name}.gif`, `${recording.seconds.toFixed(1)} s${outside ? ", too short or too long" : ""}${heavy ? ", too heavy" : ""}`);
  if (scene.mp4) {
    toMp4(recording, path.join(MEDIA, `${scene.name}.mp4`));
    report(`${scene.name}.mp4`);
  }
}

export async function recordings(context: BrowserContext, base: string, seeded: Seeded, work: string): Promise<void> {
  for (const scene of scenes(seeded)) await recordScene(context, base, scene, work);
}
