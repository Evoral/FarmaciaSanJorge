import fs from "node:fs";
import path from "node:path";

type AllowlistEntry = {
  file: string;
  table: string;
  reason: string;
};

type OwnerWritesConfig = {
  owners: Record<string, string[]>;
  allowlist: AllowlistEntry[];
};

const ROOT = process.cwd();
const MODULES_DIR = path.join(ROOT, "modules");
const CONFIG_PATH = path.join(ROOT, "scripts", "owner-writes.json");

const PRISMA_WRITE_RE =
  /\b(?:tx|db|prisma|client|t)\.(\w+)\.(create|createMany|createManyAndReturn|update|updateMany|upsert|delete|deleteMany)\b/g;
const SQL_WRITE_RE =
  /\b(insert\s+into|update|delete\s+from)\s+fsj\."?(\w+)/gi;

function toSnakeCase(name: string): string {
  return name
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1_$2")
    .toLowerCase();
}

function isTestFile(relPath: string): boolean {
  const parts = relPath.split("/");
  if (parts.includes("__tests__")) return true;
  return /\.(test|spec)\.(ts|tsx)$/.test(relPath);
}

function collectModuleFiles(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectModuleFiles(full, out);
    } else if (/\.(ts|tsx)$/.test(entry.name)) {
      const rel = path.relative(ROOT, full).replace(/\\/g, "/");
      if (!isTestFile(rel)) {
        out.push(rel);
      }
    }
  }
  return out;
}

type WriteHit = {
  file: string;
  module: string;
  table: string;
  line: number;
};

function scanWrites(files: string[]): WriteHit[] {
  const hits: WriteHit[] = [];

  for (const rel of files) {
    const mod = rel.split("/")[1];
    if (!mod) continue;

    const content = fs.readFileSync(path.join(ROOT, rel), "utf8");
    const lineAt = (idx: number) =>
      content.slice(0, idx).split(/\r?\n/).length;

    PRISMA_WRITE_RE.lastIndex = 0;
    for (const match of content.matchAll(PRISMA_WRITE_RE)) {
      hits.push({
        file: rel,
        module: mod,
        table: toSnakeCase(match[1]),
        line: lineAt(match.index ?? 0),
      });
    }

    SQL_WRITE_RE.lastIndex = 0;
    for (const match of content.matchAll(SQL_WRITE_RE)) {
      hits.push({
        file: rel,
        module: mod,
        table: toSnakeCase(match[2]),
        line: lineAt(match.index ?? 0),
      });
    }
  }

  return hits;
}

function main(): void {
  const dumpMode = process.argv.includes("--dump");
  const files = collectModuleFiles(MODULES_DIR);
  const hits = scanWrites(files);

  if (dumpMode) {
    const byTable = new Map<string, Map<string, string[]>>();
    for (const h of hits) {
      if (!byTable.has(h.table)) byTable.set(h.table, new Map());
      const byMod = byTable.get(h.table)!;
      if (!byMod.has(h.module)) byMod.set(h.module, []);
      byMod.get(h.module)!.push(`${h.file}:${h.line}`);
    }
    for (const [table, byMod] of [...byTable.entries()].sort((a, b) =>
      a[0].localeCompare(b[0]),
    )) {
      console.log(`\n${table}:`);
      for (const [mod, locs] of [...byMod.entries()].sort((a, b) =>
        a[0].localeCompare(b[0]),
      )) {
        console.log(`  ${mod}: ${locs.join(", ")}`);
      }
    }
    console.log(`\nTotal hits: ${hits.length}`);
    return;
  }

  const config = JSON.parse(
    fs.readFileSync(CONFIG_PATH, "utf8"),
  ) as OwnerWritesConfig;

  const allowSet = new Set(
    config.allowlist.map((entry) => `${entry.file}::${entry.table}`),
  );

  const errors: string[] = [];

  for (const hit of hits) {
    const owners = config.owners[hit.table];
    if (!owners) {
      errors.push(
        `${hit.file}:${hit.line} — table "${hit.table}" (written by module "${hit.module}") is missing from scripts/owner-writes.json "owners"`,
      );
      continue;
    }

    if (owners.includes(hit.module)) {
      continue;
    }

    const key = `${hit.file}::${hit.table}`;
    if (!allowSet.has(key)) {
      errors.push(
        `${hit.file}:${hit.line} — module "${hit.module}" writes table "${hit.table}" owned by [${owners.join(", ")}] and is not allowlisted`,
      );
    }
  }

  if (errors.length > 0) {
    console.error("Owner-writes check failed:\n" + errors.join("\n"));
    process.exit(1);
  }

  console.log(
    `Owner-writes check passed (${hits.length} writes across ${Object.keys(config.owners).length} tables, ${config.allowlist.length} allowlisted pairs).`,
  );
}

main();
