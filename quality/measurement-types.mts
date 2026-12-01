import type { Finding } from "../src/baseline-types.mjs";
import type { PassMeasurement } from "./lint-baseline.mjs";

export interface GraphMeasurement {
  checked: number;
  findings: Finding[];
}

export interface Measurement {
  findings: Finding[];
  regressions?: (Finding | string)[];
  checked?: number;
  passes?: PassMeasurement[];
  stdout?: string;
}
