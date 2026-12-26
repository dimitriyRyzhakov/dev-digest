/** React Query `meta` flags read by the global caches in `providers.tsx`. */

/**
 * Query / mutation meta key: `true` → the global caches do not toast this
 * error, because the component shows the failure inline.
 */
export const SILENT_ERROR_META = "silentError";
