import { describe, expect, it } from "vitest";
import { auditLocales } from "../src/auditor.js";

describe("i18nlint v0.2.0 rules", () => {
  it("flags I18N006-HTML-TAG-MISMATCH and I18N007-EXCESSIVE-LENGTH-EXPANSION", () => {
    const f = auditLocales({
      "en.json": { cta: "<b>Save</b> now", title: "Short title" },
      "de.json": { cta: "Jetzt speichern", title: "Dies ist ein extrem langer uebersetzter Titel der ueber drei Mal so lang ist wie das Original" },
    });
    expect(f.some((x) => x.rule === "I18N006-HTML-TAG-MISMATCH")).toBe(true);
    expect(f.some((x) => x.rule === "I18N007-EXCESSIVE-LENGTH-EXPANSION")).toBe(true);
  });
});
