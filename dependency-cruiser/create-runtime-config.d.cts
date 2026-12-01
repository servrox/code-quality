import type { IConfiguration } from "dependency-cruiser" with { "resolution-mode": "import" };

/** Runtime import safeguards; erased type-only imports are excluded. */
declare function createRuntimeConfig(settings?: {
  /** Analysis root; module roots are relative to this directory. Defaults to process.cwd(). */
  baseDir?: string;
  /**
   * Optional module boundaries. Names and roots must be unique; roots cannot overlap.
   * Existing root and entrypoint components below baseDir must not be symbolic links,
   * including dangling links; these declarations throw TypeError. Missing paths are allowed.
   */
  modules?: readonly {
    /** Unique name used in the error rule no-internal-imports/<name>. */
    name: string;
    /** Literal normalized repository-relative path using / separators; glob and regex metacharacters are literal. */
    root: string;
    /** Nonempty list of literal normalized module-relative public file paths, including extensions. */
    entrypoints: readonly string[];
  }[];
}): IConfiguration & {
  forbidden: NonNullable<IConfiguration["forbidden"]>;
  options: NonNullable<IConfiguration["options"]> & { baseDir: string };
};

export = createRuntimeConfig;
