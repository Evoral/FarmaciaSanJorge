import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const SRC_ROOT = path.join(ROOT, ".agents", "skills");
const DST_ROOT = path.join(ROOT, ".claude", "skills");
const PREFIX = "fsj-";

function listSkillDirs(root: string): string[] {
  if (!fs.existsSync(root)) return [];
  return fs
    .readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && entry.name.startsWith(PREFIX))
    .map((entry) => entry.name)
    .sort();
}

function collectFiles(dir: string, base = ""): Map<string, Buffer> {
  const files = new Map<string, Buffer>();
  if (!fs.existsSync(dir)) return files;

  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const rel = base ? `${base}/${entry.name}` : entry.name;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      for (const [k, v] of collectFiles(full, rel)) {
        files.set(k, v);
      }
    } else if (entry.isFile()) {
      files.set(rel, fs.readFileSync(full));
    }
  }
  return files;
}

function checkSkills(): void {
  const srcSkills = listSkillDirs(SRC_ROOT);
  const dstSkills = listSkillDirs(DST_ROOT);
  const diffs: string[] = [];

  const srcSet = new Set(srcSkills);
  const dstSet = new Set(dstSkills);

  for (const name of srcSkills) {
    if (!dstSet.has(name)) {
      diffs.push(`Missing in .claude/skills/: ${name}`);
      continue;
    }

    const srcFiles = collectFiles(path.join(SRC_ROOT, name));
    const dstFiles = collectFiles(path.join(DST_ROOT, name));

    for (const [rel, buf] of srcFiles) {
      const dstBuf = dstFiles.get(rel);
      if (!dstBuf) {
        diffs.push(`Missing file: .claude/skills/${name}/${rel}`);
      } else if (!buf.equals(dstBuf)) {
        diffs.push(`Content drift: ${name}/${rel}`);
      }
    }

    for (const rel of dstFiles.keys()) {
      if (!srcFiles.has(rel)) {
        diffs.push(`Extra file in .claude/skills/${name}/${rel}`);
      }
    }
  }

  for (const name of dstSkills) {
    if (!srcSet.has(name)) {
      diffs.push(`Extra skill in .claude/skills/: ${name}`);
    }
  }

  if (diffs.length > 0) {
    console.error(
      "Skill sync check failed:\n" +
        diffs.map((d) => `  - ${d}`).join("\n") +
        "\nRun `npx tsx scripts/sync-skills.ts` to sync .agents/skills/fsj-* to .claude/skills/.",
    );
    process.exit(1);
  }

  console.log(`Skill sync check passed (${srcSkills.length} fsj-* skills in sync).`);
}

function syncSkills(): void {
  const srcSkills = listSkillDirs(SRC_ROOT);
  const dstSkills = listSkillDirs(DST_ROOT);
  const srcSet = new Set(srcSkills);

  fs.mkdirSync(DST_ROOT, { recursive: true });

  for (const name of dstSkills) {
    if (!srcSet.has(name)) {
      fs.rmSync(path.join(DST_ROOT, name), { recursive: true, force: true });
    }
  }

  for (const name of srcSkills) {
    const srcDir = path.join(SRC_ROOT, name);
    const dstDir = path.join(DST_ROOT, name);
    fs.rmSync(dstDir, { recursive: true, force: true });
    fs.cpSync(srcDir, dstDir, { recursive: true });
  }

  console.log(`Synced ${srcSkills.length} fsj-* skills to .claude/skills/.`);
}

if (process.argv.includes("--check")) {
  checkSkills();
} else {
  syncSkills();
}
