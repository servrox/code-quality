import {
  chmodSync,
  lstatSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { isDeepStrictEqual } from "node:util";

import { z } from "zod";

const provider = "@servrox/code-quality";

export const scripts = Object.freeze({
  "quality:check": "code-quality check",
  "quality:check:changed": "code-quality changed",
  "quality:report": "code-quality report",
  "quality:fix": "code-quality fix",
  "quality:doctor": "code-quality doctor",
});

const stringMap = z.record(z.string(), z.string()).default({});

const manifestFields = z.object({
  dependencies: stringMap,
  devDependencies: stringMap,
  optionalDependencies: stringMap,
  scripts: stringMap,
});

/** @param {Record<string, string>} existing - Existing consumer scripts. @param {string[]} blockers - Conflicting declarations. */
const planScripts = (existing, blockers) =>
  Object.fromEntries(
    Object.entries(scripts).filter(([name, command]) => {
      if (!Object.hasOwn(existing, name)) {
        return true;
      }

      if (existing[name] !== command) {
        blockers.push(
          `package.json defines scripts.${name} as ${JSON.stringify(existing[name])}. Rename or remove that entry before installing ${JSON.stringify(command)}.`
        );
      }

      return false;
    })
  );

/**
 * @param {[string, string]} tool - Provider tool name and selector.
 * @param {z.infer<typeof manifestFields>} fields - Consumer manifest maps.
 * @param {string[]} blockers - Conflicting declarations.
 */
const needsPeer = ([name, selector], fields, blockers) => {
  if (Object.hasOwn(fields.optionalDependencies, name)) {
    blockers.push(`optionalDependencies.${name} must be a required tool.`);
  }

  const { dependencies, devDependencies } = fields;
  const declarations = { dependencies, devDependencies };
  const owners = Object.entries(declarations).filter(([, entries]) => Object.hasOwn(entries, name));

  for (const [owner, entries] of owners) {
    if (entries[name] !== selector) {
      blockers.push(
        `${owner}.${name} is ${JSON.stringify(entries[name])}. This release requires ${JSON.stringify(selector)}.`
      );
    }
  }

  return owners.length === 0;
};

/** @param {Record<string, string>} peers - Provider tool selectors. @param {z.infer<typeof manifestFields>} fields - Consumer manifest maps. @param {string[]} blockers - Conflicting declarations. */
const planDependencies = (peers, fields, blockers) => {
  if (
    Object.hasOwn(fields.dependencies, provider) ||
    Object.hasOwn(fields.optionalDependencies, provider)
  ) {
    blockers.push(`${provider} belongs in devDependencies. Move its existing declaration first.`);
  }

  const changes = Object.fromEntries(
    Object.entries(peers).filter((tool) => needsPeer(tool, fields, blockers))
  );

  if (fields.devDependencies[provider] !== "latest") {
    changes[provider] = "latest";
  }

  return changes;
};

/** @param {string} source - Original package.json. @param {object} manifest - Updated manifest. */
const formatManifest = (source, manifest) => {
  const indent = /\r?\n(?<indent>[ \t]+)"/u.exec(source)?.groups.indent;
  const newline = source.includes("\r\n") ? "\r\n" : "\n";
  const formatted = JSON.stringify(manifest, null, indent).replaceAll("\n", newline);

  return source.endsWith("\n") ? formatted + newline : formatted;
};

/** @param {string} file - Manifest path. */
const regularManifest = (file) => {
  const stat = lstatSync(file);

  if (!stat.isFile()) {
    throw new Error("package.json must be a regular file.");
  }

  return stat;
};

/** @param {string} file - Manifest path. @param {object} original - Previously read manifest. @param {object} updated - Manifest with setup changes. */
const replaceManifest = (file, original, updated) => {
  const stat = regularManifest(file);
  const source = readFileSync(file, "utf-8");

  if (!isDeepStrictEqual(JSON.parse(source), original)) {
    throw new Error("package.json changed while planning setup. Review it and retry.");
  }

  const directory = mkdtempSync(path.join(path.dirname(file), ".quality-setup-"));
  const candidate = path.join(directory, "package.json");

  try {
    writeFileSync(candidate, formatManifest(source, updated));
    chmodSync(candidate, stat.mode);
    const current = regularManifest(file);

    if (
      current.ino !== stat.ino ||
      current.dev !== stat.dev ||
      readFileSync(file, "utf-8") !== source
    ) {
      throw new Error("package.json changed while applying setup. Review it and retry.");
    }

    renameSync(candidate, file);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
};

/**
 * @param {string} root - Consumer root.
 * @param {{apply?: boolean, peerDependencies: Record<string, string>}} options - Setup settings.
 * @param {object} manifest - Previously read root manifest.
 */
export const setup = (root, { apply = false, peerDependencies }, manifest) => {
  const fields = manifestFields.parse(manifest);
  /** @type {string[]} */
  const blockers = [];
  const scriptChanges = planScripts(fields.scripts, blockers);
  const dependencyChanges = planDependencies(peerDependencies, fields, blockers);

  if (blockers.length > 0) {
    throw new Error(
      `Code Quality setup requires resolving these conflicts:\n${blockers.join("\n")}`
    );
  }

  const changed = Object.keys(scriptChanges).length + Object.keys(dependencyChanges).length > 0;

  if (apply && changed) {
    replaceManifest(path.join(root, "package.json"), manifest, {
      ...manifest,
      scripts: { ...fields.scripts, ...scriptChanges },
      devDependencies: { ...fields.devDependencies, ...dependencyChanges },
    });
  }

  return {
    changed,
    applied: apply && changed,
    scripts: scriptChanges,
    devDependencies: dependencyChanges,
  };
};
