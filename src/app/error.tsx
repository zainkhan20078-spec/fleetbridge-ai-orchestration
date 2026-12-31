"use client";

import { FailureBoard } from "@/components/ui/failure-board";

export default function RootError(props: { error: unknown; retry: () => void }) {
  return (
    <main className="grid min-h-screen place-items-center px-4 py-8">
      <FailureBoard {...props} />
    </main>
  );
}
