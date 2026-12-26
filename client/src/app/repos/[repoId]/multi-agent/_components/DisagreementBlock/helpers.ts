import type { AgentColumn, Conflict } from "@devdigest/shared";

/** True when the successfully finished agents did not all give the same verdict. */
export function isConflict(
  group: Pick<Conflict, "takes">,
  columns: readonly Pick<AgentColumn, "run_id" | "status">[],
): boolean {
  const done = new Set(columns.filter((c) => c.status === "done").map((c) => c.run_id));
  return new Set(group.takes.filter((take) => done.has(take.run_id)).map((take) => take.verdict)).size > 1;
}

/** Stable React key: the place, its title and the runs that flagged it. Independent of filtering and order. */
export function groupKey(group: Conflict): string {
  const flaggedBy = group.takes.filter((take) => take.note !== null).map((take) => take.run_id);
  return [group.file, group.line, group.title, ...flaggedBy].join(":");
}
