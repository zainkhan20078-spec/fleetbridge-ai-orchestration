/** Lays out a picture from its HTML source, the app's own tokens and font, and pieces of real UI. */
import { readFileSync } from "node:fs";
import path from "node:path";
import type { Browser, Page } from "@playwright/test";
import { DENSITY } from "./ui";

const APP = path.resolve(__dirname, "../../src/app");

/** The colour tokens in globals.css, which stays the only place they are written. */
function tokens(): string {
  const css = readFileSync(path.join(APP, "globals.css"), "utf8");
  return [...css.matchAll(/--color-[a-z-]+:\s*#[0-9a-f]+;/g)].map(([line]) => line).join("");
}

function sheet(): string {
  const font = readFileSync(path.join(APP, "fonts", "overpass-latin.woff2")).toString("base64");
  // The same metric overrides as globals.css, so that capitals sit in the middle of their line.
  const face = `@font-face{font-family:Overpass;font-weight:100 900;ascent-override:98%;descent-override:28%;line-gap-override:0%;src:url(data:font/woff2;base64,${font})}`;
  return `${face}:root{${tokens()}}${readFileSync(path.join(__dirname, "picture.css"), "utf8")}`;
}

export type Picture = {
  /** File name in scripts/media, without the extension. */
  source: string;
  /** In CSS pixels; the file is twice this. */
  width: number;
  height: number;
  theme?: "light" | "dark";
  /** Values for the {{name}} places in the source. */
  values?: Record<string, string>;
  /** Alignment that needs the fonts and boxes to be measured first. */
  align?: (page: Page) => Promise<void>;
};

export async function compose(browser: Browser, picture: Picture, file: string, density = DENSITY): Promise<void> {
  const { source, width, height, theme = "light", values = {}, align } = picture;
  const body = readFileSync(path.join(__dirname, `${source}.html`), "utf8").replace(
    /\{\{(\w+)\}\}/g,
    (_, name: string) => {
      if (!(name in values)) throw new Error(`${source}.html: nothing for {{${name}}}`);
      return values[name];
    },
  );
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: density });
  const page = await context.newPage();
  await page.setContent(
    `<!doctype html><html lang="en" data-theme="${theme}"><meta charset="utf-8"><style>${sheet()}</style><body>${body}</body></html>`,
  );
  await page.evaluate("Promise.all([document.fonts.ready, ...[...document.images].map((image) => image.decode())]).then(() => true)");
  await align?.(page);
  await page.screenshot({ path: file });
  await context.close();
}
