/** Valid answers built from what the app's prompts ask for. */
import { type Reply, textReply } from "./replies";

const unescapeXml = (value: string): string =>
  value.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");

const tag = (prompt: string, name: string): string =>
  unescapeXml(prompt.match(new RegExp(`<${name}(?: [^>]*)?>([^<]*)</${name}>`))?.[1] ?? "");

export const quoteAnswer = (prompt: string): object => {
  const lines = [...prompt.matchAll(/<line label="([^"]*)" amount="([^"]*)"/g)].map(
    ([, label, amount]) => `${unescapeXml(label)}: $${amount}`,
  );
  const total = prompt.match(/<total currency="USD">([^<]*)<\/total>/)?.[1];
  const flight = tag(prompt, "flight_number");
  const required = [...prompt.matchAll(/include exactly: "([^"]*)"/gi)].map((match) => match[1]);
  const vehicle = prompt.match(/For the vehicle write exactly "([^"]*)"/)?.[1] ?? `Vehicle: ${tag(prompt, "vehicle_class")}`;
  return {
    subject: prompt.match(/The subject is exactly: (.*)/)?.[1].trim(),
    body: [
      `Dear ${tag(prompt, "passenger_name")},`,
      prompt.match(/Include these words exactly, in the opening paragraph: "([^"]*)"/)?.[1],
      [
        tag(prompt, "pickup_datetime"),
        `Pickup: ${tag(prompt, "pickup")}`,
        `Destination: ${tag(prompt, "dropoff")}`,
        vehicle,
        `Passengers: ${tag(prompt, "passengers")}`,
        ...(flight && flight !== "not provided" ? [`Flight: ${flight}`] : []),
      ].join("\n"),
      ...(total ? [[...lines, `Total: ${total}`].join("\n")] : []),
      ...required,
      "Respectfully,\nReservations",
    ].join("\n\n"),
    internal_note: "Sandbox answer built from the request.",
    risk_flags: [],
  };
};

const reminderAnswer = (prompt: string): object => {
  const company = tag(prompt, "corporate_name");
  const invoice = tag(prompt, "invoice_number");
  const balance = tag(prompt, "balance_due");
  const days = Number(tag(prompt, "days_past_due"));
  const payment = prompt.match(/Include this line exactly, on its own: ([\s\S]*?)\n\s*Never invent/)?.[1];
  return {
    subject: `Outstanding Balance: Invoice ${invoice}`,
    body: [
      `Dear Accounts Payable, ${company},`,
      `We value working with ${company}.`,
      `Invoice ${invoice} for ${balance} is ${days} days past due.`,
      "Kindly arrange remittance and advise us of the date.",
      payment,
      "Respectfully,\nAccounts Receivable",
    ].join("\n\n"),
    escalation_level: days <= 45 ? "courtesy" : days <= 75 ? "firm" : "final",
    recommended_actions: ["Confirm the invoice was received"],
    internal_note: "Sandbox answer built from the request.",
  };
};

const auditAnswer = (prompt: string): object => {
  const figure = (name: string) => Number(tag(prompt, name) || 0);
  const incidents = [...prompt.matchAll(/<shift driver="([^"]*)"[^>]*>([^<]*)<\/shift>/g)].filter(
    ([, , flags]) => flags !== "no incident flags",
  );
  return {
    tone: { score: 4.5, grade: "Good", rationale: "Sandbox answer: message wording was not reviewed." },
    response_time: {
      grade: "4 stars",
      average_seconds: figure("average_response_seconds"),
      rationale: "Taken from the computed average response time.",
    },
    anomalies: incidents.slice(0, 12).map(([, driver, flags]) => ({
      severity: "elevated",
      category: "Chauffeur incident",
      detail: `${unescapeXml(driver)}: ${unescapeXml(flags)}`,
      recommended_action: "Confirm the incident report is filed.",
    })),
    kpis: {
      total_trips: figure("total_trips"),
      revenue_estimate: figure("revenue_estimate"),
      inquiries: figure("inquiries"),
      drafts_created: figure("drafts_created"),
    },
    executive_summary: "Sandbox audit built from the computed figures. No model read the messages in this window.",
    recommendations: [],
    overall_score: 4.5,
  };
};

/** The smallest value that satisfies a schema, for requests none of the above recognizes. */
const fromSchema = (schema: unknown): unknown => {
  const node = (schema ?? {}) as { type?: string; properties?: Record<string, unknown>; enum?: unknown[] };
  if (node.enum) return node.enum[0];
  if (node.type === "object") {
    return Object.fromEntries(Object.entries(node.properties ?? {}).map(([key, value]) => [key, fromSchema(value)]));
  }
  if (node.type === "array") return [];
  if (node.type === "number" || node.type === "integer") return 1;
  if (node.type === "boolean") return true;
  return "Sandbox answer built from the request.";
};

export const builtAnswer: Reply = (response, request) => {
  const prompt = request.messages.at(-1)!.content;
  const answer = prompt.includes("<trip>")
    ? quoteAnswer(prompt)
    : prompt.includes("<receivable>")
      ? reminderAnswer(prompt)
      : prompt.includes("<computed_kpis")
        ? auditAnswer(prompt)
        : fromSchema(request.output_config?.format?.schema);
  textReply(JSON.stringify(answer))(response, request);
};
