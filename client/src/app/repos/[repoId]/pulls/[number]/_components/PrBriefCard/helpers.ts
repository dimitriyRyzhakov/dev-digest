/** Pure helpers for the PR Brief card (L1, no React). */
import type { PrBrief } from "@devdigest/shared";
import { formatTokensK, formatUsd } from "@/lib/format-cost";

/** First 7 characters of a commit SHA, as GitHub shows it. */
export function shortSha(sha: string): string {
  return sha.slice(0, 7);
}

/** The stored brief was generated for another commit than the PR's current head (AC-34). */
export function isStale(brief: Pick<PrBrief, "head_sha">, headSha: string | null | undefined): boolean {
  return !!headSha && brief.head_sha !== headSha;
}

/** Values for the `meta` line: model, USD cost and in→out tokens (AC-26). */
export function metaValues(brief: Pick<PrBrief, "model" | "cost_usd" | "tokens_in" | "tokens_out">) {
  return {
    model: brief.model,
    cost: formatUsd(brief.cost_usd),
    tokens: formatTokensK(brief.tokens_in, brief.tokens_out),
  };
}

/** The server's stable failure reason (AppError message), or null when there is none. */
export function failureReason(err: unknown): string | null {
  if (err instanceof Error && err.message.trim()) return err.message;
  return null;
}
