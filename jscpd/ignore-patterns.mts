import preset from "./core.json" with { type: "json" };

const requiredIgnores = ["**/node_modules/**", "**/.git/**", "**/.hg/**", "**/.svn/**"];
const artifactIgnores = preset.ignore.filter((pattern) => !requiredIgnores.includes(pattern));

export const duplicateIgnores = ({
  artifactIgnore = artifactIgnores,
  ignore,
}: {
  artifactIgnore?: readonly string[];
  ignore: readonly string[];
}): string[] => [...new Set([...artifactIgnore, ...ignore, ...requiredIgnores])];
