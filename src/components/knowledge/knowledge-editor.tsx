"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { callApi, type Outcome } from "@/components/actions/call-api";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { useLeaveWarning } from "@/components/ui/use-leave-warning";

type Document = {
  slug: string;
  name: string;
  description: string;
  xmlContent: string;
  version: number;
  updated: string;
};

type Revision = { version: number; xmlContent: string; replaced: string };

export function KnowledgeEditor({
  document,
  revisions,
  claudeConnected,
}: {
  document: Document;
  revisions: Revision[];
  claudeConnected: boolean;
}) {
  const router = useRouter();
  const [refreshing, startTransition] = useTransition();
  const [text, setText] = useState(document.xmlContent);
  const [saved, setSaved] = useState(document.xmlContent);
  const [saving, setSaving] = useState<"save" | "restore" | null>(null);
  const [outcome, setOutcome] = useState<(Outcome & { from: "save" | "restore" }) | null>(null);
  const [viewing, setViewing] = useState<number | null>(null);
  const [restoring, setRestoring] = useState<Revision | null>(null);

  const dirty = text !== saved;
  const busy = saving !== null || refreshing;
  useLeaveWarning(dirty, "You have unsaved changes to this document. Leave without saving?");

  const write = async (content: string, from: "save" | "restore", success: string) => {
    setSaving(from);
    setOutcome(null);
    const result = await callApi("/api/knowledge", { slug: document.slug, xmlContent: content }, "PUT");
    setSaving(null);
    setOutcome({ ...result, from, text: result.ok ? success : result.text });
    if (!result.ok) return;
    // The server trims what it stores.
    setText(content.trim());
    setSaved(content.trim());
    startTransition(() => router.refresh());
  };

  const result = (from: "save" | "restore") => (
    <p role="status" className={`text-sm font-semibold empty:hidden ${outcome?.ok ? "text-good" : "text-bad"}`}>
      {outcome?.from === from ? outcome.text : null}
    </p>
  );

  return (
    <div className="min-w-0 space-y-6">
      <section aria-labelledby="editor-heading" className="panel space-y-3 p-5">
        <div>
          <h2 id="editor-heading" className="text-lg font-bold">
            {document.name}
          </h2>
          <p className="max-w-[68ch] text-slate">{document.description}</p>
        </div>
        <textarea
          aria-label={`${document.name}, XML`}
          className="field field-code min-h-[420px]"
          spellCheck={false}
          value={text}
          onChange={(event) => {
            setText(event.target.value);
            setOutcome(null);
          }}
        />
        <p className="text-sm text-slate">
          Version {document.version}, saved {document.updated}.{dirty ? " You have unsaved changes." : ""}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className="btn btn-primary"
            disabled={!dirty || busy}
            onClick={() =>
              void write(
                text,
                "save",
                claudeConnected
                  ? "Saved. The next draft uses this text."
                  : "Saved. Claude will use this text once it is connected.",
              )
            }
          >
            {saving === "save" ? "Saving" : "Save new version"}
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            disabled={!dirty || busy}
            onClick={() => {
              setText(saved);
              setOutcome(null);
            }}
          >
            Discard changes
          </button>
        </div>
        {result("save")}
      </section>

      <section aria-labelledby="history-heading" className="panel">
        <h2 id="history-heading" className="border-b border-line px-5 py-3.5 text-lg font-bold">
          Version history
        </h2>
        <div className="px-5 py-1">
          {result("restore")}
          {revisions.length === 0 ? (
            <p className="py-3 text-slate">No earlier versions. Each save keeps the text it replaces.</p>
          ) : (
            <ul className="divide-y divide-line">
              {revisions.map((revision) => (
                <li key={revision.version} className="py-3">
                  <div className="flex flex-wrap items-center gap-3">
                    <p className="min-w-0 flex-1">
                      <span className="font-bold">Version {revision.version}</span>
                      <span className="block text-[13px] text-slate">Replaced {revision.replaced}</span>
                    </p>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      aria-expanded={viewing === revision.version}
                      aria-label={`${viewing === revision.version ? "Hide" : "View"} version ${revision.version}`}
                      onClick={() => setViewing(viewing === revision.version ? null : revision.version)}
                    >
                      {viewing === revision.version ? "Hide" : "View"}
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      aria-label={`Restore version ${revision.version}`}
                      disabled={busy}
                      onClick={() => setRestoring(revision)}
                    >
                      Restore
                    </button>
                  </div>
                  {viewing === revision.version ? (
                    <pre
                      className="code-block mt-3 max-h-[360px] whitespace-pre-wrap"
                      tabIndex={0}
                      aria-label={`Version ${revision.version} text`}
                    >
                      {revision.xmlContent}
                    </pre>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      <ConfirmDialog
        open={restoring !== null}
        title={`Restore version ${restoring?.version}?`}
        body={`Its text is saved as a new version. The current version stays in the history.${dirty ? " Your unsaved changes are lost." : ""}`}
        action="Restore version"
        onClose={() => setRestoring(null)}
        onConfirm={() => {
          if (restoring) void write(restoring.xmlContent, "restore", `Version ${restoring.version} restored.`);
        }}
      />
    </div>
  );
}
