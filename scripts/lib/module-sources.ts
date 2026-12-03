import fs from "node:fs";
import path from "node:path";

export const ROOT = process.cwd();
export const MODULES_DIR = path.join(ROOT, "modules");

export function toSnakeCase(name: string): string {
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

/** Non-test `.ts`/`.tsx` files under `modules/`, as POSIX paths relative to the repo root. */
export function collectModuleFiles(dir: string = MODULES_DIR, out: string[] = []): string[] {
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

/** `modules/<name>/...` → `<name>`. */
export function moduleOf(relPath: string): string | undefined {
  const parts = relPath.split("/");
  return parts[0] === "modules" ? parts[1] : undefined;
}

export function readSource(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

export function lineAt(content: string, index: number): number {
  return content.slice(0, index).split(/\r?\n/).length;
}
