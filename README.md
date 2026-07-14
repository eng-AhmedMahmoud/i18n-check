# i18n-check

**Catch translation drift before it ships.**

[![License: GPLv3](https://img.shields.io/badge/License-GPLv3-blue.svg)](./LICENSE)
[![Node >=18](https://img.shields.io/badge/node-%3E%3D18-brightgreen.svg)](https://nodejs.org)
[![PRs welcome](https://img.shields.io/badge/PRs-welcome-brightgreen.svg)](#contributing)

A tiny, zero-dependency CLI that compares your locale JSON catalogs against a base
locale and reports keys that are **missing**, **extra/orphaned**, or **empty** — then
exits non-zero so CI fails before broken translations reach production.

## The problem

Translation catalogs drift. A key gets added to `en.json` but nobody updates `ar.json`.
A refactor renames a key and leaves an orphan behind. A translator saves an empty string.
None of this throws at build time — it just silently ships as a blank label or a fallback
in the wrong language, and you find out from a customer.

`i18n-check` reads the JSON files you already have and tells you exactly which keys drifted,
in which locale, before you merge.

## Install / Usage

Run it directly, no install:

```bash
npx i18n-check locales/
```

Or add it to your project:

```bash
npm i -D i18n-check
```

```jsonc
// package.json
{
  "scripts": {
    "i18n:check": "i18n-check locales/"
  }
}
```

In CI (fails the job on any drift):

```yaml
# .github/workflows/ci.yml
- run: npx i18n-check locales/ --base en
```

Point it at a directory, a glob, or explicit files:

```bash
i18n-check locales/                          # every *.json in the folder
i18n-check messages/*.json                    # a glob
i18n-check src/i18n/en.json src/i18n/ar.json  # explicit files
```

## Example

Given `en.json` as the base and an `ar.json` that is missing a key and has one empty value:

```console
$ i18n-check examples/locales/
i18n-check  base: en [default (en), 10 keys]

  ar (9 keys) — DRIFT
    missing (1):
      • nav.contact
    empty (1):
      • cta.getQuote

  Summary
  locale  missing  extra  empty
  ------  -------  -----  -----
  ar      1        0      1

  ✗ Drift found: 1 missing, 1 empty.

$ echo $?
1
```

Fix the catalog and it goes green:

```console
$ i18n-check examples/locales/
i18n-check  base: en [default (en), 10 keys]

  ar (10 keys) — OK
    ✓ in sync

  Summary
  locale  missing  extra  empty
  ------  -------  -----  -----
  ar      0        0      0

  ✓ All locales in sync with en.
```

## Flags

| Flag                | Description                                                            |
| ------------------- | --------------------------------------------------------------------- |
| `--base <locale>`   | Base locale to compare against. Default: `en`, else the file with the most keys. |
| `--allow-extra`     | Report extra/orphan keys but do not fail on them.                     |
| `--empty-ok`        | Report empty (`""` / whitespace-only) values but do not fail on them. |
| `--check-identical` | Also report values identical to the base (likely untranslated).      |
| `--ignore <glob>`   | Skip files whose name matches the glob (e.g. `_*.json`).             |
| `--json`            | Emit machine-readable JSON (no colors).                              |
| `--verbose`         | Show every offending key (disables the `+N more` truncation).        |
| `-h`, `--help`      | Show help.                                                            |
| `-v`, `--version`   | Show version.                                                         |

**Exit codes:** `0` clean · `1` drift found · `2` usage/IO error.
Missing keys always fail. Extra and empty fail unless you pass `--allow-extra` / `--empty-ok`.
Colors respect `NO_COLOR` and are disabled automatically when output is not a TTY.

## Works with

Any JSON translation catalogs, flat or nested:

- **[next-intl](https://next-intl-docs.vercel.app/)** — nested message objects
- **[i18next](https://www.i18next.com/)** — namespaced/nested resources
- **[vue-i18n](https://vue-i18n.intlify.dev/)** — nested locale messages

Nested objects are flattened to dot-paths (`nav.home.title`) and arrays by index
(`items.0.label`), so it works whether your catalogs are flat or deeply nested.

## Programmatic API

```js
import { check } from 'i18n-check';

const result = check({
  dir: 'locales/',   // or: files: ['locales/en.json', 'locales/ar.json']
  base: 'en',        // optional; auto-detected otherwise
  allowExtra: false,
  emptyOk: false,
  checkIdentical: false,
});

if (!result.ok) {
  for (const locale of result.locales) {
    if (locale.missing.length) {
      console.log(`${locale.name} is missing:`, locale.missing);
    }
  }
  process.exit(1);
}
```

`check()` returns `{ ok, base, baseReason, baseKeyCount, locales, totals }`, where each
entry in `locales` has `{ name, file, keyCount, missing, extra, empty, identical }`.
`flatten()`, `loadLocales()`, and `discoverFiles()` are exported too.

## Why

Dedicated i18n linters exist, but most are heavy, config-driven, and framework-specific.
`i18n-check` is deliberately the opposite: **one command, zero dependencies**, and it reads
the plain JSON you already have. Drop it into any project — Next.js, Nuxt, a plain SPA — and
wire it into CI in under a minute. No config file required.

## Contributing

Issues and PRs are welcome. The whole tool is one small file (`src/index.js`) plus a thin
CLI, so it's easy to read and hack on.

```bash
git clone https://github.com/eng-AhmedMahmoud/i18n-check.git
cd i18n-check
node --test          # run the tests
node bin/cli.js examples/locales/   # try it
```

Keep it zero-dependency and Node-built-ins only. Add a test for any behavior change.

## License

[GPL-3.0-or-later](./LICENSE) © 2026 Ahmed Mahmoud (Devya)

---

Built by [Devya](https://devya.dev) — we ship bilingual products. · contact@devya.dev
