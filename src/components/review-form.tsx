"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

type Decision = "approved" | "rejected";

export function ReviewForm({ artifactId, doneHref }: { artifactId: string; doneHref: string }) {
  const router = useRouter();
  const [refreshing, startTransition] = useTransition();
  const [submitting, setSubmitting] = useState<Decision | null>(null);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const busy = submitting !== null || refreshing;

  const decide = async (decision: Decision) => {
    if (decision === "rejected" && note.trim() === "") {
      setError("Add a note saying what needs to change, then reject the draft.");
      return;
    }
    setSubmitting(decision);
    setError(null);
    try {
      const response = await fetch(`/api/artifacts/${artifactId}/review`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ decision, note: note.trim() || undefined }),
      });
      if (response.status === 409) {
        setError("Someone else already decided on this draft. The page now shows their decision.");
      } else if (!response.ok) {
        setError("The decision was not saved. Check your connection and try again.");
        return;
      }
      // Pin the draft in the URL, otherwise the refreshed list would swap in the next one and hide the result.
      startTransition(() => {
        router.replace(doneHref, { scroll: false });
        router.refresh();
      });
    } catch {
      setError("The decision was not saved. Check your connection and try again.");
    } finally {
      setSubmitting(null);
    }
  };

  return (
    <form className="space-y-3" onSubmit={(event) => event.preventDefault()}>
      <label className="block font-semibold">
        Note
        <textarea
          className="field mt-1 font-normal"
          rows={3}
          maxLength={500}
          value={note}
          onChange={(event) => setNote(event.target.value)}
          placeholder="Required if you reject"
        />
      </label>
      <button type="button" className="btn btn-primary w-full" disabled={busy} onClick={() => decide("approved")}>
        {submitting === "approved" ? "Approving" : "Approve draft"}
      </button>
      <button type="button" className="btn btn-danger w-full" disabled={busy} onClick={() => decide("rejected")}>
        {submitting === "rejected" ? "Rejecting" : "Reject draft"}
      </button>
      <p role="alert" className="text-sm font-semibold text-bad empty:hidden">
        {error}
      </p>
    </form>
  );
}
