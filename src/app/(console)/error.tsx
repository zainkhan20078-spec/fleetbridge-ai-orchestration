"use client";

import { FailureBoard } from "@/components/ui/failure-board";

export default function ConsoleError(props: { error: unknown; retry: () => void }) {
  return (
    <div className="grid min-h-[70vh] place-items-center">
      <FailureBoard {...props} />
    </div>
  );
}
