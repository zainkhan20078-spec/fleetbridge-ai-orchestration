import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { InvoicesPanel } from "@/components/operations/invoices-panel";

vi.mock("next/navigation", () => ({ useRouter: () => ({}) }));

it("leaves the days of a paid invoice blank to the eye and says so to a screen reader", () => {
  const invoice = {
    id: "1",
    externalId: "e",
    invoiceNumber: "INV-1",
    corporateName: "Acme",
    billingContactEmail: "ap@acme.example",
    balanceDue: "10.00",
    daysPastDue: 47,
    dueDate: null,
    status: "resolved",
    lastEventAt: new Date(),
    createdAt: new Date(),
    canRedraft: false,
  };
  const html = renderToStaticMarkup(createElement(InvoicesPanel, { invoices: [invoice] }));
  const cell = html.match(/<td[^>]*data-label="Days overdue"[^>]*>(.*?)<\/td>/)![1];
  expect(cell).toBe('<span class="sr-only">None, paid</span>');
});
