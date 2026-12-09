import config from "../config.mjs";
import { isTest, matchesAny } from "../lib/files.mjs";
import { extractImports } from "../lib/imports.mjs";

export function layerOf(relPath) {
  return (
    config.layers.find((layer) =>
      layer.paths.some((prefix) => relPath === prefix || relPath.startsWith(prefix)),
    ) ?? null
  );
}

export function checkArchitecture(file, text, language) {
  if (config.layers.length === 0 || isTest(file)) return [];
  const layer = layerOf(file);
  if (!layer) {
    if (matchesAny(config.unlayered, file)) return [];
    return [`${file}: outside every hexagonal layer — move it under one of ${homesFor(file)}`];
  }
  return extractImports(file, text, language).flatMap((target) => dependencyViolation(file, layer, target));
}

function dependencyViolation(file, layer, target) {
  if (target.kind === "external") {
    const forbidden = layer.forbid.some((pattern) => pattern.test(target.spec));
    return forbidden ? [`${file}: ${layer.name} must not depend on "${target.spec}"`] : [];
  }
  const targetLayer = layerOf(target.path);
  if (!targetLayer || targetLayer === layer || allows(layer, targetLayer)) return [];
  const allowed = layer.may.length > 0 ? layer.may.join(", ") : "nothing outside itself";
  return [
    `${file}: ${layer.name} → ${targetLayer.name} via "${target.spec}" breaks the dependency rule (${layer.name} may use ${allowed})`,
  ];
}

function homesFor(file) {
  const root = file.split("/")[0];
  const sameRoot = config.layers.filter((layer) => layer.paths[0].split("/")[0] === root);
  return (sameRoot.length > 0 ? sameRoot : config.layers).map((layer) => layer.paths[0]).join(", ");
}

function allows(layer, targetLayer) {
  return layer.may.includes("*") || layer.may.includes(targetLayer.name);
}
