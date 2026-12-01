import { createRequire } from "node:module";
import path from "node:path";

import { z } from "zod";

import pkg from "../package.json" with { type: "json" };

/** @typedef {typeof import("typescript")} TypeScript */
/** @typedef {{ files: Set<string>, references: string[], broken: boolean }} Project */
/** @typedef {{ ts: TypeScript, root: string, projects: Map<string, Project>, errors: Set<string> }} State */

const require = createRequire(import.meta.url);

const compilerApi = z.object({
  version: z.literal(pkg.dependencies.typescript),
  createProgram: z.function(),
  getParsedCommandLineOfConfigFile: z.function(),
  getConfigFileParsingDiagnostics: z.function(),
  resolveProjectReferencePath: z.function(),
  flattenDiagnosticMessageText: z.function(),
  sys: z.object({ useCaseSensitiveFileNames: z.boolean() }),
});

/** @type {z.ZodType<TypeScript>} */
const compiler = z.custom((value) => compilerApi.safeParse(value).success);

/** Load the package-owned compiler only when selected TypeScript files need project membership. */
const loadTypeScript = () => {
  try {
    return compiler.parse(require("typescript"));
  } catch (error) {
    throw new Error(
      `Could not load ${pkg.name}'s internal TypeScript ${pkg.dependencies.typescript} compiler. Reinstall ${pkg.name}.`,
      { cause: error }
    );
  }
};

/** @param {TypeScript} ts - Installed compiler. @param {string} file - Source path. */
const canonicalPath = (ts, file) => {
  const absolute = path.resolve(file);

  return ts.sys.useCaseSensitiveFileNames ? absolute : absolute.toLowerCase();
};

/** @param {TypeScript} ts - Installed compiler. @param {string} configFile - Absolute config path. */
const parseProject = (ts, configFile) => {
  const parsed = ts.getParsedCommandLineOfConfigFile(
    configFile,
    {},
    {
      ...ts.sys,
      onUnRecoverableConfigFileDiagnostic: (diagnostic) => {
        throw new Error(ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n"));
      },
    }
  );

  if (parsed === undefined) {
    throw new Error(`Could not read ${configFile}.`);
  }

  // Empty projects have no covered files; they are not unrestricted projects.
  const error = ts
    .getConfigFileParsingDiagnostics(parsed)
    .find(({ code }) => code !== 18_002 && code !== 18_003);

  if (error !== undefined) {
    throw new Error(ts.flattenDiagnosticMessageText(error.messageText, "\n"));
  }

  return parsed;
};

/** @param {State} state - Cached projects and diagnostics. @param {string} configFile - Absolute config path. */
const readProject = (state, configFile) => {
  if (state.projects.has(configFile)) {
    return;
  }

  const { ts } = state;
  /** @type {Project} */
  const project = { files: new Set(), references: [], broken: false };
  state.projects.set(configFile, project);

  try {
    const parsed = parseProject(ts, configFile);

    const program = ts.createProgram({
      rootNames: parsed.fileNames,
      options: parsed.options,
      projectReferences: parsed.projectReferences,
    });

    project.files = new Set(
      program.getSourceFiles().map((source) => canonicalPath(ts, source.fileName))
    );

    project.references = (parsed.projectReferences ?? []).map((reference) =>
      ts.resolveProjectReferencePath(reference)
    );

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

/** @param {State} state - Cached projects. @param {string} configFile - Project to traverse. @param {Set<string>} seen - Cycle protection. @returns {Project[]} */
const projectTree = (state, configFile, seen = new Set()) => {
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

/** @param {string} root - Consumer root. @param {Map<string, string[]>} groups - Selected files grouped by nearest config. */
export const inspectProjects = (root, groups) => {
  const ts = loadTypeScript();
  /** @type {State} */
  const state = { ts, root, projects: new Map(), errors: new Set() };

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
      const source = canonicalPath(ts, path.resolve(root, file));

      if (!projects.some((project) => project.files.has(source))) {
        const config = path.relative(root, configFile).split(path.sep).join("/");
        lines.push(`Type-aware lint includes ${file}, which is outside ${config}.`);
      }
    }
  }

  return lines;
};
