import { readdirSync } from "node:fs";

import path = require("node:path");

export = function boundaryPackageDirectories(baseDir: string, roots: string[]): Set<string> {
  const directories = new Set<string>();

  for (const root of roots) {
    let directory = root;

    while (!directories.has(directory)) {
      directories.add(directory);

      if (directory === baseDir) {
        break;
      }

      directory = path.dirname(directory);
    }
  }

  // Walk real directories so hidden source packages are included without following installation links.
  const descendants = [...roots];

  for (const directory of descendants) {
    directories.add(directory);

    const children = readdirSync(directory, { withFileTypes: true }).filter(
      (entry) => entry.isDirectory() && !["node_modules", ".git"].includes(entry.name)
    );

    descendants.push(...children.map(({ name }) => path.join(directory, name)));
  }

  return directories;
};
