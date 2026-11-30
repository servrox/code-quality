import type { IConfiguration } from "dependency-cruiser" with { "resolution-mode": "import" };

/** Source-level module boundaries, including type-only dependencies. Run runtime cycles separately. */
declare function createBoundaryConfig(settings: {
  baseDir?: string;
  modules: readonly {
    name: string;
    path: string;
    entrypoints: readonly string[];
    dependsOn?: readonly string[];
  }[];
}): IConfiguration & {
  forbidden: NonNullable<IConfiguration["forbidden"]>;
  options: NonNullable<IConfiguration["options"]> & { baseDir: string; tsPreCompilationDeps: true };
};

export = createBoundaryConfig;
