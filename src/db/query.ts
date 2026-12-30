import { type AnyColumn, ilike, or, type SQL } from "drizzle-orm";

export const since24h = (): Date => new Date(Date.now() - 24 * 60 * 60 * 1000);

export const rowLimit = (limit: number | undefined, fallback: number): number =>
  limit !== undefined && Number.isFinite(limit) && limit >= 1 ? Math.min(Math.floor(limit), 500) : fallback;

/** Case-insensitive substring match across columns, with LIKE wildcards taken literally. */
export const search = (q: string | undefined, columns: Array<AnyColumn | SQL>): SQL | undefined => {
  const term = q?.trim();
  if (!term) return undefined;
  const pattern = `%${term.replace(/[\\%_]/g, "\\$&")}%`;
  return or(...columns.map((column) => ilike(column, pattern)));
};

export const scalar = async (query: Promise<Array<{ value: number | string | null }>>): Promise<number> => {
  const [row] = await query;
  const value = row?.value ?? 0;
  return typeof value === "string" ? Number.parseFloat(value) || 0 : value;
};

/** A plain copy that a jsonb column stores exactly. */
export const toJsonRecord = (value: unknown): Record<string, unknown> =>
  JSON.parse(JSON.stringify(value)) as Record<string, unknown>;
