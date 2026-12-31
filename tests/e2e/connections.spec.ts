import { Client } from "pg";
import { DATABASE_PORT } from "./env";
import { expect, menuButton, test } from "./fixtures";

/**
 * The demo connects to nothing, so the runs a failing and a working call would
 * leave behind are stored directly. Plain-text queries only: the in-process
 * database is one session, shared with the app.
 */
async function sql(query: string): Promise<void> {
  const client = new Client({
    connectionString: `postgresql://postgres:postgres@127.0.0.1:${DATABASE_PORT}/postgres?sslmode=disable`,
  });
  await client.connect();
  try {
    await client.query(query);
  } finally {
    await client.end();
  }
}

const REASON = "Share the spreadsheet with dispatch@example.com as Editor.";

const storeRun = (summary: string, sheets: string | null) =>
  sql(
    `insert into workflow_runs (module, trigger, status, mode, summary, output, finished_at)
     values ('daily-audit', 'manual', '${sheets ? "failed" : "succeeded"}', 'live', '${summary}',
             '${JSON.stringify({ connections: { "Google Sheets": sheets } })}'::jsonb, now())`,
  );

test("a failed connection is shown until a call works, above the drafts on a phone", async ({ page, isMobile }, info) => {
  const summary = `connection-test-${info.project.name}-${Date.now()}`;
  const alert = page.getByRole("region", { name: "A connection needs attention" });
  const sidebar = page.getByRole("complementary");
  try {
    await storeRun(summary, REASON);
    await page.goto("/");
    await expect(alert).toHaveCount(1);
    await expect(alert).toContainText(`Google Sheets. ${REASON}`);
    const board = page.getByRole("region", { name: /waiting for you|your decision/ });
    const [alertBox, boardBox] = [await alert.boundingBox(), await board.boundingBox()];
    expect(alertBox!.y < boardBox!.y, "above the drafts only on a phone").toBe(isMobile);

    if (isMobile) await menuButton(page).click();
    await expect(sidebar).toContainText("Problem");

    await storeRun(summary, null);
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1, name: "Overview" })).toBeVisible();
    await expect(alert).toHaveCount(0);
    await expect(sidebar).not.toContainText("Problem");
  } finally {
    await sql(`delete from workflow_runs where summary = '${summary}'`);
  }
});
