"use client";

import { useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { CommandGroups } from "@/components/shell/command-groups";
import type { MenuDraft } from "@/components/shell/command-options";
import { useCommandMenu } from "@/components/shell/use-command-menu";

const subscribe = () => () => {};

export function CommandMenu({ drafts, sample }: { drafts: MenuDraft[]; sample: boolean }) {
  const { dialog, query, options, current, status, confirming, outcome, open, close, restoreFocus, search, highlight, choose, onKeyDown } =
    useCommandMenu(drafts, sample);
  // The dialog is portalled out of the sidebar, which is hidden on small screens.
  const hydrated = useSyncExternalStore(subscribe, () => true, () => false);
  const mac = useSyncExternalStore(subscribe, () => /Mac|iPhone|iPad/.test(navigator.userAgent), () => false);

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
              onClose={restoreFocus}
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
                  onChange={(event) => search(event.target.value)}
                />
              </div>
              <CommandGroups options={options} current={current} onHighlight={highlight} onChoose={(option) => void choose(option)} />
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
