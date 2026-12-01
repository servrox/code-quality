import core = require("./core.cjs");

import createRuntimeConfig = require("./create-runtime-config.cjs");

const config = createRuntimeConfig();

export = {
  options: core.options,
  forbidden: config.forbidden,
};
