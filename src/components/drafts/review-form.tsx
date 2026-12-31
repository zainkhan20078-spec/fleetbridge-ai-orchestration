"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

type Decision = "approved" | "rejected";

export function ReviewForm({
  artifactId,
  doneHref,
  secondary = false,
  pending,
}: {
  artifactId: string;
  doneHref: string;
  /** Steps approval back when the letter should be replaced instead. */
  secondary?: boolean;
  /** False once decided. The form stays mounted so a refused decision and its note are not lost. */
  pending: boolean;
}) {
  const router = useRouter();
  const [refreshing, startTransition] = useTransition();
  const [submitting, setSubmitting] = useState<Decision | null>(null);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [beaten, setBeaten] = useState(false);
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
        setBeaten(true);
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

  if (beaten) {
    return (
      <div role="alert" className="space-y-2 text-sm">
        <p className="font-semibold text-bad">
          Someone else already decided on this draft. The page now shows their decision.
        </p>
        {note.trim() ? (
          <div>
            <p className="text-slate">Your note was not saved. Copy it if you still need it.</p>
            <p className="mt-1 whitespace-pre-wrap break-words rounded-md border border-line bg-sunken p-3">{note}</p>
          </div>
        ) : null}
      </div>
    );
  }
  if (!pending) return null;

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
      <button type="button" className={`btn ${secondary ? "btn-secondary" : "btn-primary"} w-full`} disabled={busy} onClick={() => decide("approved")}>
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
