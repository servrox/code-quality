export const unclassifiedLintRule = "oxlint(unclassified-diagnostic)";

// Configuration failures and unclassified diagnostics block baselines and fix preflight alike.
const failures = new Map([
  [unclassifiedLintRule, "unclassified Oxlint diagnostics"],
  ["typescript(tsconfig-error)", "Oxlint configuration failures"],
]);

// Oxc parser/semantic codes use TS(n); type-check findings use typescript(TSn).
export const lintFailure = (rule: string): string | undefined =>
  /^TS\(\d+\)$/u.test(rule) ? "Oxlint parser diagnostics" : failures.get(rule);
