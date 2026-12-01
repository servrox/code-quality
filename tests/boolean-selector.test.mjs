import assert from "node:assert/strict";
import test from "node:test";

import { lintFixture } from "./helpers.mjs";

const rule = "modularity(no-boolean-selector)";
/** @param {string} source - Public function under test. */
const findings = (source) => lintFixture(source).filter((finding) => finding.rule === rule);

void test("a public boolean parameter cannot exist only to select between actions", () => {
  for (const source of [
    "export function save(draft: boolean) { if (draft) { preview(); } else { persist(); } }",
    "export function save(draft: boolean) { return draft ? preview() : persist(); }",
    "export const save = (draft: boolean) => draft ? preview() : persist();",
    "const save = (draft = false) => draft ? preview() : persist(); export { save };",
    "export default (draft: boolean) => !draft ? persist() : preview();",
    "export const save = (draft: boolean) => draft === true ? preview() : persist();",
    "export const save = (draft: boolean) => false !== draft ? preview() : persist();",
    "export default { save(draft: boolean) { return draft ? preview() : persist(); } };",
    "module.exports = (draft = false) => draft ? preview() : persist();",
  ]) {
    assert.equal(findings(source).length, 1, source);
  }
});

void test("boolean data, value transformations and private helpers stay valid", () => {
  for (const source of [
    "export const label = (enabled: boolean) => enabled ? 'Yes' : 'No';",
    "export const setEnabled = (enabled: boolean) => store({ enabled });",
    "export function setEnabled(enabled: boolean) { if (enabled) { save(enabled); } else { clear(enabled); } }",
    "export function save(draft: boolean) { validate(); return draft ? preview() : persist(); }",
    "export const save = (draft) => draft ? preview() : persist();",
    "export const save = (draft: string) => draft ? preview() : persist();",
    "export const save = ({ draft }: { draft: boolean }) => draft ? preview() : persist();",
    "export const save = (draft: boolean) => draft ? preview() : null;",
    "export function save(draft: boolean) { if (draft) { throw new Error('invalid'); } else { persist(); } }",
    "const save = (draft: boolean) => draft ? preview() : persist(); use(save);",
    "export function create() { return (draft: boolean) => draft ? preview() : persist(); }",
  ]) {
    assert.equal(findings(source).length, 0, source);
  }
});

void test("selector checks use the exported function's own parameter and complete decision", () => {
  for (const source of [
    "const globalFlag = true; export const save = (draft: boolean) => globalFlag ? preview() : persist();",
    "export const save = (draft: boolean) => draft && ready ? preview() : persist();",
    "export function save(draft: boolean) { if (draft) persist(); }",
    "export function save(draft: boolean) { if (draft) { preview(); return; } persist(); }",
  ]) {
    assert.equal(findings(source).length, 0, source);
  }
});
