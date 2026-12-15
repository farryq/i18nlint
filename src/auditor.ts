import fs from "node:fs";
import path from "node:path";

export type Severity = "critical" | "high" | "medium" | "low";
export interface Finding { file: string; line: number; rule: string; severity: Severity; message: string; fix: string; }
export interface AuditReport { scannedFiles: number; totalFindings: number; bySeverity: Record<Severity, number>; findings: Finding[]; }

const SKIP_DIRS = new Set([".git", "node_modules", "dist", "build", ".venv", ".next"]);

function flattenJson(obj: Record<string, unknown>, prefix = ""): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(obj)) {
    const full = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === "object" && !Array.isArray(v)) {
      Object.assign(out, flattenJson(v as Record<string, unknown>, full));
    } else if (typeof v === "string") {
      out[full] = v;
    }
  }
  return out;
}

function extractPlaceholders(s: string): string[] {
  const set = new Set<string>();
  const re = /\{\{\s*([A-Za-z0-9_.-]+)\s*\}\}|\{([A-Za-z0-9_.-]+)\}|%(?:\d+\$)?([sdif@])/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s)) !== null) {
    if (m[1]) set.add(m[1]);
    else if (m[2]) set.add(m[2]);
    else if (m[3]) set.add(`%${m[3]}`);
  }
  return Array.from(set).sort();
}

function resolveBaseLocaleKey(names: string[], baseLocale: string): string {
  if (names.includes(baseLocale)) return baseLocale;
  const normalized = baseLocale.endsWith(".json") ? baseLocale : `${baseLocale}.json`;
  const byExactBase = names.find((n) => path.basename(n).toLowerCase() === normalized.toLowerCase());
  return byExactBase ?? names[0];
}

export function auditLocales(locales: Record<string, Record<string, unknown>>, baseLocale = "en.json"): Finding[] {
  const findings: Finding[] = [];
  const names = Object.keys(locales).sort();
  if (names.length === 0) return findings;
  const baseKey = resolveBaseLocaleKey(names, baseLocale);
  const baseFlat = flattenJson(locales[baseKey]);

  for (const name of names) {
    const flat = flattenJson(locales[name]);
    for (const [k, v] of Object.entries(flat)) {
      if (v.trim() === "") {
        findings.push({ file: name, line: 1, rule: "I18N003-EMPTY-TRANSLATION", severity: "medium", message: `Translation key "${k}" is empty in ${name}.`, fix: `Provide a non-empty translation for "${k}".` });
      }
      if (/\b(?:TODO|FIXME|TBD|UNTRANSLATED)\b/.test(v)) {
        findings.push({ file: name, line: 1, rule: "I18N005-TODO-PLACEHOLDER", severity: "medium", message: `Untranslated placeholder ("${v.slice(0, 30)}") found in "${k}".`, fix: `Complete the translation for "${k}" before shipping.` });
      }
    }
    if (name === baseKey) continue;

    for (const [k, baseVal] of Object.entries(baseFlat)) {
      if (!(k in flat)) {
        findings.push({ file: name, line: 1, rule: "I18N001-MISSING-KEY", severity: "high", message: `Key "${k}" exists in ${baseKey} but is missing in ${name}.`, fix: `Add translation for "${k}" to ${name}.` });
      } else {
        const expectedVars = extractPlaceholders(baseVal);
        const actualVars = extractPlaceholders(flat[k]);
                const baseTags = (baseVal.match(/<[a-zA-Z0-9]+\b[^>]*>/g) ?? []).length;
        const targetTags = (flat[k].match(/<[a-zA-Z0-9]+\b[^>]*>/g) ?? []).length;
        if (baseTags !== targetTags) {
          findings.push({ file: name, line: 1, rule: "I18N006-HTML-TAG-MISMATCH", severity: "medium", message: `Key "${k}" has ${targetTags} HTML tag(s) vs ${baseTags} in ${baseKey}.`, fix: `Preserve inline HTML markup in "${k}".` });
        }
        if (baseVal.length >= 10 && flat[k].length > baseVal.length * 3) {
          findings.push({ file: name, line: 1, rule: "I18N007-EXCESSIVE-LENGTH-EXPANSION", severity: "low", message: `Key "${k}" is >3x longer than ${baseKey} (${flat[k].length} vs ${baseVal.length} chars), risking UI overflow.`, fix: "Shorten translation or verify responsive container wrapping." });
        }
if (expectedVars.join(",") !== actualVars.join(",")) {
          findings.push({ file: name, line: 1, rule: "I18N004-PLACEHOLDER-MISMATCH", severity: "high", message: `Key "${k}" interpolation vars [${actualVars.join(", ")}] do not match ${baseKey} [${expectedVars.join(", ")}].`, fix: `Align interpolation placeholders in "${k}" with ${baseKey}.` });
        }
      }
    }
    for (const k of Object.keys(flat)) {
      if (!(k in baseFlat)) {
        findings.push({ file: name, line: 1, rule: "I18N002-ORPHAN-KEY", severity: "low", message: `Orphan key "${k}" in ${name} does not exist in base locale ${baseKey}.`, fix: `Remove stale key "${k}" or add it to ${baseKey}.` });
      }
    }
  }
  return findings;
}

export function buildReport(findings: Finding[], scannedFiles: number): AuditReport {
  const bySeverity: Record<Severity, number> = { critical: 0, high: 0, medium: 0, low: 0 };
  for (const f of findings) bySeverity[f.severity]++;
  return { scannedFiles, totalFindings: findings.length, bySeverity, findings };
}

export function auditPath(targetPath: string, baseLocale = "en.json"): AuditReport {
  const abs = path.resolve(targetPath);
  const stat = fs.statSync(abs);
  const files: string[] = [];
  if (stat.isFile() && abs.endsWith(".json")) files.push(abs);
  else if (stat.isDirectory()) {
    const walk = (dir: string) => {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        if (SKIP_DIRS.has(e.name)) continue;
        const full = path.join(dir, e.name);
        if (e.isDirectory()) walk(full);
        else if (e.isFile() && /^(?:[a-z]{2}(?:-[A-Z]{2})?)\.json$/.test(e.name)) files.push(full);
      }
    };
    walk(abs);
  }
  const baseDir = stat.isDirectory() ? abs : path.dirname(abs);
  const locales: Record<string, Record<string, unknown>> = {};
  for (const fp of files.sort()) {
    try {
      const parsed = JSON.parse(fs.readFileSync(fp, "utf8")) as Record<string, unknown>;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        locales[path.relative(baseDir, fp).replace(/\\/g, "/") || path.basename(fp)] = parsed;
      }
    } catch { /* ignore invalid json */ }
  }
  return buildReport(auditLocales(locales, baseLocale), Object.keys(locales).length);
}

function setNestedKey(target: Record<string, unknown>, dottedKey: string, value: string): void {
  const parts = dottedKey.split(".");
  let cur: Record<string, unknown> = target;
  for (let i = 0; i < parts.length - 1; i++) {
    const seg = parts[i];
    if (!cur[seg] || typeof cur[seg] !== "object" || Array.isArray(cur[seg])) {
      cur[seg] = {};
    }
    cur = cur[seg] as Record<string, unknown>;
  }
  cur[parts[parts.length - 1]] = value;
}

export interface SyncResult {
  baseFile: string;
  updatedFiles: Array<{ file: string; addedKeys: string[] }>;
}

export function syncLocaleFiles(
  targetDir: string,
  options: { baseLocale?: string; prefix?: string; dryRun?: boolean } = {}
): SyncResult {
  const abs = path.resolve(targetDir);
  const baseLocale = options.baseLocale ?? "en.json";
  const prefix = options.prefix ?? "[TODO] ";
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (SKIP_DIRS.has(e.name)) continue;
      const full = path.join(dir, e.name);
      if (e.isDirectory()) walk(full);
      else if (e.isFile() && /^(?:[a-z]{2}(?:-[A-Z]{2})?)\.json$/.test(e.name)) files.push(full);
    }
  };
  walk(abs);
  files.sort();
  if (files.length === 0) return { baseFile: "", updatedFiles: [] };

  const rels = files.map((f) => path.relative(abs, f).replace(/\\/g, "/"));
  const baseRel = resolveBaseLocaleKey(rels, baseLocale);
  const baseAbs = path.join(abs, baseRel);
  const baseObj = JSON.parse(fs.readFileSync(baseAbs, "utf8")) as Record<string, unknown>;
  const baseFlat = flattenJson(baseObj);

  const updatedFiles: Array<{ file: string; addedKeys: string[] }> = [];
  for (const rel of rels) {
    if (rel === baseRel) continue;
    const fp = path.join(abs, rel);
    const obj = JSON.parse(fs.readFileSync(fp, "utf8")) as Record<string, unknown>;
    const flat = flattenJson(obj);
    const addedKeys: string[] = [];
    for (const [k, baseVal] of Object.entries(baseFlat)) {
      if (!(k in flat)) {
        setNestedKey(obj, k, `${prefix}${baseVal}`);
        addedKeys.push(k);
      }
    }
    if (addedKeys.length > 0) {
      if (!options.dryRun) {
        fs.writeFileSync(fp, JSON.stringify(obj, null, 2) + "\n", "utf8");
      }
      updatedFiles.push({ file: rel, addedKeys });
    }
  }
  return { baseFile: baseRel, updatedFiles };
}

export function buildDemoReport(): AuditReport {
  const locales = {
    "en.json": { greeting: "Hello {{name}}!", checkout: "Pay now", subtitle: "Fast CLI" },
    "zh.json": { greeting: "你好 {{user}}!", checkout: "", legacyKey: "TODO translate" },
  };
  return buildReport(auditLocales(locales, "en.json"), 2);
}
