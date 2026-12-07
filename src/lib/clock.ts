/** Current time, isolated so server components stay lint-clean (they render per request). */
export const nowMs = () => Date.now();
