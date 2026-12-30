"use client";

import { useEffect } from "react";
import { NoticeBoard } from "@/components/ui/notice-board";

export function FailureBoard({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <NoticeBoard>
      <h1 className="text-2xl font-extrabold">This page could not load</h1>
      <p className="mt-2 text-slate">The console could not read its data. Try again in a moment.</p>
      <button type="button" className="btn btn-primary mt-6" onClick={() => retry()}>
        Try again
      </button>
    </NoticeBoard>
  );
}
