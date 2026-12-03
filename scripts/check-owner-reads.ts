import fs from "node:fs";
import path from "node:path";
import { collectModuleFiles, lineAt, moduleOf, readSource, ROOT, toSnakeCase } from "./lib/module-sources";

type ReferenceEntry = { table: string; reason: string };

type OwnerReadsConfig = {
  /** Views and tables no module writes, so `owner-writes.json` cannot say who owns them. */
  readOwners: Record<string, string>;
  /** Shared catalogs any module may read; only their owner writes them. */
  reference: ReferenceEntry[];
  /** Accepted cross-module reads per file and table. It may only shrink. */
  baseline: Record<string, Record<string, number>>;
};

const WRITES_PATH = path.join(ROOT, "scripts", "owner-writes.json");
const CONFIG_PATH = path.join(ROOT, "scripts", "owner-reads.json");

const PRISMA_READ_RE =
  /\b(?:tx|db|prisma|client|t)\.(\w+)\.(findMany|findFirst|findUnique|findFirstOrThrow|findUniqueOrThrow|count|aggregate|groupBy)\b/g;
// `DELETE FROM` is a write; check-owner-writes covers it.
const SQL_READ_RE = /(?<!\bdelete\s+)\b(?:from|join)\s+fsj\."?(\w+)/gi;

type ReadHit = { file: string; module: string; table: string; owner: string; line: number };

function ownersOf(table: string, writeOwners: Record<string, string[]>, readOwners: Record<string, string>): string[] | undefined {
  return writeOwners[table] ?? (readOwners[table] ? [readOwners[table]] : undefined);
}

function scanCrossReads(config: OwnerReadsConfig, writeOwners: Record<string, string[]>): ReadHit[] {
  const reference = new Set(config.reference.map((entry) => entry.table));
  const hits: ReadHit[] = [];

  for (const rel of collectModuleFiles()) {
    const mod = moduleOf(rel);
    if (!mod) continue;
    const content = readSource(rel);

    const record = (table: string, index: number) => {
      // Unknown names are SQL functions (their own API) or tables nobody owns yet.
      const owners = ownersOf(table, writeOwners, config.readOwners);
      if (!owners || owners.includes(mod) || reference.has(table)) return;
      hits.push({ file: rel, module: mod, table, owner: owners[0], line: lineAt(content, index) });
    };

    for (const match of content.matchAll(PRISMA_READ_RE)) record(toSnakeCase(match[1]), match.index ?? 0);
    for (const match of content.matchAll(SQL_READ_RE)) record(match[1].toLowerCase(), match.index ?? 0);
  }

  return hits;
}

function countByFile(hits: ReadHit[]): Record<string, Record<string, number>> {
  const counts: Record<string, Record<string, number>> = {};
  for (const hit of [...hits].sort((a, b) => a.file.localeCompare(b.file) || a.table.localeCompare(b.table))) {
    counts[hit.file] ??= {};
    counts[hit.file][hit.table] = (counts[hit.file][hit.table] ?? 0) + 1;
  }
  return counts;
}

function dump(hits: ReadHit[]): void {
  const pairs = new Map<string, number>();
  for (const hit of hits) {
    const key = `${hit.module} -> ${hit.owner}`;
    pairs.set(key, (pairs.get(key) ?? 0) + 1);
  }
  for (const [pair, count] of [...pairs.entries()].sort((a, b) => b[1] - a[1])) {
    console.log(`${String(count).padStart(4)}  ${pair}`);
  }
  console.log(`\nTotal cross-module reads: ${hits.length}`);
}

function main(): void {
  const writeOwners = (JSON.parse(fs.readFileSync(WRITES_PATH, "utf8")) as { owners: Record<string, string[]> }).owners;
  const config = JSON.parse(fs.readFileSync(CONFIG_PATH, "utf8")) as OwnerReadsConfig;
  const hits = scanCrossReads(config, writeOwners);

  if (process.argv.includes("--dump")) {
    dump(hits);
    return;
  }

  const current = countByFile(hits);

  if (process.argv.includes("--update")) {
    fs.writeFileSync(CONFIG_PATH, JSON.stringify({ ...config, baseline: current }, null, 2) + "\n");
    console.log(`Owner-reads baseline updated (${hits.length} cross-module reads).`);
    return;
  }

  const errors: string[] = [];
  const accepted = (file: string, table: string) => config.baseline[file]?.[table] ?? 0;

  for (const hit of hits) {
    if (current[hit.file][hit.table] > accepted(hit.file, hit.table)) {
      errors.push(
        `${hit.file}:${hit.line} — module "${hit.module}" reads table "${hit.table}" owned by "${hit.owner}". Ask the owner through its application/en-tx/ instead.`,
      );
    }
  }

  const stale: string[] = [];
  for (const [file, tables] of Object.entries(config.baseline)) {
    for (const [table, count] of Object.entries(tables)) {
      if ((current[file]?.[table] ?? 0) < count) stale.push(`${file} (${table})`);
    }
  }

  if (errors.length > 0) {
    console.error("Owner-reads check failed: new cross-module reads.\n" + [...new Set(errors)].join("\n"));
  }
  if (stale.length > 0) {
    console.error(
      "Owner-reads baseline is stale: these cross-module reads were removed. Lock the improvement with `npx tsx scripts/check-owner-reads.ts --update`.\n" +
        stale.join("\n"),
    );
  }
  if (errors.length > 0 || stale.length > 0) process.exit(1);

  console.log(
    `Owner-reads check passed (${hits.length} accepted cross-module reads, ${config.reference.length} reference tables).`,
  );
}

main();
