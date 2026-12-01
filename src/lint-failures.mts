export const unclassifiedLintRule = "oxlint(unclassified-diagnostic)";

// Configuration failures and unclassified diagnostics block baselines and fix preflight alike.
const failures = new Map([
  [unclassifiedLintRule, "unclassified Oxlint diagnostics"],
  ["typescript(tsconfig-error)", "Oxlint configuration failures"],
]);

export const lintFailure = (rule: string): string | undefined => failures.get(rule);
