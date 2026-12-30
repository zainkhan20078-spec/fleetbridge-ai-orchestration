"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { callApi, type Outcome } from "@/components/actions/call-api";
import {
  checkOverdueInvoices,
  OVERDUE_CHECK_WARNING,
  requestDailyAudit,
} from "@/components/actions/job-actions";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";

type Action =
  | { type: "audit" }
  | { type: "check-overdue" }
  | { type: "sample"; scenario: string }
  | { type: "remind"; invoiceId: string; again?: boolean }
  | { type: "paid"; invoiceId: string; invoiceNumber: string }
  | { type: "replay"; eventId: string; eventType: string };

const REPLAY_EFFECT: Record<string, string> = {
  "Shift.Completed": "A shift is never counted twice, and nothing is drafted.",
  "Reservation.Cancelled": "It drafts nothing.",
  "Invoice.Paid": "It drafts nothing, and does not undo anything a later event recorded.",
  "Invoice.PastDue": "It does not draft a second reminder for an invoice that already has one.",
};

const run = (action: Action): Promise<Outcome> => {
  switch (action.type) {
    case "audit":
      return requestDailyAudit();
    case "check-overdue":
      return checkOverdueInvoices();
    case "sample":
      return callApi("/api/simulate", { scenario: action.scenario });
    case "remind":
      return callApi(`/api/invoices/${action.invoiceId}/escalate`);
    case "paid":
      return callApi(`/api/invoices/${action.invoiceId}/paid`);
    case "replay":
      return callApi(`/api/events/${action.eventId}/replay`);
  }
};

const confirmationFor = (action: Action): { title: string; body: string; action: string } | null => {
  switch (action.type) {
    case "check-overdue":
      return { title: "Check overdue invoices?", body: OVERDUE_CHECK_WARNING, action: "Check invoices" };
    case "remind":
      if (action.again) {
        return {
          title: "Draft a new reminder?",
          body: "The letter uses the invoice's current figures. A reminder still waiting is closed. An alert is posted in Slack. The email is not sent.",
          action: "Draft new reminder",
        };
      }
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
        body: `It is processed again as a new event. ${REPLAY_EFFECT[action.eventType] ?? "It can produce a second draft."}`,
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
  available = true,
}: {
  action: Action;
  label: string;
  busyLabel: string;
  variant?: "primary" | "secondary";
  accessibleLabel?: string;
  /** False removes the button and keeps the last result on screen. */
  available?: boolean;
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
  const redrafted = action.type === "remind" && action.again && outcome?.ok;

  return (
    <>
      {available ? (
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
      ) : null}
      <p
        role="status"
        className={`order-last w-full basis-full whitespace-normal text-sm font-semibold [contain:inline-size] empty:hidden ${outcome?.ok ? "text-good" : "text-bad"}`}
      >
        {outcome?.text}
        {redrafted ? (
          <>
            {" "}
            <Link href="/outbox?tab=waiting" className="link">
              See waiting drafts
            </Link>
          </>
        ) : null}
        {newEvent ? (
          <>
            {" "}
            <Link href={`/events/${newEvent}`} className="link">
              Open the event
            </Link>
          </>
        ) : null}
      </p>
      {confirmation && available ? (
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
