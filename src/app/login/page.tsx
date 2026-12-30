import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { LoginForm } from "@/components/shell/login-form";
import { Logo } from "@/components/shell/logo";
import { NoticeBoard } from "@/components/ui/notice-board";
import { SECURITY_CONFIG } from "@/lib/config";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  if (!SECURITY_CONFIG.consolePassword) redirect("/");
  const { next } = await searchParams;

  return (
    <main className="grid min-h-screen place-items-center bg-coach px-4 py-8">
      <NoticeBoard>
        <div className="flex justify-center text-coach">
          <Logo />
        </div>
        <h1 className="mb-5 mt-6 text-2xl font-extrabold">Sign in</h1>
        <LoginForm next={typeof next === "string" ? next : undefined} />
      </NoticeBoard>
    </main>
  );
}
