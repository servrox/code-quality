import { readFileSync } from "node:fs";
import path from "node:path";

import { z } from "zod";

const stringMap = z.record(z.string(), z.string()).optional();

const consumerManifest = z.looseObject({
  packageManager: z.string().optional(),
  scripts: stringMap,
  dependencies: stringMap,
  devDependencies: stringMap,
  optionalDependencies: stringMap,
});

/** @typedef {z.infer<typeof consumerManifest>} Manifest */

/** @param {string} file - JSON path. @returns {unknown} */
export const readJson = (file) => JSON.parse(readFileSync(file, "utf-8"));

/** @param {string} root - Consumer directory. */
export const readManifest = (root) =>
  consumerManifest.parse(readJson(path.join(root, "package.json")));
