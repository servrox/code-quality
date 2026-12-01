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

export type Manifest = z.infer<typeof consumerManifest>;

export const readJson = (file: string): unknown => JSON.parse(readFileSync(file, "utf-8"));

export const readManifest = (root: string): Manifest =>
  consumerManifest.parse(readJson(path.join(root, "package.json")));
