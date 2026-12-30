// The Logbook's retest status colours: tinted badges with an inset ring so
// remediation verdicts stay visually distinct from solid severity badges in
// both light and dark mode.

/** Badge classes per canonical retest status. */
export const RETEST_BADGE = {
  Fixed:
    "bg-success-500/15 text-success-800 ring-1 ring-inset ring-success-600/35 dark:bg-success-500/20 dark:text-success-300 dark:ring-success-400/40",
  Partial:
    "bg-amber-500/15 text-amber-900 ring-1 ring-inset ring-amber-600/35 dark:bg-amber-500/20 dark:text-amber-300 dark:ring-amber-400/40",
  Vulnerable:
    "bg-error-500/15 text-error-800 ring-1 ring-inset ring-error-600/35 dark:bg-error-500/20 dark:text-error-300 dark:ring-error-400/40",
};
