// i18n-check core — zero-dependency, Node built-ins only.
// Flatten locale JSON to dot-paths and compare each locale against a base.

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { basename, extname, join, sep } from 'node:path';

/**
 * Flatten a nested object/array into dot-path -> value pairs.
 * Arrays are flattened by index: `items.0.label`.
 * Only leaf values are kept; empty objects/arrays produce no keys.
 * @param {unknown} value
 * @param {string} [prefix]
 * @param {Record<string, unknown>} [out]
 * @returns {Record<string, unknown>}
 */
export function flatten(value, prefix = '', out = {}) {
  if (value !== null && typeof value === 'object') {
    const entries = Array.isArray(value)
      ? value.map((v, i) => [String(i), v])
      : Object.entries(value);
    if (entries.length === 0) return out;
    for (const [key, child] of entries) {
      flatten(child, prefix ? `${prefix}.${key}` : key, out);
    }
  } else {
    out[prefix] = value;
  }
  return out;
}

/** True for `""` or whitespace-only string values. */
function isEmpty(value) {
  return typeof value === 'string' && value.trim() === '';
}

/** Convert a simple `*` glob into a RegExp matching a full basename. */
function globToRegExp(glob) {
  const escaped = glob.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
  return new RegExp(`^${escaped}$`);
}

/**
 * Resolve a path/glob/list of targets into a sorted list of `.json` files.
 * Accepts: a directory (all *.json), a `dir/*.json` style glob, or explicit files.
 * @param {string[]} targets
 * @param {(name: string) => boolean} [ignore]
 * @returns {string[]}
 */
export function discoverFiles(targets, ignore = () => false) {
  const found = new Set();
  for (const target of targets) {
    let dir = target;
    let matcher = null;
    if (target.includes('*')) {
      const idx = target.lastIndexOf(sep);
      dir = idx === -1 ? '.' : target.slice(0, idx);
      matcher = globToRegExp(idx === -1 ? target : target.slice(idx + 1));
    } else {
      let stat;
      try {
        stat = statSync(target);
      } catch {
        throw new Error(`Path not found: ${target}`);
      }
      if (stat.isFile()) {
        if (!ignore(basename(target))) found.add(target);
        continue;
      }
      matcher = /\.json$/;
    }
    let names;
    try {
      names = readdirSync(dir);
    } catch {
      throw new Error(`Cannot read directory: ${dir}`);
    }
    for (const name of names) {
      if (!name.endsWith('.json')) continue;
      if (matcher && !matcher.test(name)) continue;
      if (ignore(name)) continue;
      found.add(join(dir, name));
    }
  }
  return [...found].sort();
}

/**
 * Load locale files into `{ name, file, flat, keys }` records.
 * Locale name is derived from the filename (`en.json` -> `en`).
 * @param {string[]} files
 * @returns {Array<{ name: string, file: string, flat: Record<string, unknown>, keys: string[] }>}
 */
export function loadLocales(files) {
  return files.map((file) => {
    let raw;
    try {
      raw = readFileSync(file, 'utf8');
    } catch {
      throw new Error(`Cannot read file: ${file}`);
    }
    let data;
    try {
      data = JSON.parse(raw);
    } catch (err) {
      throw new Error(`Invalid JSON in ${file}: ${err.message}`);
    }
    const flat = flatten(data);
    return {
      name: basename(file, extname(file)),
      file,
      flat,
      keys: Object.keys(flat),
    };
  });
}

/**
 * Pick the base locale: explicit `base`, else `en`, else the one with most keys.
 * @param {ReturnType<typeof loadLocales>} locales
 * @param {string} [base]
 * @returns {{ base: object, reason: string }}
 */
function selectBase(locales, base) {
  if (base) {
    const match = locales.find((l) => l.name === base);
    if (!match) {
      throw new Error(`Base locale "${base}" not found among: ${locales.map((l) => l.name).join(', ')}`);
    }
    return { base: match, reason: 'flag' };
  }
  const en = locales.find((l) => l.name === 'en');
  if (en) return { base: en, reason: 'default (en)' };
  const most = locales.reduce((a, b) => (b.keys.length > a.keys.length ? b : a));
  return { base: most, reason: 'most keys' };
}

/**
 * Compare locale catalogs against a base and report drift.
 *
 * @param {object} options
 * @param {string[]} [options.files]    Explicit file paths.
 * @param {string}   [options.dir]      Directory or glob (used if `files` absent).
 * @param {string}   [options.base]     Base locale name.
 * @param {boolean}  [options.allowExtra]      Do not fail on extra/orphan keys.
 * @param {boolean}  [options.emptyOk]         Do not fail on empty values.
 * @param {boolean}  [options.checkIdentical]  Also report values identical to base.
 * @param {string}   [options.ignore]   Glob of filenames to skip.
 * @returns {{ ok: boolean, base: string, baseReason: string, baseKeyCount: number,
 *            locales: Array<object>, totals: object }}
 */
export function check(options = {}) {
  const ignore = options.ignore ? globToRegExp(options.ignore) : null;
  const ignoreFn = ignore ? (name) => ignore.test(name) : undefined;
  const targets = options.files?.length
    ? options.files
    : [options.dir || 'locales/*.json'];
  const files = discoverFiles(targets, ignoreFn);
  if (files.length === 0) throw new Error(`No locale files found for: ${targets.join(', ')}`);

  const locales = loadLocales(files);
  const { base, reason } = selectBase(locales, options.base);
  const baseKeys = new Set(base.keys);

  const results = [];
  const totals = { missing: 0, extra: 0, empty: 0, identical: 0 };

  for (const locale of locales) {
    if (locale.name === base.name) continue;
    const localeKeys = new Set(locale.keys);
    const missing = base.keys.filter((k) => !localeKeys.has(k));
    const extra = locale.keys.filter((k) => !baseKeys.has(k));
    const empty = locale.keys.filter((k) => isEmpty(locale.flat[k]));
    const identical = options.checkIdentical
      ? base.keys.filter(
          (k) => localeKeys.has(k) && !isEmpty(locale.flat[k]) && locale.flat[k] === base.flat[k]
        )
      : [];

    totals.missing += missing.length;
    totals.extra += extra.length;
    totals.empty += empty.length;
    totals.identical += identical.length;

    results.push({
      name: locale.name,
      file: locale.file,
      keyCount: locale.keys.length,
      missing,
      extra,
      empty,
      identical,
    });
  }

  const failMissing = totals.missing > 0;
  const failExtra = !options.allowExtra && totals.extra > 0;
  const failEmpty = !options.emptyOk && totals.empty > 0;
  const ok = !failMissing && !failExtra && !failEmpty;

  return {
    ok,
    base: base.name,
    baseReason: reason,
    baseKeyCount: base.keys.length,
    locales: results,
    totals,
  };
}
