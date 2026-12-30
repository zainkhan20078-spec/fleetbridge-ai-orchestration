import type { z } from "zod";
import { type ClaudeJsonResult, type ClaudeMeta, runClaudeJson } from "@/lib/claude/client";
import { buildSystemPrompt } from "@/lib/claude/system-prompt";
import { loadKnowledgeContext } from "@/lib/knowledge/documents";
import { type Connections, noteClaude } from "@/lib/workflows/connections";

/** What a run has learned so far, kept outside the steps so that a failed run still records it. */
export type Progress = { connections: Connections; meta?: ClaudeMeta };

/** Every workflow asks Claude this way: current knowledge as the system prompt, a template behind it. */
export async function askClaude<T>(
  progress: Progress,
  task: { prompt: string; schema: z.ZodType<T>; fallback: () => T; maxTokens: number },
): Promise<ClaudeJsonResult<T>> {
  const system = buildSystemPrompt(await loadKnowledgeContext());
  const answer = await runClaudeJson<T>({ system, ...task });
  progress.meta = answer.meta;
  noteClaude(progress.connections, answer.meta);
  return answer;
}
