"use client";

import { useRouter } from "next/navigation";
import { type KeyboardEvent, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { callApi, type Outcome } from "@/components/actions/call-api";
import {
  checkOverdueInvoices,
  OVERDUE_CHECK_WARNING,
  requestDailyAudit,
} from "@/components/actions/job-actions";

type MenuDraft = { id: string; name: string; purpose: string };

type Option = {
  id: string;
  group: "Go to" | "Actions" | "Drafts waiting";
  label: string;
  detail?: string;
  href?: string;
  run?: () => Promise<Outcome>;
  warning?: string;
};

const PAGES = [
  ["/", "Overview"],
  ["/outbox", "Drafts"],
  ["/operations", "Operations"],
  ["/events", "Events"],
  ["/workflows", "Workflows"],
  ["/knowledge", "Knowledge"],
  ["/architecture", "Architecture"],
];

const GROUPS = ["Go to", "Actions", "Drafts waiting"] as const;

const subscribe = () => () => {};

export function CommandMenu({ drafts, sample }: { drafts: MenuDraft[]; sample: boolean }) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  // The dialog is portalled out of the sidebar, which is hidden on small screens.
  const hydrated = useSyncExternalStore(subscribe, () => true, () => false);
  const mac = useSyncExternalStore(subscribe, () => /Mac|iPhone|iPad/.test(navigator.userAgent), () => false);

  const options = useMemo<Option[]>(() => {
    const all: Option[] = [
      ...PAGES.map(([href, label]): Option => ({ id: `go-${label}`, group: "Go to", label, href })),
      { id: "audit", group: "Actions", label: "Run daily audit", run: requestDailyAudit },
      { id: "check-overdue", group: "Actions", label: "Check overdue invoices", run: checkOverdueInvoices, warning: OVERDUE_CHECK_WARNING },
      ...(sample
        ? [
            {
              id: "sample",
              group: "Actions",
              label: "Deliver a sample booking",
              detail: "Sample data",
              run: () => callApi("/api/simulate", { scenario: "quote-sedan" }),
            } satisfies Option,
          ]
        : []),
      ...drafts.map((draft): Option => ({
        id: `draft-${draft.id}`,
        group: "Drafts waiting",
        label: draft.name,
        detail: draft.purpose,
        href: `/outbox?tab=waiting&artifact=${draft.id}`,
      })),
    ];
    const term = query.trim().toLowerCase();
    return term ? all.filter((o) => `${o.label} ${o.detail ?? ""} ${o.group}`.toLowerCase().includes(term)) : all;
  }, [drafts, sample, query]);

  const current = options[Math.min(index, options.length - 1)];

  const open = () => {
    const node = dialog.current;
    if (!node || node.open) return;
    opener.current = document.activeElement as HTMLElement | null;
    setQuery("");
    setIndex(0);
    setConfirming(null);
    setOutcome(null);
    node.showModal();
  };

  const close = () => dialog.current?.close();

  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        if (dialog.current?.open) close();
        else open();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (current) document.getElementById(`command-${current.id}`)?.scrollIntoView({ block: "nearest" });
  }, [current]);

  const choose = async (option: Option) => {
    if (option.href) {
      close();
      router.push(option.href);
      return;
    }
    if (!option.run || running) return;
    if (option.warning && confirming !== option.id) {
      setConfirming(option.id);
      setOutcome(null);
      return;
    }
    setConfirming(null);
    setRunning(true);
    setOutcome(null);
    setOutcome(await option.run());
    setRunning(false);
    router.refresh();
  };

  const onKeyDown = (event: KeyboardEvent) => {
    const last = options.length - 1;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      setIndex((value) => (Math.min(value, last) + step + options.length) % Math.max(options.length, 1));
      setConfirming(null);
    } else if (event.key === "Enter" && current) {
      event.preventDefault();
      void choose(current);
    }
  };

  const status = running
    ? "Working"
    : confirming
      ? `${current?.warning} Press Enter again to continue.`
      : (outcome?.text ?? "");

  return (
    <>
      <button
        type="button"
        className="flex min-h-10 w-full items-center justify-between gap-3 rounded-md bg-white/10 px-3 text-left font-semibold text-coach-mist hover:bg-white/15"
        aria-haspopup="dialog"
        aria-keyshortcuts="Control+K Meta+K"
        onClick={open}
      >
        Search or jump to
        <span className="text-[13px]" aria-hidden="true">
          {mac ? "⌘K" : "Ctrl K"}
        </span>
      </button>
      {hydrated
        ? createPortal(
            <dialog
              ref={dialog}
              aria-label="Search or jump to"
              onClose={() => opener.current?.focus()}
              onClick={(event) => {
                if (event.target === event.currentTarget) close();
              }}
              className="panel mx-auto mt-[12vh] w-[min(560px,calc(100vw-24px))] overflow-hidden p-0 text-ink backdrop:bg-ink/50"
            >
              <div className="border-b border-line p-3">
                <input
                  className="field"
                  role="combobox"
                  aria-label="Search pages, actions and drafts"
                  aria-expanded="true"
                  aria-controls="command-list"
                  aria-autocomplete="list"
                  aria-activedescendant={current ? `command-${current.id}` : undefined}
                  autoComplete="off"
                  placeholder="Search pages, actions and drafts"
                  value={query}
                  onKeyDown={onKeyDown}
                  onChange={(event) => {
                    setQuery(event.target.value);
                    setIndex(0);
                    setConfirming(null);
                  }}
                />
              </div>
              <div id="command-list" role="listbox" aria-label="Results" className="max-h-[52vh] overflow-y-auto p-2">
                {GROUPS.map((group) => {
                  const members = options.filter((option) => option.group === group);
                  if (members.length === 0) return null;
                  return (
                    <div key={group} role="group" aria-labelledby={`command-group-${group.replaceAll(" ", "-")}`}>
                      <div
                        id={`command-group-${group.replaceAll(" ", "-")}`}
                        className="px-3 pb-1 pt-2 text-[13px] font-semibold text-slate"
                        role="presentation"
                      >
                        {group}
                      </div>
                      {members.map((option) => {
                        const selected = option === current;
                        return (
                          <div
                            key={option.id}
                            id={`command-${option.id}`}
                            role="option"
                            aria-selected={selected}
                            className={`flex cursor-pointer items-baseline justify-between gap-3 rounded-md px-3 py-2 ${selected ? "bg-coach text-white" : ""}`}
                            onMouseMove={() => setIndex(options.indexOf(option))}
                            onMouseDown={(event) => event.preventDefault()}
                            onClick={() => void choose(option)}
                          >
                            <span className="min-w-0 font-semibold">{option.label}</span>
                            {option.detail ? (
                              <span className={`min-w-0 text-right text-sm ${selected ? "text-white" : "text-slate"}`}>
                                {option.detail}
                              </span>
                            ) : null}
                          </div>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
              {options.length === 0 ? <p className="px-5 pb-4 text-slate">Nothing matches that search.</p> : null}
              <p
                role="status"
                className={`border-t border-line px-5 py-3 text-sm font-semibold empty:hidden ${confirming ? "bg-lamp-wash text-lamp-ink" : outcome && !outcome.ok ? "text-bad" : outcome ? "text-good" : "text-slate"}`}
              >
                {status}
              </p>
            </dialog>,
            document.body,
          )
        : null}
    </>
  );
}
