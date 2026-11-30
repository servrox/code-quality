/** @typedef {import("./config.mjs").Config} Config */

/** @param {Config} config - Quality configuration. */
export const lintRoots = (config) => [
  ...new Set(config.lint.passes.flatMap((pass) => pass.roots ?? config.roots)),
];

/** @param {Config} config - Quality configuration. */
export const lintTypeAware = (config) => config.lint.passes.some((pass) => pass.typeAware === true);
