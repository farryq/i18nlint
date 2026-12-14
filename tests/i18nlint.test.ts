import { describe, expect, it } from "vitest";
import { buildDemoReport } from "../src/auditor.js";
import { renderSarif } from "../src/reporter.js";

describe("i18nlint", () => {
  it("catches missing keys, orphan keys, empty translations, placeholder mismatches & TODO strings", () => {
    const rep = buildDemoReport();
    const rules = new Set(rep.findings.map((f) => f.rule));
    expect(rules.has("I18N001-MISSING-KEY")).toBe(true);
    expect(rules.has("I18N002-ORPHAN-KEY")).toBe(true);
    expect(rules.has("I18N003-EMPTY-TRANSLATION")).toBe(true);
    expect(rules.has("I18N004-PLACEHOLDER-MISMATCH")).toBe(true);
    expect(rules.has("I18N005-TODO-PLACEHOLDER")).toBe(true);
    expect(JSON.parse(renderSarif(rep)).version).toBe("2.1.0");
  });
});
