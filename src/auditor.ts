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
  const re = /\{\{\s*([A-Za-z0-9_.-]+)\s*\}\}|\{([A-Za-z0-9_.-]+)\}/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s)) !== null) set.add(m[1] ?? m[2]);
  return Array.from(set).sort();
}

export function auditLocales(locales: Record<string, Record<string, unknown>>, baseLocale = "en.json"): Finding[] {
  const findings: Finding[] = [];
  const names = Object.keys(locales).sort();
  if (names.length === 0) return findings;
  const baseKey = names.includes(baseLocale) ? baseLocale : names[0];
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

export function auditPath(targetPath: string): AuditReport {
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
        locales[path.relative(baseDir, fp) || path.basename(fp)] = parsed;
      }
    } catch { /* ignore invalid json */ }
  }
  return buildReport(auditLocales(locales), Object.keys(locales).length);
}

export function buildDemoReport(): AuditReport {
  const locales = {
    "en.json": { greeting: "Hello {{name}}!", checkout: "Pay now", subtitle: "Fast CLI" },
    "zh.json": { greeting: "你好 {{user}}!", checkout: "", legacyKey: "TODO translate" },
  };
  return buildReport(auditLocales(locales, "en.json"), 2);
}
