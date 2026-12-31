"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { callApi, type Outcome } from "@/components/actions/call-api";
import { eventLabel } from "@/components/labels";
import { ROUTING } from "@/lib/events/types";

type SimulatorScenario = { key: string; label: string; eventType: string };

export function EventSimulator({ scenarios }: { scenarios: SimulatorScenario[] }) {
  const router = useRouter();
  const [refreshing, startTransition] = useTransition();
  const [selected, setSelected] = useState(scenarios[0]?.key ?? "");
  const [running, setRunning] = useState(false);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const active = scenarios.find((scenario) => scenario.key === selected);
  const busy = running || refreshing;

  const deliver = async () => {
    setRunning(true);
    setOutcome(null);
    setOutcome(await callApi("/api/simulate", { scenario: selected }));
    setRunning(false);
    startTransition(() => router.refresh());
  };

  const drafted = outcome?.payload.routed === ROUTING.bookingLetter || outcome?.payload.routed === ROUTING.invoiceReminder;

  return (
    <div className="space-y-3">
      <p className="text-sm text-slate">
        Sample data, not a real booking. It goes through the same steps as a real event.
      </p>
      <label className="block font-semibold">
        Sample
        <select
          className="field mt-1 font-normal"
          value={selected}
          onChange={(event) => {
            setSelected(event.target.value);
            setOutcome(null);
          }}
        >
          {scenarios.map((scenario) => (
            <option key={scenario.key} value={scenario.key}>
              {scenario.label}
            </option>
          ))}
        </select>
      </label>
      {active ? <p className="text-sm text-slate">Arrives as: {eventLabel(active.eventType)}</p> : null}
      <button type="button" className="btn btn-secondary w-full" disabled={busy} onClick={deliver}>
        {busy ? "Delivering" : "Deliver sample"}
      </button>
      <div role="status" className="space-y-1 text-sm empty:hidden">
        {outcome ? (
          <>
            <p className={`font-semibold ${outcome.ok ? "text-good" : "text-bad"}`}>{outcome.text}</p>
            <p className="flex flex-wrap gap-x-4">
              {drafted ? (
                <Link href="/outbox?tab=waiting" className="link">
                  Review drafts
                </Link>
              ) : null}
              {outcome.payload.eventRowId ? (
                <Link href={`/events/${outcome.payload.eventRowId}`} className="link">
                  Open the event
                </Link>
              ) : null}
            </p>
          </>
        ) : null}
      </div>
    </div>
  );
}
