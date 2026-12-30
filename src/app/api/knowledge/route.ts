/**
 * GET  /api/knowledge — Claude Project knowledge artifacts + pricing guardrails.
 * PUT  /api/knowledge — replace an artifact's XML; the previous text is kept as a revision.
 */
import { z } from "zod";
import { fail, ok, readJson } from "@/lib/api";
import { updateKnowledge } from "@/lib/knowledge";
import { listKnowledge, listPricingRules } from "@/lib/queries";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const updateSchema = z.object({
  slug: z.string().trim().min(1).max(120),
  xmlContent: z.string().trim().min(40).max(200_000),
});

export async function GET(): Promise<Response> {
  const [documents, rules] = await Promise.all([listKnowledge(), listPricingRules()]);
  return ok({ ok: true, documents, pricingRules: rules });
}

export async function PUT(request: Request): Promise<Response> {
  const body = await readJson(request);
  const parsed = updateSchema.safeParse(body);
  if (!parsed.success) {
    const short = parsed.error.issues.some((issue) => issue.path[0] === "xmlContent" && issue.code === "too_small");
    const message =
      short && typeof body?.xmlContent === "string"
        ? "The text must be at least 40 characters."
        : "slug and xmlContent are required.";
    return fail("invalid_payload", message, 422, {
      issues: parsed.error.issues.map((issue) => ({
        path: issue.path.join("."),
        message: issue.message,
      })),
    });
  }

  const updated = await updateKnowledge(parsed.data.slug, parsed.data.xmlContent);

  if (!updated) return fail("not_found", `No knowledge artifact with slug "${parsed.data.slug}".`, 404);
  return ok({ ok: true, document: updated });
}
