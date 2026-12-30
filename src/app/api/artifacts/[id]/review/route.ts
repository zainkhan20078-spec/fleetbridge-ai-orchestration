/** Records a human decision. Nothing is sent. */
import { z } from "zod";
import { reviewArtifact } from "@/lib/drafts/reviews";
import { fail, ok, readJson } from "@/lib/http";
import { isUuid } from "@/lib/uuid";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const reviewSchema = z
  .object({
    decision: z.enum(["approved", "rejected"]),
    note: z.string().trim().max(500).optional(),
  })
  .refine((review) => review.decision !== "rejected" || review.note, {
    path: ["note"],
    message: "A rejection needs a note explaining why.",
  });

const FAILURES = {
  not_found: [404, "Artifact not found."],
  already_reviewed: [409, "This artifact has already been reviewed."],
  not_reviewable: [422, "This artifact does not take a review."],
} as const;

export async function POST(request: Request, context: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await context.params;
  if (!isUuid(id)) return fail("not_found", FAILURES.not_found[1], 404);

  const parsed = reviewSchema.safeParse(await readJson(request));
  if (!parsed.success) {
    const missingNote = parsed.error.issues.find((issue) => issue.path[0] === "note" && issue.code === "custom");
    return fail(
      "invalid_payload",
      missingNote?.message ?? "decision must be 'approved' or 'rejected'; note is text of up to 500 characters.",
      422,
    );
  }

  // There is one shared login, so the reviewer cannot be attributed to a person.
  const result = await reviewArtifact(id, { ...parsed.data, reviewer: "console" });
  if (!result.ok) {
    const [status, message] = FAILURES[result.reason];
    return fail(result.reason, message, status);
  }
  return ok({ ok: true, artifact: result.artifact });
}
