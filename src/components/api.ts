export type ApiResult = {
  ok?: boolean;
  summary?: string;
  message?: string;
  eventRowId?: string | null;
  routed?: string;
  scanned?: number;
  escalated?: number;
  status?: string;
  results?: Array<{ status?: string }>;
};

export type Outcome = { ok: boolean; text: string; payload: ApiResult };

/** Calls a console endpoint and turns every failure mode into a sentence a dispatcher can act on. */
export async function callApi(endpoint: string, body?: unknown, method: "POST" | "PUT" = "POST"): Promise<Outcome> {
  try {
    const response = await fetch(endpoint, {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body ?? {}),
    });
    if (response.status === 401) {
      return { ok: false, text: "Your session ended. Reload the page and sign in again.", payload: {} };
    }
    const payload = (await response.json()) as ApiResult;
    const ok = response.ok && payload.ok !== false;
    const text = payload.summary ?? payload.message ?? (ok ? "Done." : `The request failed (${response.status}).`);
    return { ok, text, payload };
  } catch {
    return { ok: false, text: "No response from the server. Check your connection and try again.", payload: {} };
  }
}
