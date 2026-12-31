export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export const pickString = (record: Record<string, unknown>, keys: string[]): string | undefined => {
  const lookup = new Map<string, unknown>();
  for (const [key, value] of Object.entries(record)) {
    lookup.set(key.toLowerCase().replace(/[^a-z0-9]/g, ""), value);
  }
  for (const key of keys) {
    const value = lookup.get(key.toLowerCase().replace(/[^a-z0-9]/g, ""));
    if (typeof value === "string" && value.trim() !== "") return value.trim();
    if (typeof value === "number" && Number.isFinite(value)) return String(value);
  }
  return undefined;
};

export const pickValue = (record: Record<string, unknown>, keys: string[]): unknown => {
  const lookup = new Map<string, unknown>();
  for (const [key, value] of Object.entries(record)) {
    lookup.set(key.toLowerCase().replace(/[^a-z0-9]/g, ""), value);
  }
  for (const key of keys) {
    const normalized = key.toLowerCase().replace(/[^a-z0-9]/g, "");
    // Zapier sends unmapped fields as "" or null; both mean the value is absent.
    const value = lookup.get(normalized);
    if (value !== undefined && value !== null && value !== "") return value;
  }
  return undefined;
};
