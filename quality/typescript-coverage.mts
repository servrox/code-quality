import { lstatSync } from "node:fs";
import path from "node:path";

import type { Config as QualityConfig } from "./config-types.mjs";
import { lintTypeAware } from "./lint-settings.mjs";
import { typeScriptFiles } from "./typescript-files.mjs";
import { inspectProjects } from "./typescript-projects.mjs";

type Config = Pick<QualityConfig, "roots" | "lint">;

const findTsconfig = (root: string, file: string) => {
  let directory = path.dirname(path.resolve(root, file));
  const stop = path.resolve(root);

  while (true) {
    const candidate = path.join(directory, "tsconfig.json");
    const stat = lstatSync(candidate, { throwIfNoEntry: false });

    if (stat?.isFile() === true) {
      return candidate;
    }

    if (directory === stop || path.dirname(directory) === directory) {
      return null;
    }

    directory = path.dirname(directory);
  }
};

const groupProjects = (root: string, files: string[]) => {
  const projects = new Map<string, string[]>();

  const lines: string[] = [];

  for (const file of files) {
    const tsconfig = findTsconfig(root, file);

    if (tsconfig === null) {
      lines.push(`Type-aware lint includes ${file}, which has no tsconfig.json.`);
      continue;
    }

    const members = projects.get(tsconfig) ?? [];
    members.push(file);
    projects.set(tsconfig, members);
  }

  return { projects, lines };
};

export const typeAwareCoverage = (root: string, config: Config): string[] => {
  if (!lintTypeAware(config)) {
    return [];
  }

  try {
    const { projects, lines } = groupProjects(root, typeScriptFiles(root, config));

    if (projects.size > 0) {
      lines.push(...inspectProjects(root, projects));
    }

    const shown = lines.slice(0, 20);

    if (lines.length > shown.length) {
      shown.push(`and ${lines.length - shown.length} more`);
    }

    return shown;
  } catch (error) {
    return [error instanceof Error ? error.message : String(error)];
  }
};
