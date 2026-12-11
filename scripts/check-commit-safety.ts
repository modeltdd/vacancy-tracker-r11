/**
 * Checks every file that would be committed (tracked + untracked-not-ignored) for real data and secrets.
 * .gitignore alone is not proof; this scans the actual file contents.
 *
 *   npm run check:secrets                          # secrets / forbidden files
 *   npm run check:secrets -- --source <xlsx>       # + cross-check against values of the real workbook
 *
 * Exit code 1 when anything is found.
 */
import { execFileSync } from "node:child_process";
import { readFileSync, statSync } from "node:fs";
import { cellValue, parseWorkbook } from "../src/lib/import/workbook";

const args = process.argv.slice(2);
const source = args.includes("--source") ? args[args.indexOf("--source") + 1] : undefined;

const files = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "-z"], {
  encoding: "utf8",
})
  .split("\0")
  .filter(Boolean)
  .filter((f) => {
    try {
      return statSync(f).isFile();
    } catch {
      return false; // deleted in the working tree
    }
  });

const findings: string[] = [];
const add = (file: string, msg: string) => findings.push(`${file}: ${msg}`);

const FORBIDDEN_FILE = /(\.xlsx|\.xls|\.xlsm|\.csv|\.sqlite|\.db|\.dump|\.pem|\.key|\.p12)$/i;
const ENV_FILE = /(^|\/)\.env(\..*)?$/;

const SECRET_PATTERNS: [string, RegExp][] = [
  ["JWT / Supabase key", /eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{5,}/],
  ["Supabase secret key", /sb_secret_[A-Za-z0-9_-]{10,}/],
  ["Postgres URL with password", /postgres(?:ql)?:\/\/[^:\s/]+:[^@\s]{3,}@(?!localhost|127\.0\.0\.1)[^\s'"]+/],
  ["private key", /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ["GitHub token", /\b(ghp|gho|ghs|ghu)_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,}/],
  ["AWS key", /\bAKIA[0-9A-Z]{16}\b/],
  ["assigned secret env var", /\b(SUPABASE_SERVICE_ROLE_KEY|SERVICE_ROLE_KEY|DATABASE_URL|SUPABASE_DB_PASSWORD)\s*=\s*['"]?(?!pglite:)[^\s'"#<]{8,}/],
];

for (const f of files) {
  if (FORBIDDEN_FILE.test(f)) add(f, "forbidden file type (real data / key material)");
  if (ENV_FILE.test(f) && !f.endsWith(".env.example")) add(f, "environment file must not be committed");
  if (statSync(f).size > 1_000_000 && !f.endsWith("package-lock.json")) add(f, "file larger than 1 MB");
}

const texts = new Map<string, string>();
for (const f of files) {
  const buf = readFileSync(f);
  if (buf.includes(0)) continue; // binary
  texts.set(f, buf.toString("utf8"));
}

for (const [f, text] of texts) {
  for (const [name, re] of SECRET_PATTERNS) {
    const m = re.exec(text);
    if (m) add(f, `${name}: ${m[0].slice(0, 12)}…`);
  }
}

const example = texts.get(".env.example");
if (example) {
  for (const line of example.split(/\r?\n/)) {
    const m = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
    if (m && m[2].trim() !== "") add(".env.example", `${m[1]} must be empty in the template`);
  }
}

let checkedValues = 0;
if (source) {
  // Values that identify real records: position numbers (B), parent org (F), unit names (H).
  const wb = await parseWorkbook(source);
  const numbers = new Set<string>();
  const names = new Set<string>();
  for (const r of wb.rows) {
    const b = cellValue(r.raw.B);
    if (b) numbers.add(b);
    for (const c of ["F", "H"] as const) {
      const v = cellValue(r.raw[c]);
      if (v && v.length >= 6) names.add(v);
    }
  }
  checkedValues = numbers.size + names.size;
  for (const [f, text] of texts) {
    for (const n of numbers) if (new RegExp(`(?<![0-9A-Za-z])${n}(?![0-9A-Za-z])`).test(text)) add(f, `contains a position number from the source file (${n.slice(0, 2)}…)`);
    for (const n of names) if (text.includes(n)) add(f, `contains a unit name from the source file (${n.slice(0, 8)}…)`);
  }
}

console.log(`scanned ${files.length} files (${texts.size} text)${source ? `, cross-checked ${checkedValues} real values` : ""}`);
if (findings.length) {
  console.error(`\n${findings.length} problem(s):\n` + findings.map((x) => `  - ${x}`).join("\n"));
  process.exit(1);
}
console.log("OK: no real-data files, secrets or source values found");
