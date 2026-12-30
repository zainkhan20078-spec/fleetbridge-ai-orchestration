import "../../helpers/db";
import { and, eq } from "drizzle-orm";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { db } from "@/db";
import { artifacts, shifts } from "@/db/schema";
import { nativeQuote } from "../../helpers/fixtures";
import { send } from "../../helpers/pipeline";

beforeAll(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("audit wording", () => {
  it("names the incidents and gives advice that fits the failures", async () => {
    await db.delete(shifts);
    await db.insert(shifts).values({
      externalId: "s-1",
      driverId: "D1",
      driverName: "Marcus Ortega",
      tripsCompleted: 2,
      totalRevenue: "10.00",
      incidentFlags: ["Passenger complained about late pickup"],
      completedAt: new Date(),
    });
    await send({ ...nativeQuote({ passenger_name: "" }), event_id: "a-bad" });
    const { runDailyAudit } = await import("@/lib/audit/workflow");
    const { audit } = await runDailyAudit({ trigger: "manual" });
    expect(audit.recommendations).toContain("Follow up: Marcus Ortega, Passenger complained about late pickup.");
    expect(audit.recommendations).toContain("Correct the rejected events in dispatch and send new ones.");
    expect(audit.recommendations).not.toContain("Clear the failed webhook events.");
    expect(audit.executive_summary).toMatch(/reminders drafted: \d/);
    const [row] = await db.select().from(artifacts).where(eq(artifacts.kind, "sheets_row"));
    expect(row.body).toContain("Marcus Ortega");
  });
});

describe("daily summary", () => {
  it("lists anomalies in the daily summary, with advice that fits the failure", async () => {
    await send({ ...nativeQuote({ passenger_name: "" }), event_id: "failed-before" });
    const { runDailyAudit } = await import("@/lib/audit/workflow");
    await db.insert(shifts).values(
      ["A", "B", "C", "D", "E"].map((driver) => ({
        externalId: `inc-${driver}`,
        driverId: driver,
        tripsCompleted: 1,
        totalRevenue: "10.00",
        incidentFlags: ["Late arrival"],
        completedAt: new Date(),
      })),
    );
    const { runId, audit } = await runDailyAudit({ trigger: "manual" });
    const [post] = (await db.select().from(artifacts).where(and(eq(artifacts.runId, runId), eq(artifacts.kind, "slack_message"))));
    expect(audit.anomalies.length).toBeGreaterThan(5);
    expect(post.body).toContain(`and ${audit.anomalies.length - 5} more under Workflows, Audit history`);
    const listed = post.body.split("\n").filter((line) => /^(Critical|Elevated|Watch), /.test(line));
    expect(listed).toHaveLength(5);
    expect(listed[0]).toMatch(/^Critical, /);
    expect(listed.join("\n")).toContain("Critical, Automation failure");
    expect(listed.findIndex((line) => line.startsWith("Elevated"))).toBeGreaterThan(0);
    expect(audit.anomalies.find((item) => item.category === "Automation failure")!.recommended_action).toMatch(
      /send a new event/,
    );
  });
});
