import { defaultUrlTransform } from "react-markdown";

const SAFE_PROTOCOLS = /^(https?:|mailto:)/i;
const HTTP_URL = /^https?:\/\//i;

/**
 * Link filter for UNTRUSTED repo docs — same rule as the UI kit's
 * `safeUrlTransform`: relative / anchor links and absolute http(s) / mailto
 * survive; `javascript:`, `data:`, `vbscript:`, `file:` and any other scheme
 * become an empty href.
 */
export function docUrlTransform(url: string): string {
  const cleaned = defaultUrlTransform(url);
  if (!cleaned) return "";
  const hasScheme = /^[a-z][a-z0-9+.-]*:/i.test(cleaned);
  return !hasScheme || SAFE_PROTOCOLS.test(cleaned) ? cleaned : "";
}

/** True only for absolute http(s) URLs — the only images shown as links. */
export function isHttpUrl(url: unknown): url is string {
  return typeof url === "string" && HTTP_URL.test(url);
}
