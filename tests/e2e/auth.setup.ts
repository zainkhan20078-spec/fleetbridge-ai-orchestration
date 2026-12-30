import { expect, test as setup } from "@playwright/test";
import { CONSOLE_PASSWORD, SESSION_FILE } from "./env";

setup("sign in once", async ({ request }) => {
  const response = await request.post("/api/auth/login", { data: { password: CONSOLE_PASSWORD } });
  expect(response.ok()).toBe(true);
  await request.storageState({ path: SESSION_FILE });
});
