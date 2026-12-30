/** The pictures on the front page and in the architecture notes. */
import path from "node:path";
import type { Browser, Page } from "@playwright/test";
import { compose, type Picture } from "./compose";
import { MEDIA, report } from "./output";
import {
  connectionList,
  connectionPanel,
  decisionView,
  draftEntry,
  followUpPanel,
  nameBoard,
  type Piece,
  type Session,
} from "./ui";

async function picture(browser: Browser, name: string, spec: Picture, density?: number): Promise<void> {
  await compose(browser, spec, path.join(MEDIA, `${name}.png`), density);
  report(`${name}.png`);
}

/** The route and the architecture, which are drawn and need no app. */
export async function diagrams(browser: Browser): Promise<void> {
  for (const theme of ["light", "dark"] as const) {
    await picture(browser, `route-${theme}`, { source: "route", width: 1200, height: 320, theme });
    await picture(browser, `route-phone-${theme}`, { source: "route-phone", width: 390, height: 620, theme });
    await picture(browser, `architecture-${theme}`, { source: "architecture", width: 1200, height: 496, theme });
    await picture(browser, `architecture-phone-${theme}`, { source: "architecture-phone", width: 390, height: 832, theme });
  }
}

/**
 * Lines the tagline's first letter up with the mark's edge, which its side bearing would
 * miss, and centers what is painted (capitals to last baseline) a little above the middle.
 */
async function alignBrand(page: Page): Promise<void> {
  await page.evaluate(() => {
    const brand = document.querySelector<HTMLElement>(".brand")!;
    const title = brand.querySelector("h1")!;
    const line = brand.querySelector("p")!;
    const canvas = document.createElement("canvas").getContext("2d")!;
    canvas.font = `400 ${getComputedStyle(line).fontSize} Overpass`;
    line.style.marginLeft = `${canvas.measureText("E").actualBoundingBoxLeft}px`;
    // The font's overrides put the baseline 0.35em below the middle of a line.
    const top = title.getBoundingClientRect().top + title.offsetHeight / 2 - 0.35 * parseFloat(getComputedStyle(title).fontSize);
    const last = line.getBoundingClientRect().bottom - parseFloat(getComputedStyle(line).lineHeight) / 2;
    const bottom = last + 0.35 * parseFloat(getComputedStyle(line).fontSize);
    brand.style.top = `${Math.round(innerHeight / 2 - 16 - (top + bottom) / 2)}px`;
  });
}

/** The front page's first picture, and the preview other sites show for the repository. */
export async function hero(browser: Browser, session: Session, base: string, draft: string): Promise<void> {
  const view = await decisionView(browser, session, `${base}/outbox?tab=waiting&artifact=${draft}`, {
    width: 744,
    height: 576,
    zoom: 1.1,
    letter: 382,
  });
  const spec: Picture = { source: "hero", width: 1280, height: 640, align: alignBrand, values: { view: view.src } };
  await picture(browser, "hero", spec);
  await picture(browser, "social-preview", spec, 1);
}

const place = ({ src, width, height }: Piece, left: number, top: number, radius = 8): string =>
  `<div class="ui" style="left:${left}px;top:${top}px;width:${width}px;height:${height}px;border-radius:${radius}px">` +
  `<img src="${src}" width="${width}" height="${height}" alt="" /></div>`;

/** The three plates share their size, their ground, their coachline and their lower edge. */
const PLATE = { width: 1200, height: 560, floor: 504 };

/** The coachline is centered on y=200 unless a plate says otherwise. */
const plate = (browser: Browser, name: string, pieces: string, { height = PLATE.height, line = 200 } = {}) =>
  picture(browser, name, {
    source: "plate",
    width: PLATE.width,
    height,
    values: { pieces, line: String(line - 6) },
  });

/** One draft needs you: its board large in the middle, its neighbors cut by the edges. */
export async function decidePlate(browser: Browser, session: Session, base: string): Promise<void> {
  const board = (index: number, height: number, zoom: number) =>
    nameBoard(browser, session, base, { index, width: 340, height, zoom });
  const main = await board(0, 256, 1.75);
  const next = await board(1, 250, 1.1);
  const last = await board(2, 250, 1.1);
  const left = Math.round((PLATE.width - main.width) / 2);
  const gap = 96;
  await plate(
    browser,
    "plate-decide",
    place(last, left - gap - last.width, PLATE.floor - last.height) +
      place(main, left, PLATE.floor - main.height, 10) +
      place(next, left + main.width + gap, PLATE.floor - next.height),
  );
}

export async function overtakenPlate(browser: Browser, session: Session, base: string, draft: string): Promise<void> {
  const panel = await followUpPanel(browser, session, base, 480, 1.75);
  const entry = await draftEntry(browser, session, `${base}/outbox?tab=approved&artifact=${draft}`, "Grace Lindqvist", 440, 1.75);
  // The entry stands behind the panel, showing the guest's name and what happened.
  await plate(
    browser,
    "plate-overtaken",
    place(entry, (PLATE.width - entry.width) / 2, 60) +
      place(panel, (PLATE.width - panel.width) / 2, PLATE.floor - panel.height),
  );
}

/** The list stands low, so that the bottom edge takes what follows "Slack". */
export async function attentionPlate(browser: Browser, session: Session, base: string): Promise<void> {
  // Shorter than the other two, which it does not sit beside, so that no empty green is left above.
  const height = 432;
  const list = await connectionList(browser, session, base, 184, 2.59);
  const panel = await connectionPanel(browser, session, base, 480, 1.1);
  const [, , , slack, webhooks] = list.rows;
  // Just far enough down that not even the capitals of the row after Slack show.
  const top = Math.round(height - 9 - webhooks.top);
  // The panel ends on the baseline of "Slack": 0.35 of the 14px type below the middle of its row.
  const baseline = Math.round(top + (slack.top + slack.bottom) / 2 + 0.35 * 14 * 2.59);
  await plate(
    browser,
    "plate-attention",
    `<div class="bare">${place(list, 64, top, 0)}</div>` + place(panel, PLATE.width - 64 - panel.width, baseline - panel.height),
    { height, line: 72 },
  );
}
