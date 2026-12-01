import { lstatSync, realpathSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

import { z } from "zod";

import { lintPassId } from "./lint-settings.mjs";

const text = z.string().trim().min(1);
const roots = z.array(text).min(1);
const absent = z.never().optional();
const exception = z.strictObject({ owner: text, reason: text, revisit: text });

const formatOptions = z.strictObject({
  config: text.optional(),
  roots: roots.optional(),
  ignorePath: text.optional(),
  disableNestedConfig: z.boolean().optional(),
  threads: z.number().int().positive().optional(),
  baseline: absent,
  exception: absent,
});

const excludedGate = z.strictObject({
  exception,
  baseline: absent,
  config: absent,
  roots: absent,
  ignorePath: absent,
  ignore: absent,
  threshold: absent,
});

const optionalOptions = z.strictObject({
  baseline: text.optional(),
  config: absent,
  roots: absent,
  ignorePath: absent,
  exception: absent,
});

const script = z.string().regex(/^[a-zA-Z0-9:_-]+$/u);

const configModule = z.object({ default: z.unknown() });

const lintPass = formatOptions.extend({
  name: text.optional(),
  typeAware: z.boolean().optional(),
});

const lintPasses = z.strictObject({
  baseline: text.optional(),
  passes: z.array(lintPass).min(1),
});

const lintOnce = lintPass.extend({
  baseline: text.optional(),
});

/** @param {{ baseline?: string, passes?: readonly z.infer<typeof lintPass>[] } & z.infer<typeof lintPass>} lint - One pass or a list. */
const normalizeLint = (lint) => {
  const { baseline, passes, ...pass } = lint;
  const selected = passes ?? [pass];
  const ids = selected.map(lintPassId);

  if (new Set(ids).size !== ids.length) {
    throw new Error("Each lint pass must have a unique ID. Name passes that share a config.");
  }

  return { baseline, passes: selected };
};

const lintSettings = z.union([lintPasses, lintOnce]).transform(normalizeLint);

const configSchema = z.strictObject({
  roots,
  lint: lintSettings,
  format: formatOptions,
  deadcode: z.union([optionalOptions.extend({ config: text.optional() }), excludedGate]),
  duplicates: z.union([
    optionalOptions.extend({
      roots: roots.optional(),
      ignore: z.array(text).default([]),
      threshold: z.number().min(0).max(100).optional(),
    }),
    excludedGate,
  ]),
  architecture: z.union([
    optionalOptions.extend({ config: text.optional(), roots: roots.optional() }),
    excludedGate,
  ]),
  scopes: z.record(script, roots).default({}),
  extensions: z.array(script).default([]),
  changedBase: text.optional(),
});

const explicitLintPass = lintPass.extend({ config: text });

const explicitLintFields = {
  baseline: text.optional(),
  passes: z.array(explicitLintPass).min(1).optional(),
  name: text.optional(),
  config: text.optional(),
  roots: roots.optional(),
  ignorePath: text.optional(),
  disableNestedConfig: z.boolean().optional(),
  threads: z.number().int().positive().optional(),
  typeAware: z.boolean().optional(),
};

const explicitLint = z
  .strictObject(explicitLintFields)
  .superRefine((value, context) => {
    const flat = [
      "name",
      "config",
      "roots",
      "ignorePath",
      "disableNestedConfig",
      "threads",
      "typeAware",
    ];

    const usesFlat = flat.some((key) => value[key] !== undefined);

    if (value.passes !== undefined && usesFlat) {
      context.addIssue({
        code: "custom",
        message: "Use lint.passes or one lint config.",
        path: ["passes"],
      });
    }

    if (value.passes === undefined && value.config === undefined) {
      context.addIssue({
        code: "custom",
        message: "Invalid input: expected string, received undefined",
        path: ["config"],
      });
    }
  })
  .transform((value) => normalizeLint(value));

const explicitConfigSchema = configSchema.extend({
  lint: explicitLint,
  format: formatOptions.extend({ config: text }),
  deadcode: z.union([optionalOptions.extend({ config: text }), excludedGate]),
  architecture: z.union([
    optionalOptions.extend({ config: text, roots: roots.optional() }),
    excludedGate,
  ]),
});

const qualityConfigFile = "code-quality.config.mjs";

const architectureConfigs = [
  ".dependency-cruiser.json",
  ".dependency-cruiser.js",
  ".dependency-cruiser.cjs",
  ".dependency-cruiser.mjs",
  ".dependency-cruiser.ts",
  ".dependency-cruiser.cts",
  ".dependency-cruiser.mts",
];

/** @typedef {z.output<typeof configSchema>} Config */
/** @typedef {Config["lint"]["passes"][number]} LintPass */

/** @type {ReadonlyArray<"lint" | "format" | "deadcode" | "duplicates" | "architecture">} */
export const gateNames = ["lint", "format", "deadcode", "duplicates", "architecture"];

/** @param {string} file - Resolved path. @param {string} parent - Resolved containing directory. */
const within = (file, parent) => {
  const relative = path.relative(parent, file);

  return relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
};

/** @param {string} root - Canonical repository directory. @param {string} input - Relative path. */
export const localPath = (root, input) => {
  const candidate = path.resolve(root, input);

  if (path.isAbsolute(input) || path.win32.isAbsolute(input) || !within(candidate, root)) {
    throw new Error(`Expected a repository-relative path: ${input}`);
  }

  return candidate;
};

/** @param {string} root - Canonical repository directory. @param {string} input - Relative path. @param {string} [kind] - Entry description, allowing directories only for a source root. */
export const verifyPath = (root, input, kind = "source root") => {
  const candidate = localPath(root, input);
  const stat = lstatSync(candidate, { throwIfNoEntry: false });

  if (
    stat === undefined ||
    realpathSync(candidate) !== candidate ||
    (!stat.isFile() && (kind !== "source root" || !stat.isDirectory()))
  ) {
    throw new Error(`Missing or invalid ${kind}: ${input}`);
  }

  const relative = path.relative(root, candidate);

  return relative === "" ? "." : relative;
};

/** @param {string} root - Canonical repository directory. */
export const loadConfig = async (root) => {
  if (lstatSync(path.join(root, qualityConfigFile), { throwIfNoEntry: false }) === undefined) {
    const config = architectureConfigs.find(
      (file) => lstatSync(path.join(root, file), { throwIfNoEntry: false }) !== undefined
    );

    return configSchema.parse({
      roots: ["."],
      lint: {},
      format: {},
      deadcode: {},
      duplicates: {},
      architecture: { config },
    });
  }

  const configPath = verifyPath(root, qualityConfigFile, "quality configuration");
  const url = pathToFileURL(path.join(root, configPath));
  /** @type {unknown} */
  const loaded = await import(url.href);
  const { default: config } = configModule.parse(loaded);

  return explicitConfigSchema.parse(config);
};

/** @param {string} root - Canonical repository directory. @param {string} baseline - Baseline path. */
const verifyBaselineParent = (root, baseline) => {
  const parent = path.dirname(localPath(root, baseline));

  if (realpathSync(parent) !== parent) {
    throw new Error("Baseline parent must be a real directory within the repository.");
  }
};

/** @param {string} root - Repository directory. @param {string} name - Gate name. @param {Exclude<Config[typeof gateNames[number]], Config["lint"]>} gate - Configured gate. */
const verifyGate = (root, name, gate) => {
  for (const source of gate.roots ?? []) {
    verifyPath(root, source);
  }

  for (const file of [gate.config, gate.ignorePath]) {
    if (file !== undefined) {
      verifyPath(root, file, `${name} configuration`);
    }
  }

  if (gate.baseline !== undefined) {
    verifyBaselineParent(root, gate.baseline);
  }
};

/** @param {string} root - Canonical repository directory. @param {Config} config - Quality configuration. */
export const validateConfig = (root, config) => {
  const verifyLint = () => {
    for (const pass of config.lint.passes) {
      for (const source of pass.roots ?? []) {
        verifyPath(root, source);
      }

      for (const file of [pass.config, pass.ignorePath]) {
        if (file !== undefined) {
          verifyPath(root, file, "lint configuration");
        }
      }
    }

    if (config.lint.baseline !== undefined) {
      verifyBaselineParent(root, config.lint.baseline);
    }
  };

  for (const source of config.roots) {
    verifyPath(root, source);
  }

  verifyLint();

  for (const name of gateNames) {
    if (name === "lint") {
      continue;
    }

    verifyGate(root, name, config[name]);
  }
};
