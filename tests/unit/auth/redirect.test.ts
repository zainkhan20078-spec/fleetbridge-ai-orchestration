import { afterEach, describe, expect, it, vi } from "vitest";
import { safeNextPath } from "@/lib/auth/redirect";

afterEach(() => vi.unstubAllEnvs());

describe("safeNextPath", () => {
  it("keeps relative paths", () => {
    expect(safeNextPath("/events/abc?status=failed#top")).toBe("/events/abc?status=failed#top");
  });

  it.each([
    "https://evil.example",
    "//evil.example",
    "/\\evil.example",
    "/\t/evil.example",
    "/.//evil.example",
    "/a/..//evil.example",
    "javascript:alert(1)",
    "events",
    "",
    null,
    42,
  ])("replaces %j with /", (value) => {
    expect(safeNextPath(value)).toBe("/");
  });
});
