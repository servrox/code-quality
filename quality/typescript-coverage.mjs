import { globSync, lstatSync, readFileSync } from "node:fs";
import path from "node:path";

import { z } from "zod";

import { lintTypeAware } from "./lint-settings.mjs";

/** @typedef {import("./config.mjs").Config} Config */

const extensions = "{ts,tsx,mts,cts}";

const ignoredDirectories = new Set(
  readFileSync(new URL("default.ignore", import.meta.url), "utf-8")
    .trim()
    .split(/\r?\n/u)
    .map((entry) => entry.replace(/\/$/u, ""))
);

const tsconfigText = z.object({
  include: z.array(z.string()).optional(),
  exclude: z.array(z.string()).optional(),
});

/** @param {string} line - One tsconfig line. */
const stripLineComment = (line) => {
  let quote = false;
  let kept = "";

  for (let index = 0; index < line.length; index += 1) {
    const current = line[index];

    if (current === '"' && line[index - 1] !== "\\") {
      quote = !quote;
    }

    if (!quote && current === "/" && line[index + 1] === "/") {
      break;
    }

    kept += current;
  }

  return kept;
};

/** @param {string} source - JSON with line comments and trailing commas. */
export const parseJsonc = (source) => {
  const text = source
    .split("\n")
    .map((line) => stripLineComment(line))
    .join("\n")
    .replaceAll(/,(?<trailing>\s*[}\]])/gu, "$<trailing>");

  /** @type {unknown} */
  const parsed = JSON.parse(text);

  return tsconfigText.parse(parsed);
};

/** @param {string} root - Repository directory. @param {string} start - Relative directory. */
const findTsconfig = (root, start) => {
  /** @type {string[]} */
  const found = [];
  let directory = path.resolve(root, start);
  const stop = path.resolve(root);

  while (found.length === 0) {
    const candidate = path.join(directory, "tsconfig.json");
    const stat = lstatSync(candidate, { throwIfNoEntry: false });

    if (stat?.isFile() === true && !stat.isSymbolicLink()) {
      const relative = path.relative(root, candidate);
      found.push(relative === "" ? "tsconfig.json" : relative.split(path.sep).join("/"));
    } else if (directory === stop || path.dirname(directory) === directory) {
      break;
    } else {
      directory = path.dirname(directory);
    }
  }

  return found[0];
};

/** @param {string} directory - tsconfig directory. @param {string} pattern - Glob or directory. */
const matchedFiles = (directory, pattern) => {
  /** @type {Set<string>} */
  const files = new Set();
  const entries = globSync(pattern, { cwd: directory, withFileTypes: true });

  for (const entry of entries) {
    if (entry.isSymbolicLink() || ignoredDirectories.has(entry.name) || !entry.isFile()) {
      continue;
    }

    files.add(
      path
        .relative(directory, path.resolve(directory, entry.parentPath, entry.name))
        .split(path.sep)
        .join("/")
    );
  }

  return files;
};

/** @param {string} directory - tsconfig directory. @param {string[]} globs - Include or exclude patterns. */
const listed = (directory, globs) => {
  /** @type {Set<string>} */
  const files = new Set();

  for (const pattern of globs) {
    const expanded = pattern.includes("*") ? pattern : `${pattern}/**/*.${extensions}`;

    for (const match of matchedFiles(directory, expanded)) {
      files.add(match);
    }

    if (!pattern.includes("*")) {
      files.add(pattern.split(path.sep).join("/").replace(/\/$/u, ""));
    }
  }

  return files;
};

/** @typedef {{ include?: Set<string>, exclude: Set<string>, broken: boolean }} Project */

/** @param {string} root - Repository directory. @param {string} tsconfig - Relative tsconfig. @param {Map<string, Project>} projects - Parsed projects. @param {string[]} lines - Doctor messages. */
const readProject = (root, tsconfig, projects, lines) => {
  const existing = projects.get(tsconfig);

  if (existing !== undefined) {
    return existing;
  }

  /** @type {Project} */
  let project = { exclude: new Set(), broken: true };

  try {
    const parsed = parseJsonc(readFileSync(path.join(root, tsconfig), "utf-8"));
    const include = (parsed.include ?? []).filter((entry) => entry.trim() !== "");
    const exclude = (parsed.exclude ?? []).filter((entry) => entry.trim() !== "");
    const base = path.dirname(path.join(root, tsconfig));
    project = {
      include: include.length === 0 ? undefined : listed(base, include),
      exclude: listed(base, exclude),
      broken: false,
    };
  } catch {
    lines.push(`Type-aware lint could not parse ${tsconfig}.`);
  }

  projects.set(tsconfig, project);

  return project;
};

/** @param {string} root - Repository directory. @param {string} file - Relative source file. @param {{ projects: Map<string, Project>, lines: string[], reported: Set<string> }} state - Report state. */
const reportFile = (root, file, state) => {
  const { projects, lines, reported } = state;

  if (reported.has(file)) {
    return;
  }

  const tsconfig = findTsconfig(root, path.posix.dirname(file.split(path.sep).join("/")));

  if (tsconfig === undefined) {
    reported.add(file);
    lines.push(`Type-aware lint includes ${file}, which has no tsconfig.json.`);

    return;
  }

  const project = readProject(root, tsconfig, projects, lines);

  if (project.broken) {
    return;
  }

  const relative = path
    .relative(path.dirname(path.join(root, tsconfig)), path.join(root, file))
    .split(path.sep)
    .join("/");

  /** @param {Set<string>} entries - Include or exclude matches. */
  const covered = (entries) =>
    entries.has(relative) ||
    [...entries].some((entry) => relative === entry || relative.startsWith(`${entry}/`));

  const excluded = covered(project.exclude);
  const included = project.include === undefined || covered(project.include);

  if (!included || excluded) {
    reported.add(file);
    lines.push(`Type-aware lint includes ${file}, which is outside ${tsconfig}.`);
  }
};

/** @param {string} root - Repository directory. @param {Config} config - Quality configuration. */
export const typeAwareCoverage = (root, config) => {
  if (!lintTypeAware(config)) {
    return [];
  }

  /** @type {string[]} */
  const lines = [];
  /** @type {Set<string>} */
  const reported = new Set();
  /** @type {Map<string, Project>} */
  const projects = new Map();
  const passes = config.lint.passes.filter((pass) => pass.typeAware === true);

  for (const source of passes.flatMap((pass) => pass.roots ?? config.roots)) {
    const directory = path.resolve(root, source);
    const stat = lstatSync(directory, { throwIfNoEntry: false });

    if (stat === undefined || stat.isSymbolicLink()) {
      continue;
    }

    const files = stat.isFile()
      ? [source.split(path.sep).join("/")]
      : [...matchedFiles(directory, `**/*.${extensions}`)].map((file) =>
          (source === "." ? file : path.join(source, file)).split(path.sep).join("/")
        );

    for (const file of files) {
      reportFile(root, file, { projects, lines, reported });
    }
  }

  const shown = lines.slice(0, 20);

  if (lines.length > shown.length) {
    shown.push(`and ${lines.length - shown.length} more`);
  }

  return shown;
};
