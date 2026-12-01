import type { loadConfig } from "./config.mjs";

export type Config = Awaited<ReturnType<typeof loadConfig>>;

export type LintPass = Config["lint"]["passes"][number];
