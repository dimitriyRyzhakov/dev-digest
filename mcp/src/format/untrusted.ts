/**
 * Text hygiene for anything that came from PR / repo content (finding titles,
 * rationales, suggestions, convention rules and snippets, run errors) before
 * it reaches the MCP client's model.
 *
 * Order matters (ReDoS, see server/INSIGHTS.md 2026-11-28): ALWAYS `clip` with
 * plain string ops first, then run the (linear) regexes on the short string.
 */

const ELLIPSIS = '…';

/** Hard cap applied before any regex, even when the caller asks for a longer clip. */
export const PRE_CLIP_CHARS = 4_000;

/** Cut to at most `max` UTF-16 units (ellipsis included), never splitting a surrogate pair. No regex. */
export function clip(text: string, max: number): string {
  if (max <= 0) return '';
  if (text.length <= max) return text;
  let end = max - ELLIPSIS.length;
  if (end <= 0) return ELLIPSIS.slice(0, max);
  const last = text.charCodeAt(end - 1);
  if (last >= 0xd800 && last <= 0xdbff) end -= 1; // don't leave half a surrogate pair
  return text.slice(0, end) + ELLIPSIS;
}

// CSI / OSC escape sequences (colors, cursor moves, hyperlinks). Disjoint
// character classes → linear time.
const ANSI_CSI_RE = /\u001b\[[0-?]*[ -/]*[@-~]/g;
const ANSI_OSC_RE = /\u001b\][^\u0007\u001b]{0,1024}(?:\u0007|\u001b\\)/g;
// C0 controls except \t and \n, DEL, C1 controls, the line/paragraph
// separators U+2028/U+2029, and every format character (\p{Cf}): bidi
// overrides/isolates (Trojan Source), zero-width chars, soft hyphen, BOM,
// LRM/RLM, U+061C, tag chars U+E0000–E007F. Invisible chars inside `</untrusted>`
// would otherwise slip past `neutralize`.
const CONTROL_RE = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\p{Zl}\p{Zp}\p{Cf}]/gu;
// Unpaired UTF-16 surrogates (no `u` flag: it must see code units).
const LONE_SURROGATE_RE = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g;

/**
 * Remove ANSI escapes, control / format characters and lone surrogates; keeps
 * \n and \t. Call on clipped text. Does not normalize (see `safeText`), so
 * already-safe text keeps its exact length.
 */
export function stripControl(text: string): string {
  return text
    .replace(ANSI_CSI_RE, '')
    .replace(ANSI_OSC_RE, '')
    .replace(CONTROL_RE, '')
    .replace(LONE_SURROGATE_RE, '�');
}

/** Collapse all whitespace (incl. newlines) to single spaces. Call on clipped text. */
export function oneLine(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

/**
 * Neutralize any opening or closing `untrusted` delimiter (case/whitespace
 * insensitive), so content can't end our wrapper early. Same rule as
 * reviewer-core/src/prompt.ts#wrapUntrusted (copied: importing reviewer-core
 * would pull the openai SDK). Only ever run on clipped text.
 */
export function neutralize(text: string): string {
  return text.replace(/<(\s*\/?\s*untrusted)/gi, '<\\$1');
}

export interface SafeTextOptions {
  /** Collapse newlines/whitespace into one line (titles, list entries). */
  oneLine?: boolean;
}

/**
 * The one entry point for untrusted fields: pre-clip → NFKC + strip controls /
 * format chars → (one-line) → neutralize delimiters → final clip to `max`.
 */
export function safeText(raw: string | null | undefined, max: number, opts: SafeTextOptions = {}): string {
  if (!raw) return '';
  let text = clip(raw, Math.min(PRE_CLIP_CHARS, Math.max(max * 2, max + 64)));
  // NFKC before neutralize: fullwidth / compatibility forms (`＜／untrusted＞`) become ASCII.
  text = stripControl(text.normalize('NFKC'));
  text = opts.oneLine ? oneLine(text) : text.trim();
  return clip(neutralize(text), max);
}

const LABEL_RE = /^[a-z0-9-]{1,40}$/;

/**
 * Wrap already-sanitized lines in an `<untrusted source="…">` block. The body
 * is stripped and neutralized again as defense in depth (callers pass clipped
 * fields only, so the regexes stay on bounded input).
 */
export function wrapUntrusted(label: string, content: string): string {
  if (!LABEL_RE.test(label)) throw new Error(`invalid untrusted label: ${label.slice(0, 40)}`);
  return `<untrusted source="${label}">\n${neutralize(stripControl(content))}\n</untrusted>`;
}

/** Extra characters `wrapUntrusted` adds around the body (for budget math). */
export function wrapperOverhead(label: string): number {
  return `<untrusted source="${label}">\n`.length + '\n</untrusted>'.length;
}
