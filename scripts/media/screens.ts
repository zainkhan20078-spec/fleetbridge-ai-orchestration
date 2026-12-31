/** The screenshots used by the user guide and the manual. */
import { renameSync, rmSync, statSync } from "node:fs";
import path from "node:path";
import type { Page } from "@playwright/test";
import { MEDIA, report } from "./output";
import { settle, visit } from "./page";
import { ffmpeg } from "./record";

const MAX_PNG = 400 * 1024;

export async function screenshot(page: Page, name: string): Promise<void> {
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

export async function consoleScreens(page: Page, base: string, seeded: { priya: string; failedEvent: string }): Promise<void> {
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
}
