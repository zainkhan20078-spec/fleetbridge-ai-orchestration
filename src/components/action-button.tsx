"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { checkOverdueInvoices, runDailyAudit, SWEEP_WARNING } from "@/components/actions";
import { callApi, type Outcome } from "@/components/api";
import { ConfirmDialog } from "@/components/confirm-dialog";

type Action =
  | { type: "audit" }
  | { type: "sweep" }
  | { type: "sample"; scenario: string }
  | { type: "escalate"; invoiceId: string }
  | { type: "paid"; invoiceId: string; invoiceNumber: string }
  | { type: "replay"; eventId: string };

const run = (action: Action): Promise<Outcome> => {
  switch (action.type) {
    case "audit":
      return runDailyAudit();
    case "sweep":
      return checkOverdueInvoices();
    case "sample":
      return callApi("/api/simulate", { scenario: action.scenario });
    case "escalate":
      return callApi(`/api/invoices/${action.invoiceId}/escalate`);
    case "paid":
      return callApi(`/api/invoices/${action.invoiceId}/paid`);
    case "replay":
      return callApi(`/api/events/${action.eventId}/replay`);
  }
};

const confirmationFor = (action: Action): { title: string; body: string; action: string } | null => {
  switch (action.type) {
    case "sweep":
      return { title: "Check overdue invoices?", body: SWEEP_WARNING, action: "Check invoices" };
    case "escalate":
      return {
        title: "Draft a reminder?",
        body: "This drafts a payment reminder and posts an alert in Slack. The email is not sent.",
        action: "Draft reminder",
      };
    case "paid":
      return {
        title: `Mark invoice ${action.invoiceNumber} as paid?`,
        body: "It leaves the outstanding balance and gets no more reminders. A reminder draft still waiting is closed.",
        action: "Mark as paid",
      };
    case "replay":
      return {
        title: "Replay this event?",
        body: "It is processed again as a new event, so it can produce a second draft or alert.",
        action: "Replay event",
      };
    default:
      return null;
  }
};

/**
 * Renders a button and its result as siblings, so the parent must be a wrapping flex row. The result
 * takes its own line and adds no width, which keeps this button and its neighbours where they are.
 */
export function ActionButton({
  action,
  label,
  busyLabel,
  variant = "secondary",
  accessibleLabel,
}: {
  action: Action;
  label: string;
  busyLabel: string;
  variant?: "primary" | "secondary";
  accessibleLabel?: string;
}) {
  const router = useRouter();
  const [refreshing, startTransition] = useTransition();
  const [running, setRunning] = useState(false);
  const [asking, setAsking] = useState(false);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const confirmation = confirmationFor(action);
  const busy = running || refreshing;

  const start = async () => {
    setRunning(true);
    setOutcome(null);
    setOutcome(await run(action));
    setRunning(false);
    startTransition(() => router.refresh());
  };

  const newEvent = action.type === "replay" || action.type === "sample" ? outcome?.payload.eventRowId : null;

  return (
    <>
      <button
        type="button"
        className={`btn btn-${variant}`}
        aria-label={busy ? undefined : accessibleLabel}
        disabled={busy}
        onClick={() => (confirmation ? setAsking(true) : void start())}
      >
        {/* Both labels occupy one cell, so the button keeps its width while busy. */}
        <span className="grid">
          <span className={`col-start-1 row-start-1 ${busy ? "invisible" : ""}`}>{label}</span>
          <span className={`col-start-1 row-start-1 ${busy ? "" : "invisible"}`}>{busyLabel}</span>
        </span>
      </button>
      <p
        role="status"
        className={`order-last w-full basis-full whitespace-normal text-sm font-semibold [contain:inline-size] empty:hidden ${outcome?.ok ? "text-good" : "text-bad"}`}
      >
        {outcome?.text}
        {newEvent ? (
          <>
            {" "}
            <Link href={`/events/${newEvent}`} className="link">
              Open the event
            </Link>
          </>
        ) : null}
      </p>
      {confirmation ? (
        <ConfirmDialog
          open={asking}
          {...confirmation}
          onClose={() => setAsking(false)}
          onConfirm={() => void start()}
        />
      ) : null}
    </>
  );
}
