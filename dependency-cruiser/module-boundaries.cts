import { lstatSync } from "node:fs";

import type { IForbiddenRuleType } from "dependency-cruiser" with { "resolution-mode": "import" };

import type { ModuleBoundary } from "./module-boundary-types.cjs";

import path = require("node:path");

import { z } from "zod";

const textSchema = z
  .string()
  .min(1)
  .refine(
    (value) => value.trim() === value && !/\p{Cc}/u.test(value),
    "Must not contain surrounding whitespace or control characters."
  );

const pathSchema = textSchema.refine(
  (value) =>
    !value.includes("\\") &&
    !/^[a-z]:/iu.test(value) &&
    value
      .split("/")
      .every(
        (segment) =>
          segment !== "" && segment !== "." && segment !== ".." && segment.trim() === segment
      ),
  'Must be a normalized relative path using "/", without empty, "." or ".." segments.'
);

const modulesSchema = z.array(
  z.strictObject({
    name: textSchema,
    root: pathSchema,
    entrypoints: z
      .array(pathSchema)
      .min(1)
      .refine(
        (entrypoints) => new Set(entrypoints).size === entrypoints.length,
        "Entrypoints must not contain duplicate paths."
      ),
  })
);

const validateOwnership = (boundary: ModuleBoundary, previous: ModuleBoundary[]) => {
  for (const other of previous) {
    if (boundary.name === other.name) {
      throw new TypeError(`Duplicate module name "${boundary.name}".`);
    }

    if (
      boundary.root === other.root ||
      boundary.root.startsWith(`${other.root}/`) ||
      other.root.startsWith(`${boundary.root}/`)
    ) {
      throw new TypeError(`Module roots must not overlap: "${boundary.root}" and "${other.root}".`);
    }
  }
};

const rejectSymbolicLinks = (baseDir: string, relativePath: string) => {
  let currentPath = baseDir;

  for (const segment of relativePath.split("/")) {
    currentPath = path.join(currentPath, segment);
    const entry = lstatSync(currentPath, { throwIfNoEntry: false });

    if (entry === undefined) {
      return;
    }

    if (entry.isSymbolicLink()) {
      throw new TypeError(
        `Module boundary path "${relativePath}" contains symbolic link "${currentPath}".`
      );
    }
  }
};

const escapeRegex = (value: string) => value.replaceAll(/[.*+?^$(){}|[\]\\]/gu, "\\$&");

const boundaryRule = ({ name, root, entrypoints }: ModuleBoundary): IForbiddenRuleType => {
  const rootPattern = `^${escapeRegex(root)}(?:/|$)`;

  return {
    name: `no-internal-imports/${name}`,
    severity: "error",
    comment:
      "Use public module entrypoints for runtime imports; erased type-only imports are excluded.",
    from: { pathNot: rootPattern },
    to: {
      path: rootPattern,
      pathNot: entrypoints.map((entrypoint) => `^${escapeRegex(`${root}/${entrypoint}`)}$`),
    },
  };
};

export = function createModuleBoundaryRules(
  modules: readonly ModuleBoundary[],
  baseDir: string
): IForbiddenRuleType[] {
  const parsed = modulesSchema.safeParse(modules);

  if (!parsed.success) {
    throw new TypeError(`Invalid module boundaries: ${parsed.error.message}`);
  }

  const validated: ModuleBoundary[] = [];

  for (const boundary of parsed.data) {
    validateOwnership(boundary, validated);
    rejectSymbolicLinks(baseDir, boundary.root);

    for (const entrypoint of boundary.entrypoints) {
      rejectSymbolicLinks(baseDir, `${boundary.root}/${entrypoint}`);
    }

    validated.push(boundary);
  }

  return validated.map(boundaryRule);
};
