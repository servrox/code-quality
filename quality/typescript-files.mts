import pkg from "../package.json" with { type: "json" };
import type { Config as QualityConfig } from "./config-types.mjs";
import { discoverLintFiles } from "./lint-discovery.mjs";
import { lintPassTypeAware } from "./lint-settings.mjs";
import { installedTool } from "./process.mjs";

type Config = Pick<QualityConfig, "roots" | "lint">;

export const typeScriptFiles = (root: string, config: Config): string[] => {
  const entry = installedTool("oxlint", pkg.peerDependencies.oxlint);
  const passes = config.lint.passes.filter((pass) => lintPassTypeAware(root, entry, pass));

  const files = passes.flatMap((pass) =>
    discoverLintFiles(root, entry, pass, pass.roots ?? config.roots)
  );

  return [...new Set(files.filter((file) => /\.(?:ts|tsx|mts|cts)$/u.test(file)))];
};
