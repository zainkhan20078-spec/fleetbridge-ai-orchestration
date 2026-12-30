"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";

const GROUPS = [
  [
    { href: "/", label: "Overview" },
    { href: "/outbox", label: "Drafts" },
    { href: "/operations", label: "Operations" },
  ],
  [
    { href: "/events", label: "Events" },
    { href: "/workflows", label: "Workflows" },
    { href: "/knowledge", label: "Knowledge" },
    { href: "/architecture", label: "Architecture" },
  ],
];

export type IntegrationFlags = {
  anthropic: boolean;
  google: boolean;
  sheets: boolean;
  slackAr: boolean;
  slackDispatch: boolean;
  limoAnywhereSignature: boolean;
};

export function SidebarNav({
  logo,
  operator,
  integrations,
  pendingReview,
  problems = [],
  tools,
  footer,
}: {
  logo: ReactNode;
  operator: string;
  integrations: IntegrationFlags;
  pendingReview: number;
  /** Connections whose last call failed. */
  problems?: string[];
  tools?: ReactNode;
  footer?: ReactNode;
}) {
  const pathname = usePathname();
  // The menu belongs to the page it was opened on, so any navigation closes it.
  const [openOn, setOpenOn] = useState<string | null>(null);
  const open = openOn === pathname;
  const isActive = (href: string): boolean => pathname === href || (href !== "/" && pathname.startsWith(`${href}/`));

  const connections = [
    { label: "Claude", live: integrations.anthropic },
    { label: "Gmail", live: integrations.google },
    { label: "Google Sheets", live: integrations.sheets },
    { label: "Slack", live: integrations.slackAr && integrations.slackDispatch },
    { label: "Signed webhooks", live: integrations.limoAnywhereSignature },
  ];

  return (
    <aside className="coachline bg-coach text-white max-lg:border-r-0 lg:sticky lg:top-0 lg:flex lg:h-screen lg:w-[248px] lg:shrink-0 lg:flex-col">
      <div className="flex items-center justify-between px-5 py-4 lg:block lg:px-6 lg:pb-6 lg:pt-7">
        <Link href="/" className="inline-block rounded" onClick={() => setOpenOn(null)}>
          {logo}
        </Link>
        <button
          type="button"
          className="min-h-10 rounded-md border border-coach-mist/60 px-3 font-bold lg:hidden"
          aria-expanded={open}
          aria-controls="main-menu"
          onClick={() => setOpenOn(open ? null : pathname)}
        >
          {open ? "Close" : "Menu"}
        </button>
        <p className="mt-3 hidden text-sm leading-snug text-coach-mist lg:block">{operator}</p>
      </div>

      <div
        id="main-menu"
        className={`${open ? "flex" : "hidden"} flex-1 flex-col gap-6 overflow-y-auto px-3 pb-5 lg:flex`}
      >
        {tools}
        <nav aria-label="Main" className="space-y-5">
          {GROUPS.map((group) => (
            <ul key={group[0].href} className="space-y-0.5">
              {group.map((link) => (
                <li key={link.href}>
                  <Link
                    href={link.href}
                    className="nav-item"
                    aria-current={isActive(link.href) ? "page" : undefined}
                    onClick={() => setOpenOn(null)}
                  >
                    {link.label}
                    {link.href === "/outbox" && pendingReview > 0 ? (
                      <span className="rounded bg-lamp px-2 text-sm font-extrabold text-ink">
                        {pendingReview}
                        <span className="sr-only"> waiting for approval</span>
                      </span>
                    ) : null}
                  </Link>
                </li>
              ))}
            </ul>
          ))}
        </nav>

        <dl className="mt-auto space-y-1.5 px-3 pt-4 text-sm">
          {connections.map((item) => ({ ...item, broken: problems.some((service) => service.split(",")[0] === item.label) })).map((item) => (
            <div key={item.label} className="flex justify-between gap-3">
              <dt className="text-coach-mist">{item.label}</dt>
              <dd className={item.broken ? "font-bold text-lamp" : item.live ? "font-bold text-white" : "text-coach-mist"}>
                {item.label === "Signed webhooks"
                  ? item.live ? "On" : "Off"
                  : item.broken ? "Problem" : item.live ? "Live" : "Simulated"}
              </dd>
            </div>
          ))}
        </dl>
        {footer}
      </div>
    </aside>
  );
}
