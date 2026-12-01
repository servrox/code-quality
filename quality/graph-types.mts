export interface GraphConfig {
  config?: string;
}

export interface DuplicateConfig {
  ignore: string[];
  artifactIgnore?: string[];
  threshold?: number;
}

export interface DuplicateSelection {
  files: string[];
  baseline?: string;
}

export type DuplicateScan = DuplicateSelection & { capture?: boolean };

export interface DuplicateWorkspace {
  directory: string;
  gate: DuplicateConfig;
}
