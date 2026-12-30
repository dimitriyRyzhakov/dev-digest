import { parseDocument } from "yaml";
import type { CiExportInputBody, CiTrigger } from "@devdigest/shared";

export type PostAs = NonNullable<CiExportInputBody["post_as"]>;

/** Values chosen on the Configure step. */
export interface CiConfig {
  triggers: CiTrigger[];
  post_as: PostAs;
}

export type InstallChoice = "open_pr" | "zip";

/** First syntax error of the YAML text, or `null` when it parses. */
export function yamlError(text: string): string | null {
  return parseDocument(text).errors[0]?.message ?? null;
}

/** Repositories to choose from: the imported ones, optionally limited to `only`. */
export function repoOptions(imported: string[], only?: string[]): string[] {
  return only ? imported.filter((r) => only.includes(r)) : imported;
}

export function base64ToBytes(base64: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
}
