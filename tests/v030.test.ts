import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { auditPath, syncLocaleFiles } from "../src/auditor.js";

describe("i18nlint v0.3.0 nested base resolution, printf placeholders & --sync", () => {
  it("resolves nested locales/en.json as base even when de.json sorts first alphabetically", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "i18n-v030-"));
    const locDir = path.join(tmp, "locales");
    fs.mkdirSync(locDir, { recursive: true });
    fs.writeFileSync(path.join(locDir, "en.json"), JSON.stringify({ auth: { greet: "Hello %s", submit: "Submit" } }, null, 2));
    fs.writeFileSync(path.join(locDir, "de.json"), JSON.stringify({ auth: { greet: "Hallo %d" } }, null, 2));

    const report = auditPath(tmp, "en");
    expect(report.findings.some((f) => f.rule === "I18N001-MISSING-KEY" && f.file === "locales/de.json")).toBe(true);
    expect(report.findings.some((f) => f.rule === "I18N004-PLACEHOLDER-MISMATCH" && f.file === "locales/de.json")).toBe(true);
  });

  it("syncLocaleFiles populates missing nested keys into target locale JSON", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "i18n-sync-"));
    fs.writeFileSync(path.join(tmp, "en.json"), JSON.stringify({ nav: { home: "Home", pricing: "Pricing" } }, null, 2));
    fs.writeFileSync(path.join(tmp, "ja.json"), JSON.stringify({ nav: { home: "ホーム" } }, null, 2));

    const res = syncLocaleFiles(tmp, { baseLocale: "en.json" });
    expect(res.updatedFiles).toHaveLength(1);
    expect(res.updatedFiles[0].addedKeys).toEqual(["nav.pricing"]);

    const synced = JSON.parse(fs.readFileSync(path.join(tmp, "ja.json"), "utf8")) as { nav: { home: string; pricing: string } };
    expect(synced.nav.pricing).toBe("[TODO] Pricing");
    expect(synced.nav.home).toBe("ホーム");
  });
});
