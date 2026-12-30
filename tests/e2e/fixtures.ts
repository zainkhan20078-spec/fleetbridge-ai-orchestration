import { expect, test as base, type APIRequestContext, type Page } from "@playwright/test";

type Fixtures = { consoleErrors: string[] };

export const test = base.extend<Fixtures>({
  consoleErrors: [
    async ({ page }, use) => {
      const errors: string[] = [];
      page.on("console", (message) => {
        if (message.type() === "error") errors.push(message.text());
      });
      page.on("pageerror", (error) => errors.push(error.message));
      await use(errors);
      expect(errors, "browser console errors").toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };

export async function deliverSample(request: APIRequestContext, scenario = "quote-sedan"): Promise<void> {
  const response = await request.post("/api/simulate", { data: { scenario } });
  expect(response.ok()).toBe(true);
}

export const menuButton = (page: Page) => page.getByRole("button", { name: "Menu", exact: true });
