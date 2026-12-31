import "../../helpers/db";
import { eq } from "drizzle-orm";
import { afterAll, describe, expect, it, vi } from "vitest";
import { nativeQuote } from "../../helpers/fixtures";
import { quoteAnswer } from "../../helpers/standins/anthropic/answers";
import { textReply } from "../../helpers/standins/anthropic/replies";

const standin = await vi.hoisted(async () => {
  // The client reads its settings on import, so the stand-in comes first.
  const { startAnthropicStandin: start } = await import("../../helpers/standins/anthropic/server");
  const started = await start({ dir: "" });
  for (const [key, value] of Object.entries(started.env)) process.env[key] = value;
  return started;
});

afterAll(() => standin.stop());

const letterWithFlags = async (eventId: string, payload: Record<string, unknown>, flags: string[]) => {
  const { db } = await import("@/db");
  const { artifacts } = await import("@/db/schema");
  const { ingestWebhook } = await import("@/lib/events/ingest");
  // The built answer, with Claude's flags put in.
  standin.reply((response, request) => {
    const answer = quoteAnswer(request.messages[0].content);
    textReply(JSON.stringify({ ...answer, risk_flags: flags }))(response, request);
  });
  const body = { ...nativeQuote(payload), event_id: eventId };
  await ingestWebhook({ rawBody: JSON.stringify(body), headers: new Headers(), transport: "simulator" });
  const rows = await db.select().from(artifacts).where(eq(artifacts.kind, "gmail_draft"));
  return rows.find((row) => row.metadata?.providerEventId === eventId)!;
};

describe("flags on a booking letter", () => {
  it("leaves a matching quote unmarked whatever Claude adds", async () => {
    const draft = await letterWithFlags("flags-1", { flight_number: "DL1" }, [
      "  Terminal looks wrong for this airline. ",
      "terminal looks wrong for this airline.",
      "",
      "Two",
      "Three",
      "Four",
      "Five",
    ]);
    expect(draft.metadata).toMatchObject({
      claudeMode: "live",
      riskFlags: [],
      claudeNotes: ["Terminal looks wrong for this airline.", "Two", "Three", "Four"],
    });
    const { draftChecks } = await import("@/lib/drafts/checks");
    const { describeDraft } = await import("@/lib/drafts/summary");
    expect(draftChecks(draft.metadata!)).toMatchObject({ heading: null, problems: [] });
    expect(describeDraft(draft).caution).toBeNull();
  });

  it("keeps the app's own problems, and does not list them twice", async () => {
    const flight = "Flight number not supplied. Ask the passenger for it.";
    const draft = await letterWithFlags("flags-2", { flight_number: "" }, [flight, "Odd text in the name."]);
    expect(draft.metadata).toMatchObject({ riskFlags: [flight], claudeNotes: ["Odd text in the name."] });
  });

  it("tells Claude what is already known", async () => {
    const prompt = standin.requests.at(-1)!.messages[0].content;
    expect(prompt).toMatch(/already shown to dispatch[\s\S]*Flight number not supplied/);
    expect(prompt).toContain("at most three");
    expect(prompt).not.toContain("corporate account terms");
  });
});

describe("what an old draft shows", () => {
  it("is unchanged", async () => {
    const { draftChecks } = await import("@/lib/drafts/checks");
    expect(draftChecks({ guardrail: "match", riskFlags: ["Check the gate."] })).toMatchObject({
      heading: "Check before you approve",
      problems: ["Check the gate."],
      claudeNotes: [],
    });
  });
});
