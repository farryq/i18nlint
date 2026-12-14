# i18nlint

Zero-dependency local **i18n Locale JSON Parity & Placeholder Auditor** — catches missing translation keys, orphan keys, empty strings, mismatched `{{variable}}` placeholders, and `TODO` strings across locale JSON files with SARIF 2.1.0, Baseline PR Diffing, `--staged`, and `action.yml`.

```bash
npx @farryq/i18nlint --demo
npx @farryq/i18nlint locales/ --sarif --output i18nlint.sarif
```

## License
MIT
