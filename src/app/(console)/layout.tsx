import type { ReactNode } from "react";
import { CommandMenu } from "@/components/shell/command-menu";
import { Logo } from "@/components/shell/logo";
import { SidebarNav } from "@/components/shell/sidebar-nav";
import { SignOutButton } from "@/components/shell/sign-out-button";
import { BRAND, INTEGRATION_STATUS, SECURITY_CONFIG } from "@/lib/config";
import { countArtifacts, listArtifacts } from "@/lib/drafts/queries";
import { describeDraft } from "@/lib/drafts/summary";
import { getConnectionProblems } from "@/lib/workflows/connections";

export const dynamic = "force-dynamic";

export default async function ConsoleLayout({ children }: { children: ReactNode }) {
  const [{ pendingReview }, waiting, problems] = await Promise.all([
    countArtifacts(),
    listArtifacts({ reviewStatus: "pending", order: "oldest", limit: 50 }),
    getConnectionProblems(),
  ]);
  const drafts = waiting.map((draft) => {
    const { name, purpose } = describeDraft(draft);
    return { id: draft.id, name, purpose };
  });

  return (
    <div className="min-h-screen lg:flex">
      <a
        href="#content"
        className="sr-only z-50 rounded bg-lamp px-4 py-2 font-bold text-ink focus:not-sr-only focus:fixed focus:left-4 focus:top-4"
      >
        Skip to content
      </a>
      <SidebarNav
        logo={<Logo />}
        operator={BRAND.name}
        integrations={INTEGRATION_STATUS}
        pendingReview={pendingReview}
        problems={problems.map((problem) => problem.service)}
        tools={<CommandMenu drafts={drafts} sample={SECURITY_CONFIG.simulatorEnabled} />}
        footer={SECURITY_CONFIG.consolePassword ? <SignOutButton /> : null}
      />
      <main id="content" className="mx-auto w-full min-w-0 max-w-[1320px] flex-1 space-y-6 px-4 py-6 sm:px-8 lg:py-9">
        {children}
      </main>
    </div>
  );
}
