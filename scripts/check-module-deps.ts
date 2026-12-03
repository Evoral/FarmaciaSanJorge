import fs from "node:fs";
import path from "node:path";
import { collectModuleFiles, lineAt, moduleOf, readSource, ROOT } from "./lib/module-sources";

type ModuleDepsConfig = {
  /** Modules each module imports from. A new dependency is declared here, so it shows up in review. */
  dependencias: Record<string, string[]>;
  /** Pairs that import each other ("a<->b", sorted). Existing debt; no new pair may be added. */
  ciclosAceptados: string[];
};

const CONFIG_PATH = path.join(ROOT, "scripts", "module-deps.json");

const IMPORT_RE = /(?:\bfrom\s+|\bimport\s*\(\s*|\bimport\s+)["']([^"']+)["']/g;

type ImportHit = { file: string; line: number; from: string; to: string; layer: string };

/** `@/modules/x/layer/...` or a relative path that lands in `modules/x/layer/...`. */
function targetOf(file: string, specifier: string): { module: string; layer: string } | undefined {
  let resolved: string;
  if (specifier.startsWith("@/")) {
    resolved = specifier.slice(2);
  } else if (specifier.startsWith(".")) {
    resolved = path.posix.normalize(path.posix.join(path.posix.dirname(file), specifier));
  } else {
    return undefined;
  }
  const parts = resolved.split("/");
  if (parts[0] !== "modules" || !parts[1]) return undefined;
  return { module: parts[1], layer: parts[2] ?? "" };
}

function scanImports(): ImportHit[] {
  const hits: ImportHit[] = [];
  for (const rel of collectModuleFiles()) {
    const from = moduleOf(rel);
    if (!from) continue;
    const content = readSource(rel);
    for (const match of content.matchAll(IMPORT_RE)) {
      const target = targetOf(rel, match[1]);
      if (!target || target.module === from) continue;
      hits.push({ file: rel, line: lineAt(content, match.index ?? 0), from, to: target.module, layer: target.layer });
    }
  }
  return hits;
}

function dependencyGraph(hits: ImportHit[]): Record<string, string[]> {
  const graph = new Map<string, Set<string>>();
  for (const hit of hits) {
    if (!graph.has(hit.from)) graph.set(hit.from, new Set());
    graph.get(hit.from)!.add(hit.to);
  }
  return Object.fromEntries(
    [...graph.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([mod, deps]) => [mod, [...deps].sort()]),
  );
}

function mutualPairs(graph: Record<string, string[]>): string[] {
  const pairs = new Set<string>();
  for (const [mod, deps] of Object.entries(graph)) {
    for (const dep of deps) {
      if (graph[dep]?.includes(mod)) pairs.add([mod, dep].sort().join("<->"));
    }
  }
  return [...pairs].sort();
}

function main(): void {
  const hits = scanImports();
  const current = dependencyGraph(hits);
  const errors: string[] = [];

  for (const hit of hits.filter((h) => h.layer === "infrastructure")) {
    errors.push(
      `${hit.file}:${hit.line} — imports the infrastructure/ of module "${hit.to}". Go through its application/ (en-tx/ inside a transaction).`,
    );
  }

  if (process.argv.includes("--update")) {
    const previous = fs.existsSync(CONFIG_PATH)
      ? (JSON.parse(fs.readFileSync(CONFIG_PATH, "utf8")) as ModuleDepsConfig)
      : undefined;
    const pairs = mutualPairs(current);
    // The first run accepts today's cycles; later runs only drop the ones that were resolved.
    const ciclosAceptados = previous ? pairs.filter((pair) => previous.ciclosAceptados.includes(pair)) : pairs;
    fs.writeFileSync(CONFIG_PATH, JSON.stringify({ dependencias: current, ciclosAceptados }, null, 2) + "\n");
    console.log(`Module dependencies updated (${Object.keys(current).length} modules, ${ciclosAceptados.length} accepted cycles).`);
    const nuevos = pairs.filter((pair) => !ciclosAceptados.includes(pair));
    if (nuevos.length > 0) console.error(`New cycles were not accepted and will fail the check: ${nuevos.join(", ")}`);
    return;
  }

  const config = JSON.parse(fs.readFileSync(CONFIG_PATH, "utf8")) as ModuleDepsConfig;

  for (const hit of hits) {
    if (!config.dependencias[hit.from]?.includes(hit.to)) {
      errors.push(
        `${hit.file}:${hit.line} — module "${hit.from}" imports module "${hit.to}" without declaring it in scripts/module-deps.json.`,
      );
    }
  }

  for (const [mod, deps] of Object.entries(config.dependencias)) {
    for (const dep of deps) {
      if (!current[mod]?.includes(dep)) {
        errors.push(`scripts/module-deps.json — "${mod}" no longer imports "${dep}"; remove it from "dependencias".`);
      }
    }
  }

  const declaredPairs = mutualPairs(config.dependencias);
  for (const pair of declaredPairs.filter((p) => !config.ciclosAceptados.includes(p))) {
    errors.push(`scripts/module-deps.json — new cycle ${pair}: the two modules import each other. Move the shared piece to one side.`);
  }
  for (const pair of config.ciclosAceptados.filter((p) => !declaredPairs.includes(p))) {
    errors.push(`scripts/module-deps.json — cycle ${pair} was resolved; remove it from "ciclosAceptados".`);
  }

  if (errors.length > 0) {
    console.error("Module-deps check failed:\n" + [...new Set(errors)].join("\n"));
    process.exit(1);
  }

  console.log(
    `Module-deps check passed (${hits.length} cross-module imports, ${Object.keys(config.dependencias).length} modules, ${config.ciclosAceptados.length} accepted cycles).`,
  );
}

main();
