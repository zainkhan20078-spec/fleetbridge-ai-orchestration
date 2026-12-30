import { APP } from "@/lib/config";

/** The mark is an L drawn as a coachline: one thick stripe, one thin. */
export function LogoMark({ className = "h-9 w-9" }: { className?: string }) {
  return (
    <svg viewBox="0 0 40 40" className={className} aria-hidden="true">
      <path d="M8 4v28h28" fill="none" stroke="currentColor" strokeWidth="6" />
      <path d="M17 4v19h19" fill="none" stroke="var(--color-lamp)" strokeWidth="2.5" />
    </svg>
  );
}

export function Logo() {
  return (
    <span className="flex items-center gap-3">
      <LogoMark className="h-8 w-8" />
      <span className="text-[22px] font-extrabold leading-none tracking-[-0.02em]">{APP.name}</span>
    </span>
  );
}
