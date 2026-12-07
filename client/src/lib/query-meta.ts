/** React Query `meta` flags read by the global caches in `providers.tsx`. */

/**
 * Mutation meta key: `true` → the global MutationCache does not toast this
 * mutation's error, because the component shows the failure inline.
 */
export const SILENT_ERROR_META = "silentError";
