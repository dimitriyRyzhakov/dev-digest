import { MAX_ATTACHED_DOCS } from '@devdigest/shared';

/**
 * M5 project context limits (spec NFR-2). Named values, one place.
 */

/** Docs kept per repo scan (sorted by path); the total found is reported too. */
export const MAX_DOCS = MAX_ATTACHED_DOCS;
/** Per-doc cap on the rendered block (heading + body), in tokens (AC-19). */
export const MAX_DOC_TOKENS = 8_000;
/** Cap on the whole Project context block, in tokens (AC-20). */
export const MAX_BLOCK_TOKENS = 16_000;
/** Per-doc file size cap; a bigger blob is skipped as `too_large` (AC-21). */
export const MAX_DOC_BYTES = 64 * 1024;
/** Last line of a doc cut to `MAX_DOC_TOKENS` (AC-19). */
export const TRUNCATION_MARKER = `[truncated: this doc was cut to the ${MAX_DOC_TOKENS}-token limit]`;
/**
 * Max diff chars scanned for changed doc paths (AC-17). The scan is a linear
 * pass over header lines, but the diff is author-controlled, so it is clipped.
 */
export const MAX_DIFF_SCAN_CHARS = 4_000_000;
/** Header lines longer than this are ignored (no real path is this long). */
export const MAX_HEADER_LINE_CHARS = 8_192;
/** Concurrent blob reads during a scan. */
export const SCAN_READ_CONCURRENCY = 8;
