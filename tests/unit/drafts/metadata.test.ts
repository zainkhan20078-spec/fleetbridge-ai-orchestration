import { describe, expect, it } from "vitest";
import { letterMetadata, parseMetadata, reminderMetadata } from "@/lib/drafts/metadata";

describe("draft metadata", () => {
  it("reads each workflow's own shape", () => {
    expect(parseMetadata({ module: "booking-letter", total: 135.6 })).toEqual({ module: "booking-letter", total: 135.6 });
    expect(reminderMetadata({ module: "invoice-reminder", invoiceId: "i", balanceDue: 1 })?.balanceDue).toBe(1);
    expect(parseMetadata({ module: "daily-audit", rowsWritten: 1 })).toEqual({ module: "daily-audit", rowsWritten: 1 });
    expect(letterMetadata({ module: "daily-audit" })).toBeUndefined();
  });

  it("reads a row that names no workflow by what it points at", () => {
    expect(parseMetadata(null).module).toBe("booking-letter");
    expect(parseMetadata({ riskFlags: ["x"] }).module).toBe("booking-letter");
    expect(parseMetadata({ invoiceId: "i" }).module).toBe("invoice-reminder");
  });

  it("keeps an old letter's single reason and lacks the newer keys", () => {
    const old = letterMetadata({ module: "booking-letter", guardrail: "review", reviewReason: "Check the fare." });
    expect(old).toMatchObject({ guardrail: "review", reviewReason: "Check the fare." });
    expect(old?.reviewReasons).toBeUndefined();
    expect(old?.notes).toBeUndefined();
  });

  it("treats a value of the wrong type as absent, and keeps the rest", () => {
    const row = letterMetadata({ total: "135.60", quotable: "no", riskFlags: "x", passenger: "A", notes: [1] });
    expect(row).toEqual({ module: "booking-letter", passenger: "A", notes: ["1"] });
  });
});
