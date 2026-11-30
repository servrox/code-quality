import createBoundaryConfig = require("@servrox/code-quality/dependency-cruiser/create-boundary-config");
import type { IConfiguration } from "dependency-cruiser";

const modules = [
  { name: "orders", path: "src/orders", entrypoints: ["api.ts"], dependsOn: [] },
] as const;

const sourceGraph = createBoundaryConfig({ modules });
const nativeGraph: IConfiguration = sourceGraph;
const baseDir: string = sourceGraph.options.baseDir;
const includesTypes: true = sourceGraph.options.tsPreCompilationDeps;

// @ts-expect-error Modules need an explicit list of public entrypoints.
createBoundaryConfig({ modules: [{ name: "orders", path: "src/orders" }] });
// @ts-expect-error Dependency names are strings, not native regex objects.
createBoundaryConfig({ modules: [{ ...modules[0], dependsOn: [/orders/] }] });

void [nativeGraph, baseDir, includesTypes];
