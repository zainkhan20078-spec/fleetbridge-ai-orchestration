import type { ReactNode } from "react";

/** The name board used on its own: sign in, missing page and failure screens. */
export function NoticeBoard({ children }: { children: ReactNode }) {
  return <div className="name-board w-full max-w-[400px] coachline-left px-7 py-9">{children}</div>;
}
