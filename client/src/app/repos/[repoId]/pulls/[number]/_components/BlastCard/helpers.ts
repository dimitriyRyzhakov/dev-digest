/* BlastCard helpers — pure (L1): header stats and the "changed symbols without
   callers" line, computed from the GET /pulls/:id/blast response. */
import type { BlastRadius } from "@/lib/types";

export interface BlastStats {
  symbols: number;
  callers: number;
  endpoints: number;
  crons: number;
}

/** Header counts: changed symbols, total caller rows, unique endpoints, unique crons. */
export function blastStats(blast: BlastRadius): BlastStats {
  const endpoints = new Set<string>();
  const crons = new Set<string>();
  let callers = 0;
  for (const d of blast.downstream) {
    callers += d.callers.length;
    for (const e of d.endpoints_affected) endpoints.add(e);
    for (const c of d.crons_affected) crons.add(c);
  }
  return {
    symbols: blast.changed_symbols.length,
    callers,
    endpoints: endpoints.size,
    crons: crons.size,
  };
}

/** Unique names of changed symbols that no downstream group (with callers) covers, in input order. */
export function symbolsWithoutCallers(blast: BlastRadius): string[] {
  const called = new Set(blast.downstream.filter((d) => d.callers.length > 0).map((d) => d.symbol));
  const out: string[] = [];
  for (const s of blast.changed_symbols) {
    if (!called.has(s.name) && !out.includes(s.name)) out.push(s.name);
  }
  return out;
}
