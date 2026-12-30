import type { Metadata } from "next";
import Link from "next/link";
import { NoticeBoard } from "@/components/ui/notice-board";

export const metadata: Metadata = { title: "Page not found" };

export default function NotFound() {
  return (
    <main className="grid min-h-screen place-items-center px-4 py-8">
      <NoticeBoard>
        <h1 className="text-2xl font-extrabold">Page not found</h1>
        <p className="mt-2 text-slate">There is nothing at this address.</p>
        <Link href="/" className="btn btn-primary mt-6">
          Go to Overview
        </Link>
      </NoticeBoard>
    </main>
  );
}
