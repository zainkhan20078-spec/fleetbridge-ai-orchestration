/**
 * POST /api/simulate
 *
 * Runs a sample provider payload through the same pipeline as a real delivery,
 * skipping the signature check and recording it as `simulated`. Used by the
 * console's simulator and by tests.
 */
import { fail, ok, readJson } from "@/lib/api";
import { SECURITY_CONFIG } from "@/lib/config";
import { DEMO_SCENARIOS, getScenario } from "@/lib/demo";
import { ingestWebhook } from "@/lib/pipeline";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(): Promise<Response> {
  return ok({
    ok: true,
    scenarios: DEMO_SCENARIOS.map(({ key, label, description, eventType, module }) => ({
      key,
      label,
      description,
      eventType,
      module,
    })),
  });
}

export async function POST(request: Request): Promise<Response> {
  if (!SECURITY_CONFIG.simulatorEnabled) {
    return fail("simulator_disabled", "The simulator writes sample data. Set DEMO_MODE=true to enable it.", 403);
  }
  const body = await readJson(request);
  const key = typeof body?.scenario === "string" ? body.scenario : "quote-sedan";
  const scenario = getScenario(key);

  if (!scenario) {
    return fail("unknown_scenario", `Unknown scenario "${key}".`, 404, {
      scenarios: DEMO_SCENARIOS.map((item) => item.key),
    });
  }

  const payload = scenario.build();
  const result = await ingestWebhook({
    rawBody: JSON.stringify(payload),
    headers: new Headers({ "content-type": "application/json" }),
    transport: "simulator",
  });

  return Response.json(
    { ...result.body, scenario: scenario.key, scenarioLabel: scenario.label },
    { status: result.httpStatus, headers: { "Cache-Control": "no-store" } },
  );
}
