import { realpathSync, statSync } from "node:fs";
import path from "node:path";

import { loadTypeScript, readTypeScriptProject } from "./native-typescript.mjs";

interface Project {
  files: Set<string>;
  references: string[];
  broken: boolean;
}

interface State {
  entry: string;
  root: string;
  projects: Map<string, Project>;
  errors: Set<string>;
}

const canonicalPath = (file: string) => {
  const absolute = realpathSync(file);

  return process.platform === "win32" ? absolute.toLowerCase() : absolute;
};

const referenceConfig = (reference: string) =>
  statSync(reference, { throwIfNoEntry: false })?.isDirectory() === true
    ? path.join(reference, "tsconfig.json")
    : reference;

const readProject = (state: State, configFile: string) => {
  if (state.projects.has(configFile)) {
    return;
  }

  const project: Project = { files: new Set(), references: [], broken: false };
  state.projects.set(configFile, project);

  try {
    const parsed = readTypeScriptProject(state.entry, configFile);
    project.files = new Set(parsed.files.map((file) => canonicalPath(file)));
    project.references = parsed.references.map((reference) => referenceConfig(reference));

    for (const reference of project.references) {
      readProject(state, reference);
    }
  } catch (error) {
    project.broken = true;
    const file = path.relative(state.root, configFile).split(path.sep).join("/");
    const detail = error instanceof Error ? error.message : String(error);
    state.errors.add(`Type-aware lint could not parse ${file}: ${detail}`);
  }
};

const projectTree = (state: State, configFile: string, seen = new Set<string>()): Project[] => {
  const project = state.projects.get(configFile);

  if (project === undefined || seen.has(configFile)) {
    return [];
  }

  seen.add(configFile);

  return [
    project,
    ...project.references.flatMap((reference) => projectTree(state, reference, seen)),
  ];
};

export const inspectProjects = (root: string, groups: Map<string, string[]>): string[] => {
  const entry = loadTypeScript();

  const state: State = { entry, root, projects: new Map(), errors: new Set() };

  for (const configFile of groups.keys()) {
    readProject(state, configFile);
  }

  const lines = [...state.errors];

  for (const [configFile, files] of groups) {
    const projects = projectTree(state, configFile);

    if (projects.some((project) => project.broken)) {
      continue;
    }

    for (const file of files) {
      const source = canonicalPath(path.resolve(root, file));

      if (!projects.some((project) => project.files.has(source))) {
        const config = path.relative(root, configFile).split(path.sep).join("/");
        lines.push(`Type-aware lint includes ${file}, which is outside ${config}.`);
      }
    }
  }

  return lines;
};
