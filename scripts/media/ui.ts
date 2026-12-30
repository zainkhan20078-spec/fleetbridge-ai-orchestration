/**
 * Photographs pieces of the running app at the density they are shown at, so that a
 * picture places them pixel for pixel and nothing is ever enlarged.
 */
import type { Browser, BrowserContext, Locator, Page } from "@playwright/test";
import { visit } from "./page";

/** A piece of UI and the size, in the picture's CSS pixels, at which it is shown. */
export type Piece = { src: string; width: number; height: number };

export type Session = Awaited<ReturnType<BrowserContext["storageState"]>>;

/** Pictures are 2x. */
export const DENSITY = 2;

type Shot = {
  url: string;
  /** How much larger than in the app the piece is shown. */
  zoom: number;
  /** The window the app lays itself out for. */
  viewport?: { width: number; height: number };
};

async function photograph(
  browser: Browser,
  session: Session,
  { url, zoom, viewport = { width: 1440, height: 900 } }: Shot,
  take: (page: Page) => Promise<{ png: Buffer; width: number; height: number }>,
): Promise<Piece> {
  const context = await browser.newContext({ viewport, deviceScaleFactor: DENSITY * zoom, storageState: session });
  const page = await context.newPage();
  await visit(page, url);
  // The development server's own badge is not part of the app.
  await page.addStyleTag({ content: "nextjs-portal{display:none!important}" });
  const { png, width, height } = await take(page);
  await context.close();
  return { src: `data:image/png;base64,${png.toString("base64")}`, width: width * zoom, height: height * zoom };
}

/**
 * Lifts one element to the corner of the window at a given width, so that its edges fall on
 * whole pixels and the ground around it is its own. Without a height it keeps its natural one.
 */
async function lift(page: Page, element: Locator, size: { width: number; height?: number }, css = "") {
  await element.evaluate(
    (node, style) => {
      (node as HTMLElement).style.cssText = style;
    },
    `position:fixed;left:0;top:0;margin:0;z-index:100;width:${size.width}px;${size.height ? `height:${size.height}px;` : ""}${css}`,
  );
  const measured = await element.evaluate((node) => ({
    natural: Math.floor(node.getBoundingClientRect().height),
    clipped: node.scrollHeight > node.clientHeight + 1,
  }));
  // Rounded down to an even number, so that no row of the page behind is caught at the foot.
  const height = size.height ?? measured.natural - (measured.natural % 2);
  if (size.height && measured.clipped) throw new Error(`Does not fit ${size.width} x ${size.height}: ${element}`);
  return { png: await page.screenshot({ clip: { x: 0, y: 0, width: size.width, height } }), width: size.width, height };
}

/** The letter and the decision beside it, as the drafts page shows them, on the page colour. */
export function decisionView(
  browser: Browser,
  session: Session,
  url: string,
  { width, height, zoom, letter }: { width: number; height: number; zoom: number; letter: number },
): Promise<Piece> {
  const app = { width: width / zoom, height: height / zoom };
  return photograph(browser, session, { url, zoom }, async (page) => {
    await page.addStyleTag({
      content: `article{position:fixed!important;inset:0 auto auto 0;z-index:100;width:${app.width}px;height:${app.height}px;
          overflow:hidden;padding:11px;background:var(--color-page);column-gap:11px!important;
          grid-template-columns:${letter}px minmax(0,1fr)!important;grid-template-rows:auto 1fr!important;align-content:start}
        article>div:first-child,article>div:nth-child(3){padding-inline:20px!important}
        article details{display:none}
        article section .text-sm{font-size:15px;line-height:22px}
        article li{text-wrap:pretty}
        article dd{text-wrap:balance}
        /* A shorter note box, so that the whole of the line under the buttons is in the frame. */
        article textarea{height:62px}
        /* The first line of the letter level with the decision's heading. */
        article>div:first-child{position:relative;z-index:1;padding-top:19px!important}
        /* The letter is two panels; at this zoom a hairline of page would show between them. */
        article>div:nth-child(3){margin-top:-1px}`,
    });
    return { png: await page.screenshot({ clip: { x: 0, y: 0, ...app } }), ...app };
  });
}

/** One name board from the Overview. The picture rounds its corners. */
export function nameBoard(
  browser: Browser,
  session: Session,
  url: string,
  { index, width, height, zoom }: { index: number; width: number; height: number; zoom: number },
): Promise<Piece> {
  // At this window width the app sets names at 32px.
  return photograph(browser, session, { url, zoom, viewport: { width: 1333, height: 900 } }, (page) =>
    lift(page, page.locator("section[aria-labelledby=board-heading] .name-board").nth(index), { width, height }, "border-radius:0"),
  );
}

/** "Already approved, now out of date" on the Overview. */
export const followUpPanel = (browser: Browser, session: Session, url: string, width: number, zoom: number) =>
  photograph(browser, session, { url, zoom }, (page) =>
    lift(page, page.locator("section[aria-labelledby=follow-heading]"), { width }, "border-radius:0;text-wrap:pretty"),
  );

/** A draft's entry in the list on the drafts page, which carries what has happened to it. */
export const draftEntry = (browser: Browser, session: Session, url: string, name: string, width: number, zoom: number) =>
  photograph(browser, session, { url, zoom }, (page) =>
    lift(
      page,
      page.getByRole("navigation", { name: "Approved list" }).getByRole("link", { name }),
      { width },
      "background:var(--color-surface);border-left-color:transparent",
    ),
  );

/** Where each row of the connection list starts and ends within the piece. */
export type Rows = Array<{ top: number; bottom: number }>;

/** The connections at the foot of the sidebar, on the sidebar's own green. */
export async function connectionList(browser: Browser, session: Session, url: string, width: number, zoom: number) {
  let rows: Rows = [];
  const list = await photograph(browser, session, { url, zoom }, async (page) => {
    const element = page.locator("aside dl");
    const shot = await lift(page, element, { width }, "background:var(--color-coach);padding:4px 0");
    rows = await element.evaluate((node) =>
      [...node.children].map((row) => {
        const { top, bottom } = row.getBoundingClientRect();
        return { top, bottom };
      }),
    );
    return shot;
  });
  return { ...list, rows: rows.map(({ top, bottom }) => ({ top: top * zoom, bottom: bottom * zoom })) };
}

/** "A connection needs attention" on the Overview. */
export const connectionPanel = (browser: Browser, session: Session, url: string, width: number, zoom: number) =>
  photograph(browser, session, { url, zoom }, (page) =>
    lift(page, page.locator("section[aria-labelledby=connection-heading]"), { width }, "border-radius:0;text-wrap:pretty"),
  );
