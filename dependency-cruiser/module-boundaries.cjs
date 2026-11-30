const { lstatSync } = require("node:fs");
const path = require("node:path");

const { z } = require("zod");

/**
 * @typedef {object} ModuleBoundary
 * @property {string} name - Unique name used in the error rule.
 * @property {string} root - Literal normalized path relative to the analysis baseDir.
 * @property {readonly string[]} entrypoints - Literal normalized paths relative to root.
 */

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

/**
 * @param {ModuleBoundary} boundary - Validated module declaration.
 * @param {ModuleBoundary[]} previous - Earlier declarations in the same configuration.
 */
const validateOwnership = (boundary, previous) => {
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

/**
 * @param {string} baseDir - Absolute analysis root; filesystem ancestors are not checked.
 * @param {string} relativePath - Validated declaration path relative to baseDir.
 */
const rejectSymbolicLinks = (baseDir, relativePath) => {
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

/** @param {string} value - Literal path to embed in a Dependency Cruiser regular expression. */
const escapeRegex = (value) => value.replaceAll(/[.*+?^$(){}|[\]\\]/gu, "\\$&");

/** @param {ModuleBoundary} boundary - Validated module with unambiguous ownership. */
const boundaryRule = ({ name, root, entrypoints }) => {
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

/**
 * @param {unknown} modules - Explicit runtime boundaries; an empty array adds none.
 * @param {string} baseDir - Absolute consumer root for checking declaration path components.
 */
module.exports = function createModuleBoundaryRules(modules, baseDir) {
  const parsed = modulesSchema.safeParse(modules);

  if (!parsed.success) {
    throw new TypeError(`Invalid module boundaries: ${parsed.error.message}`);
  }

  /** @type {ModuleBoundary[]} */
  const validated = [];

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
