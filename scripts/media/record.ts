/** Records a page as timestamped PNG frames and turns them into a GIF or MP4 with ffmpeg. */
import { spawnSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { Locator, Page } from "@playwright/test";

export type Recording = { list: string; seconds: number };

export const pause = (page: Page, ms: number): Promise<void> => page.waitForTimeout(ms);

const position = new WeakMap<Page, { x: number; y: number }>();

/** Eases the pointer to the middle of an element, slowly enough to follow. */
export async function glide(page: Page, target: Locator, at = { x: 0.5, y: 0.5 }, milliseconds = 700): Promise<void> {
  await target.scrollIntoViewIfNeeded();
  const box = await target.boundingBox();
  if (!box) throw new Error(`Nothing to point at: ${target}`);
  const end = { x: box.x + box.width * at.x, y: box.y + box.height * at.y };
  const start = position.get(page) ?? { x: page.viewportSize()!.width / 2, y: page.viewportSize()!.height / 2 };
  const steps = Math.round(milliseconds / 30);
  for (let step = 1; step <= steps; step += 1) {
    const t = step / steps;
    const eased = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
    await page.mouse.move(start.x + (end.x - start.x) * eased, start.y + (end.y - start.y) * eased);
    await pause(page, 20);
  }
  position.set(page, end);
}

/** `at` is where in the element to click, so that the pointer can stay clear of its text. */
export async function click(page: Page, target: Locator, at = { x: 0.5, y: 0.5 }): Promise<void> {
  await glide(page, target, at);
  await pause(page, 250);
  const box = (await target.boundingBox())!;
  await target.click({ position: { x: box.width * at.x, y: box.height * at.y } });
}

/** Puts the pointer in the right margin, where it covers nothing. */
export async function park(page: Page): Promise<void> {
  const end = { x: page.viewportSize()!.width - 14, y: page.viewportSize()!.height / 2 };
  await page.mouse.move(end.x, end.y);
  position.set(page, end);
}

type Camera = { paused: boolean; skipped: number; since: number };
const cameras = new WeakMap<Page, Camera>();

/**
 * Cuts from before a page change to after it, leaving the loading placeholder out.
 * `change` must not resolve until the new page is complete.
 */
export async function cut(page: Page, change: () => Promise<void>): Promise<void> {
  const camera = cameras.get(page)!;
  await pause(page, 500);
  camera.paused = true;
  camera.since = Date.now() / 1000;
  await change();
  camera.skipped += Date.now() / 1000 - camera.since;
  camera.paused = false;
  // A frame is sent only when something is repainted.
  const at = position.get(page)!;
  await page.mouse.move(at.x + 1, at.y);
  await page.mouse.move(at.x, at.y);
  await pause(page, 500);
}

export async function scrollBy(page: Page, pixels: number): Promise<void> {
  const steps = 24;
  for (let step = 0; step < steps; step += 1) {
    await page.mouse.wheel(0, pixels / steps);
    await pause(page, 35);
  }
}

export async function record(page: Page, directory: string, act: () => Promise<void>): Promise<Recording> {
  rmSync(directory, { recursive: true, force: true });
  mkdirSync(directory, { recursive: true });
  const frames: Array<{ file: string; at: number }> = [];
  const camera: Camera = { paused: false, skipped: 0, since: 0 };
  cameras.set(page, camera);
  const session = await page.context().newCDPSession(page);
  session.on("Page.screencastFrame", ({ data, metadata, sessionId }) => {
    if (!camera.paused) {
      const file = path.join(directory, `${String(frames.length).padStart(5, "0")}.png`);
      writeFileSync(file, Buffer.from(data, "base64"));
      frames.push({ file, at: (metadata.timestamp ?? Date.now() / 1000) - camera.skipped });
    }
    session.send("Page.screencastFrameAck", { sessionId }).catch(() => {});
  });

  await session.send("Page.startScreencast", { format: "png", everyNthFrame: 1 });
  await act();
  const end = Date.now() / 1000 - camera.skipped;
  await session.send("Page.stopScreencast");
  await session.detach();
  if (frames.length === 0) throw new Error("No frames were recorded.");

  // The screencast sends frames only as the page repaints, sometimes closer together than
  // ffmpeg can time a still image, which stretches the recording. Sample them on its 25 Hz grid.
  const seconds = end - frames[0].at;
  const runs: Array<{ file: string; ticks: number }> = [];
  for (let tick = 0, index = 0; tick < Math.round(seconds * 25); tick += 1) {
    while ((frames[index + 1]?.at ?? Infinity) <= frames[0].at + tick / 25) index += 1;
    const { file } = frames[index];
    const last = runs.at(-1);
    if (last?.file === file) last.ticks += 1;
    else runs.push({ file, ticks: 1 });
  }
  const entry = (file: string) => `file '${file.replaceAll("\\", "/")}'`;
  const lines = runs.flatMap((run) => [entry(run.file), `duration ${(run.ticks / 25).toFixed(2)}`]);
  // The concat demuxer ignores the last duration unless the file is named again, and then
  // counts it twice; the output is trimmed back to the recorded length.
  lines.push(entry(runs.at(-1)!.file));
  const list = path.join(directory, "frames.txt");
  writeFileSync(list, lines.join("\n"));
  return { list, seconds };
}

export function ffmpeg(args: string[]): void {
  const result = spawnSync("ffmpeg", ["-y", "-loglevel", "error", ...args], { encoding: "utf8" });
  if (result.error) throw new Error("ffmpeg was not found on the path.");
  if (result.status !== 0) throw new Error(result.stderr);
}

export const toGif = (recording: Recording, output: string): void =>
  ffmpeg([
    "-f", "concat", "-safe", "0", "-i", recording.list,
    "-vf",
    `fps=12,trim=duration=${recording.seconds.toFixed(2)},scale=1200:-2:flags=lanczos,split[a][b];[a]palettegen=stats_mode=diff[p];[b][p]paletteuse=dither=none:diff_mode=rectangle`,
    "-loop", "0", output,
  ]);

export const toMp4 = (recording: Recording, output: string): void =>
  ffmpeg([
    "-f", "concat", "-safe", "0", "-i", recording.list,
    "-vf", `fps=30,trim=duration=${recording.seconds.toFixed(2)},scale=1200:-2:flags=lanczos,format=yuv420p`,
    "-c:v", "libx264", "-crf", "22", "-movflags", "+faststart", "-an", output,
  ]);
