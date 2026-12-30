import { useRouter } from "next/navigation";
import { type KeyboardEvent, useEffect, useMemo, useRef, useState } from "react";
import type { Outcome } from "@/components/actions/call-api";
import { matchingOptions, type MenuDraft, type Option } from "@/components/shell/command-options";

/** The menu's search, selection and keyboard behaviour. Focus goes back to whatever had it. */
export function useCommandMenu(drafts: MenuDraft[], sample: boolean) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const options = useMemo(() => matchingOptions(drafts, sample, query), [drafts, sample, query]);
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

  const search = (value: string) => {
    setQuery(value);
    setIndex(0);
    setConfirming(null);
  };

  const restoreFocus = () => opener.current?.focus();
  const highlight = (option: Option) => setIndex(options.indexOf(option));

  return { dialog, query, options, current, status, confirming, outcome, open, close, restoreFocus, search, highlight, choose, onKeyDown };
}
