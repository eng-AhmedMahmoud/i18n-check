#!/usr/bin/env node
// i18n-check CLI — thin wrapper over src/index.js check().

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { check } from '../src/index.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

// --- color (respect NO_COLOR + non-TTY) ---
const useColor = !process.env.NO_COLOR && process.stdout.isTTY;
const paint = (code) => (s) => (useColor ? `\x1b[${code}m${s}\x1b[0m` : String(s));
const c = {
  red: paint('31'),
  green: paint('32'),
  yellow: paint('33'),
  blue: paint('34'),
  cyan: paint('36'),
  gray: paint('90'),
  bold: paint('1'),
  dim: paint('2'),
};

const MAX_LIST = 8; // key paths shown per section before "+N more"

function version() {
  const pkg = JSON.parse(readFileSync(join(__dirname, '..', 'package.json'), 'utf8'));
  return pkg.version;
}

function help() {
  return `${c.bold('i18n-check')} — catch translation drift before it ships.

${c.bold('Usage:')}
  i18n-check [pathOrGlob...] [options]

${c.bold('Targets:')}
  A directory (all *.json inside), a glob (messages/*.json), or explicit files.
  Default: locales/*.json

${c.bold('Options:')}
  --base <locale>     Base locale to compare against (default: en, else most keys)
  --allow-extra       Do not fail on extra/orphan keys (still reported)
  --empty-ok          Do not fail on empty ("" / whitespace) values
  --check-identical   Also report values identical to the base (untranslated)
  --ignore <glob>     Skip files whose name matches the glob (e.g. "_*.json")
  --json              Emit machine-readable JSON, no colors
  --verbose           Show every offending key (no "+N more" truncation)
  -h, --help          Show this help
  -v, --version       Show version

${c.bold('Examples:')}
  npx i18n-check locales/
  i18n-check messages/*.json --base en
  i18n-check src/i18n/en.json src/i18n/ar.json --check-identical
  i18n-check locales/ --allow-extra --empty-ok

Exit code is 1 when drift is found (missing keys always fail;
extra/empty fail unless --allow-extra / --empty-ok). 0 when clean.

Built by Devya (https://devya.dev) — we ship bilingual products.
`;
}

function parseArgs(argv) {
  const opts = { files: [] };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    switch (arg) {
      case '-h':
      case '--help':
        opts.help = true;
        break;
      case '-v':
      case '--version':
        opts.version = true;
        break;
      case '--allow-extra':
        opts.allowExtra = true;
        break;
      case '--empty-ok':
        opts.emptyOk = true;
        break;
      case '--check-identical':
        opts.checkIdentical = true;
        break;
      case '--json':
        opts.json = true;
        break;
      case '--verbose':
        opts.verbose = true;
        break;
      case '--base':
        opts.base = argv[++i];
        break;
      case '--ignore':
        opts.ignore = argv[++i];
        break;
      default:
        if (arg.startsWith('-')) {
          throw new Error(`Unknown option: ${arg}`);
        }
        opts.files.push(arg);
    }
  }
  return opts;
}

function renderList(label, keys, colorFn, verbose) {
  if (keys.length === 0) return '';
  const shown = verbose ? keys : keys.slice(0, MAX_LIST);
  const more = keys.length - shown.length;
  const lines = shown.map((k) => `      ${colorFn('•')} ${k}`);
  if (more > 0) lines.push(`      ${c.gray(`+${more} more (use --verbose)`)}`);
  return `    ${colorFn(`${label} (${keys.length}):`)}\n${lines.join('\n')}\n`;
}

function renderHuman(result, opts) {
  const out = [];
  out.push(
    `${c.bold('i18n-check')}  base: ${c.cyan(result.base)} ${c.gray(`[${result.baseReason}, ${result.baseKeyCount} keys]`)}`
  );
  out.push('');

  if (result.locales.length === 0) {
    out.push(c.gray('  No non-base locales to compare.'));
  }

  for (const l of result.locales) {
    const clean = l.missing.length === 0 && l.extra.length === 0 && l.empty.length === 0;
    const badge = clean ? c.green('OK') : c.red('DRIFT');
    out.push(`  ${c.bold(l.name)} ${c.gray(`(${l.keyCount} keys)`)} — ${badge}`);
    if (clean && l.identical.length === 0) {
      out.push(`    ${c.green('✓')} in sync`);
    } else {
      out.push(renderList('missing', l.missing, c.red, opts.verbose).trimEnd());
      if (l.extra.length) out.push(renderList('extra', l.extra, c.yellow, opts.verbose).trimEnd());
      if (l.empty.length) out.push(renderList('empty', l.empty, c.yellow, opts.verbose).trimEnd());
      if (l.identical.length)
        out.push(renderList('untranslated', l.identical, c.blue, opts.verbose).trimEnd());
    }
    out.push('');
  }

  // summary table
  out.push(c.bold('  Summary'));
  const rows = result.locales.map((l) => [
    l.name,
    String(l.missing.length),
    String(l.extra.length),
    String(l.empty.length),
    ...(opts.checkIdentical ? [String(l.identical.length)] : []),
  ]);
  const headers = ['locale', 'missing', 'extra', 'empty', ...(opts.checkIdentical ? ['identical'] : [])];
  const widths = headers.map((h, i) =>
    Math.max(h.length, ...rows.map((r) => r[i].length), 0)
  );
  const fmtRow = (cells, colorFn = (s) => s) =>
    '  ' + cells.map((cell, i) => colorFn(cell.padEnd(widths[i]))).join('  ');
  out.push(fmtRow(headers, c.gray));
  out.push(c.gray('  ' + widths.map((w) => '-'.repeat(w)).join('  ')));
  for (const r of rows) {
    const bad = Number(r[1]) > 0 || Number(r[2]) > 0 || Number(r[3]) > 0;
    out.push(fmtRow(r, bad ? c.red : c.green));
  }
  out.push('');

  const t = result.totals;
  if (result.ok) {
    out.push(c.green(`  ✓ All locales in sync with ${result.base}.`));
  } else {
    const parts = [];
    if (t.missing) parts.push(c.red(`${t.missing} missing`));
    if (t.extra) parts.push((opts.allowExtra ? c.gray : c.red)(`${t.extra} extra`));
    if (t.empty) parts.push((opts.emptyOk ? c.gray : c.red)(`${t.empty} empty`));
    out.push(`  ${c.red('✗')} Drift found: ${parts.join(', ')}.`);
  }
  return out.join('\n');
}

function main() {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (err) {
    process.stderr.write(c.red(err.message) + '\n\n' + help());
    process.exit(2);
  }

  if (opts.help) {
    process.stdout.write(help());
    return;
  }
  if (opts.version) {
    process.stdout.write(version() + '\n');
    return;
  }

  let result;
  try {
    result = check({
      files: opts.files,
      base: opts.base,
      allowExtra: opts.allowExtra,
      emptyOk: opts.emptyOk,
      checkIdentical: opts.checkIdentical,
      ignore: opts.ignore,
    });
  } catch (err) {
    if (opts.json) {
      process.stdout.write(JSON.stringify({ ok: false, error: err.message }, null, 2) + '\n');
    } else {
      process.stderr.write(c.red(`Error: ${err.message}`) + '\n');
    }
    process.exit(2);
  }

  if (opts.json) {
    process.stdout.write(JSON.stringify(result, null, 2) + '\n');
  } else {
    process.stdout.write(renderHuman(result, opts) + '\n');
  }
  process.exit(result.ok ? 0 : 1);
}

main();
