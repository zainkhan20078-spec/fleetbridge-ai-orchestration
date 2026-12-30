import type { Metadata } from "next";
import type { ReactNode } from "react";
import { APP } from "@/lib/config";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: APP.name, template: `%s | ${APP.name}` },
  description: "Turns chauffeur bookings, overdue invoices and shift reports into priced drafts for a person to approve.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
