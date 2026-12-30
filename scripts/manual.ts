/**
 * `npm run manual`: builds docs/manual/Liveryline-Manual.pdf from the Markdown
 * pages, with the Playwright Chromium already installed. No network is used.
 * The text lives in those pages only; edit them, then run this again.
 */
import { execFileSync } from "node:child_process";
import { readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { chromium, type Page } from "@playwright/test";
import { escapeHtml, toHtml, type Crop, type Hooks } from "./manual/markdown";

const ROOT = path.resolve(__dirname, "..");
const OUTPUT = path.join(ROOT, "docs", "manual", "Liveryline-Manual.pdf");
const REPOSITORY = "https://github.com/zainkhan20078-spec/fleetbridge-ai-orchestration/blob/main/";

type Chapter = {
  key: string;
  number: string;
  title: string;
  file: string;
  /** Takes only this section of a longer page. */
  section?: string;
  className?: string;
};

const CHAPTERS: Chapter[] = [
  { key: "c1", number: "1", title: "Start here", file: "docs/manual/1-start-here.md" },
  { key: "c2", number: "2", title: "Your day", file: "docs/manual/2-your-day.md" },
  { key: "c3", number: "3", title: "Every screen", file: "docs/user-guide.md" },
  { key: "c4", number: "4", title: "Connect your accounts", file: "docs/connections.md", className: "tight" },
  { key: "c5", number: "5", title: "When something goes wrong", file: "docs/manual/5-when-something-goes-wrong.md" },
  { key: "settings", number: "", title: "Office settings", file: "docs/configuration.md", section: "Operator details and policy" },
  { key: "card", number: "", title: "Quick card", file: "docs/manual/quick-card.md", className: "card" },
];

/** A recording cannot play on paper: a still stands in, or nothing where there is none. */
const STILLS: Record<string, string> = {
  "daily-audit.gif": "workflows.png",
  "knowledge.gif": "knowledge.png",
  "search.gif": "events.png",
};

/** Captions for the pictures on pages that are not written for the manual. */
const CAPTIONS: Record<string, string> = {
  "login.png": "One password for everyone.",
  "overview.png": "The green area holds the drafts waiting for you.",
  "drafts.png": "The list, the letter and your decision.",
  "operations.png": "Bookings and invoices, with the buttons for each.",
  "events.png": "What arrived, and what happened to it.",
  "event-detail.png": "A failed event names the field to correct.",
  "workflows.png": "Each job and its recent runs.",
  "knowledge.png": "The documents Claude reads before it writes.",
  "mobile-overview.png": "Overview",
  "mobile-draft.png": "A draft",
};

/** The part of a full-screen picture to print: the page without the sidebar. */
const MAIN: Crop = { x: 0.17, y: 0, width: 0.83, height: 1 };

/** Where only part of a picture matters on a page not written for the manual. */
const PARTS: Record<string, Crop> = {
  "login.png": { x: 0.34, y: 0.3, width: 0.32, height: 0.4 },
  "overview.png": { ...MAIN, height: 0.54 },
  "drafts.png": { ...MAIN, height: 0.91 },
  "operations.png": { ...MAIN, height: 0.87 },
  "events.png": { ...MAIN, height: 0.58 },
  "event-detail.png": { ...MAIN, height: 0.72 },
  "workflows.png": { ...MAIN, height: 0.62 },
  "knowledge.png": { ...MAIN, height: 0.7 },
};

const read = (file: string): string => readFileSync(path.join(ROOT, file), "utf8").replace(/\r/g, "");

function source(chapter: Chapter): string {
  const text = read(chapter.file);
  if (chapter.section) {
    const found = text.split(/^## /m).find((part) => part.startsWith(`${chapter.section}\n`));
    if (!found) throw new Error(`${chapter.file} has no section "${chapter.section}".`);
    return `## ${found}`;
  }
  // The title is printed on the opening band, and the PDF has its own contents.
  return text.replace(/^# .*\n+/, "").replace(/^(- \[[^\]]+\]\(#[^)]+\)\n)+/, "");
}

function hooksFor(chapter: Chapter, printed: Set<string>): Hooks {
  const folder = path.posix.dirname(chapter.file);
  return {
    id: (name) => `${chapter.key}-${name}`,
    link: (href) => {
      if (/^(https?|mailto):/.test(href)) return href;
      const [file, anchor] = href.split("#");
      const target = file ? path.posix.join(folder, file) : chapter.file;
      const other = CHAPTERS.find((item) => item.file === target && !item.section);
      if (other) return `#${other.key}${anchor ? `-${anchor}` : ""}`;
      return `${REPOSITORY}${target}${anchor ? `#${anchor}` : ""}`;
    },
    figure: (src, alt, caption, crop) => {
      let name = path.posix.basename(src);
      if (name.endsWith(".gif")) {
        const still = STILLS[name];
        if (!still) return "";
        name = still;
      }
      // A picture already printed in this chapter is not printed again.
      if (!crop && printed.has(name)) return "";
      printed.add(name);
      const data = readFileSync(path.join(ROOT, "docs", "media", name));
      // A PNG states its size in its header.
      const width = data.readUInt32BE(16);
      const height = data.readUInt32BE(20);
      const phone = width < height;
      const part = crop ?? PARTS[name] ?? { x: 0, y: 0, width: 1, height: 1 };
      const ratio = (width * part.width) / (height * part.height);
      // Inches on paper: the width of the text, but a narrow cut-out or a phone is not blown up.
      // A tall cut-out is also held to 4.3 inches of height.
      const inches = phone ? 1.7 : name === "login.png" ? 2.6 : Math.min(5.6, part.width * 11, 4.3 * ratio);
      const shot = `<div class="shot" style="width:${inches}in;aspect-ratio:${ratio}"><img alt="${escapeHtml(alt)}" src="data:image/png;base64,${data.toString("base64")}" style="width:${100 / part.width}%;left:${(-100 * part.x) / part.width}%;top:${(-100 * part.y) / part.height}%"></div>`;
      return `<figure>${shot}<figcaption>${escapeHtml(caption || CAPTIONS[name] || alt)}</figcaption></figure>`;
    },
  };
}

const LOGO =
  '<svg viewBox="5 4 31 31" aria-hidden="true"><path d="M8 4v28h28" fill="none" stroke="#fff" stroke-width="6"/><path d="M17 4v19h19" fill="none" stroke="#f5b82e" stroke-width="2.5"/></svg>';

function fonts(): string {
  return [
    ["overpass-latin.woff2", "U+0000-00FF, U+0131, U+0152-0153, U+2000-206F, U+20AC, U+2122, U+2212"],
    ["overpass-latin-ext.woff2", "U+0100-02BA, U+1E00-1EFF, U+20A0-20C4"],
  ]
    .map(([file, range]) => {
      const data = readFileSync(path.join(ROOT, "src", "app", "fonts", file)).toString("base64");
      return `@font-face{font-family:Overpass;font-weight:100 900;ascent-override:98%;descent-override:28%;line-gap-override:0%;unicode-range:${range};src:url(data:font/woff2;base64,${data})}`;
    })
    .join("");
}

/** Every chapter is its own page style, which is how the footer knows its name. */
const pageStyle = (key: string, name: string): string =>
  `@page ${key}{@bottom-left{content:${JSON.stringify(name)};font:8.5pt Overpass;color:#53635d}@bottom-right{content:counter(page);font:8.5pt Overpass;color:#53635d}}`;

type Heading = { id: string; title: string };

function build(version: string, date: string, pages: Map<string, number>): { html: string; anchors: string[] } {
  const anchors: string[] = [];
  const entry = ({ id, title }: Heading) => {
    anchors.push(id);
    return `<a href="#${id}"><span>${title}</span><span>${pages.get(id) ?? "00"}</span></a>`;
  };
  const contents: string[] = [];
  const styles = [pageStyle("contents", "Contents")];
  const sections = CHAPTERS.map((chapter) => {
    const body = toHtml(source(chapter), hooksFor(chapter, new Set()));
    const name = chapter.number ? `${chapter.number}. ${chapter.title}` : chapter.title;
    styles.push(pageStyle(chapter.key, name));
    const inner =
      chapter.key === "card" || chapter.section
        ? []
        : [...body.matchAll(/<h2 id="([^"]+)">(.*?)<\/h2>/g)].map(([, id, title]) => ({ id, title: title.replace(/<[^>]+>/g, "") }));
    contents.push(
      `<li class="chapter">${entry({ id: chapter.key, title: name })}${inner.length > 0 ? `<ul>${inner.map((item) => `<li>${entry(item)}</li>`).join("")}</ul>` : ""}</li>`,
    );
    const number = chapter.number ? `<span>${chapter.number}</span>` : "";
    return `<section class="${chapter.className ?? ""}" style="page:${chapter.key}"><h1 id="${chapter.key}">${number}${chapter.title}</h1>${body}</section>`;
  });

  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Liveryline operator's manual</title>
<style>${fonts()}${readFileSync(path.join(__dirname, "manual", "manual.css"), "utf8")}${styles.join("")}</style></head><body>
<div class="cover"><i></i><i></i><div><p class="brand">${LOGO}Liveryline</p><p class="title">Operator's manual</p><p class="version">Version ${version}, ${date}</p></div></div>
<nav class="contents" style="page:contents" aria-label="Contents"><h2>Contents</h2><ul>${contents.join("")}</ul></nav>
${sections.join("\n")}
</body></html>`;
  return { html, anchors };
}

/** Which page each anchor landed on, read from the PDF's list of link destinations. */
function destinations(pdf: Buffer): Map<string, number> {
  const text = pdf.toString("latin1");
  const objects = new Map<string, string>();
  for (const [, id, body] of text.matchAll(/(\d+) 0 obj\s*([\s\S]*?)endobj/g)) objects.set(id, body);
  const order: string[] = [];
  const walk = (id: string) => {
    const body = objects.get(id)!;
    const kids = /\/Kids\s*\[([^\]]*)\]/.exec(body);
    if (kids) for (const [, kid] of kids[1].matchAll(/(\d+) 0 R/g)) walk(kid);
    else order.push(id);
  };
  const root = [...objects.values()].find((body) => /\/Type\s*\/Catalog/.test(body))!;
  walk(/\/Pages (\d+) 0 R/.exec(root)![1]);
  const found = new Map<string, number>();
  for (const [, name, page] of text.matchAll(/\/([A-Za-z0-9_#-]+)\s*\[(\d+) 0 R\s*\/XYZ/g)) {
    const plain = name.replace(/#([0-9A-F]{2})/g, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)));
    found.set(plain, order.indexOf(page) + 1);
  }
  return found;
}

async function print(page: Page, html: string): Promise<Buffer> {
  await page.setContent(html, { waitUntil: "load" });
  await page.evaluate("document.fonts.ready.then(() => true)");
  return page.pdf({ preferCSSPageSize: true, printBackground: true, tagged: true, outline: true });
}

/** The newest release in the changelog, and the day of the last commit, so that a rebuild gives the same cover. */
function release(): { version: string; date: string } {
  const version = /^## \[(\d+\.\d+\.\d+)\]/m.exec(read("CHANGELOG.md"))?.[1] ?? "0.0.0";
  let day = new Date();
  try {
    day = new Date(execFileSync("git", ["log", "-1", "--format=%cI"], { cwd: ROOT, encoding: "utf8" }).trim());
  } catch {
    // Without git the day of the build is printed.
  }
  const date = new Intl.DateTimeFormat("en-US", { dateStyle: "long", timeZone: "America/Los_Angeles" }).format(day);
  return { version, date };
}

async function main(): Promise<void> {
  const { version, date } = release();
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    const first = build(version, date, new Map());
    const pages = destinations(await print(page, first.html));
    const lost = first.anchors.filter((id) => !pages.has(id));
    if (lost.length > 0) throw new Error(`No page found for: ${lost.join(", ")}`);
    // A second pass puts the page numbers in the contents.
    const pdf = await print(page, build(version, date, pages).html);
    writeFileSync(OUTPUT, pdf);
    const count = Math.max(...destinations(pdf).values());
    console.log(`${path.relative(ROOT, OUTPUT)}: ${Math.round(statSync(OUTPUT).size / 1024)} KB, at least ${count} pages`);
    // Broken links inside the manual are a fault in the pages.
    const html = first.html;
    const ids = new Set([...html.matchAll(/ id="([^"]+)"/g)].map((match) => match[1]));
    const broken = [...html.matchAll(/href="#([^"]+)"/g)].map((match) => match[1]).filter((id) => !ids.has(id));
    if (broken.length > 0) throw new Error(`Links with no target: ${[...new Set(broken)].join(", ")}`);
  } finally {
    await browser.close();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
