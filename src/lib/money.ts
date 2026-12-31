
export const formatUsd = (value: number | string | null | undefined): string => {
  if (value === null || value === undefined || value === "") return "Not set";
  const numeric = typeof value === "string" ? Number.parseFloat(value) : value;
  return Number.isFinite(numeric)
    ? numeric.toLocaleString("en-US", { style: "currency", currency: "USD" })
    : "Not set";
};

export const roundCents = (value: number): number => Math.round(value * 100) / 100;
