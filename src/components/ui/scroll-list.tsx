"use client";

import { type ReactNode, useEffect, useRef } from "react";

/** A list that scrolls itself, not the page, until its current row is in view. */
export function ScrollList({ current, className, children }: { current?: string; className: string; children: ReactNode }) {
  const ref = useRef<HTMLUListElement>(null);

  useEffect(() => {
    const list = ref.current;
    const row = list?.querySelector('[aria-current="true"]');
    if (!list || !row) return;
    const box = list.getBoundingClientRect();
    const target = row.getBoundingClientRect();
    if (target.top < box.top || target.bottom > box.bottom) {
      list.scrollTop += target.top - box.top - (box.height - target.height) / 2;
    }
  }, [current]);

  return (
    <ul ref={ref} className={className}>
      {children}
    </ul>
  );
}
