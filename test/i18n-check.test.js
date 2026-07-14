import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { flatten, check, loadLocales, discoverFiles } from '../src/index.js';

/** Create a throwaway dir of locale files; returns { dir, cleanup }. */
function makeLocales(files) {
  const dir = mkdtempSync(join(tmpdir(), 'i18n-check-'));
  for (const [name, data] of Object.entries(files)) {
    writeFileSync(join(dir, name), typeof data === 'string' ? data : JSON.stringify(data));
  }
  return { dir, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

test('flatten: nested objects become dot-paths', () => {
  const out = flatten({ nav: { home: { title: 'Home' } }, greeting: 'Hi' });
  assert.deepEqual(out, { 'nav.home.title': 'Home', greeting: 'Hi' });
});

test('flatten: arrays are flattened by index', () => {
  const out = flatten({ items: ['a', 'b'], meta: { tags: [{ id: 1 }] } });
  assert.deepEqual(out, {
    'items.0': 'a',
    'items.1': 'b',
    'meta.tags.0.id': 1,
  });
});

test('flatten: empty objects/arrays yield no keys', () => {
  assert.deepEqual(flatten({ a: {}, b: [], c: 'x' }), { c: 'x' });
});

test('check: detects missing keys and fails', () => {
  const { dir, cleanup } = makeLocales({
    'en.json': { a: '1', b: '2', c: '3' },
    'ar.json': { a: '١', b: '٢' },
  });
  try {
    const r = check({ dir });
    assert.equal(r.base, 'en');
    const ar = r.locales.find((l) => l.name === 'ar');
    assert.deepEqual(ar.missing, ['c']);
    assert.equal(r.totals.missing, 1);
    assert.equal(r.ok, false);
  } finally {
    cleanup();
  }
});

test('check: detects extra/orphan keys', () => {
  const { dir, cleanup } = makeLocales({
    'en.json': { a: '1' },
    'de.json': { a: '1', z: 'orphan' },
  });
  try {
    const r = check({ dir });
    const de = r.locales.find((l) => l.name === 'de');
    assert.deepEqual(de.extra, ['z']);
    assert.equal(r.ok, false);
    // --allow-extra passes (no missing/empty)
    const r2 = check({ dir, allowExtra: true });
    assert.equal(r2.ok, true);
  } finally {
    cleanup();
  }
});

test('check: detects empty and whitespace-only values', () => {
  const { dir, cleanup } = makeLocales({
    'en.json': { a: 'x', b: 'y' },
    'fr.json': { a: '', b: '   ' },
  });
  try {
    const r = check({ dir });
    const fr = r.locales.find((l) => l.name === 'fr');
    assert.deepEqual(fr.empty.sort(), ['a', 'b']);
    assert.equal(r.ok, false);
    const r2 = check({ dir, emptyOk: true });
    assert.equal(r2.ok, true);
  } finally {
    cleanup();
  }
});

test('check: auto-selects base = en when present', () => {
  const { dir, cleanup } = makeLocales({
    'ar.json': { a: '1', b: '2' },
    'en.json': { a: '1' },
  });
  try {
    const r = check({ dir });
    assert.equal(r.base, 'en');
    assert.match(r.baseReason, /en/);
  } finally {
    cleanup();
  }
});

test('check: auto-selects base = most keys when no en', () => {
  const { dir, cleanup } = makeLocales({
    'ar.json': { a: '1' },
    'de.json': { a: '1', b: '2', c: '3' },
  });
  try {
    const r = check({ dir });
    assert.equal(r.base, 'de');
    assert.equal(r.baseReason, 'most keys');
  } finally {
    cleanup();
  }
});

test('check: --base flag overrides selection', () => {
  const { dir, cleanup } = makeLocales({
    'en.json': { a: '1' },
    'ar.json': { a: '1', b: '2' },
  });
  try {
    const r = check({ dir, base: 'ar' });
    assert.equal(r.base, 'ar');
    // en is now missing 'b'
    assert.equal(r.locales.find((l) => l.name === 'en').missing.length, 1);
  } finally {
    cleanup();
  }
});

test('check: --check-identical flags untranslated values', () => {
  const { dir, cleanup } = makeLocales({
    'en.json': { greeting: 'Hello', ok: 'OK' },
    'ar.json': { greeting: 'مرحبا', ok: 'OK' },
  });
  try {
    const r = check({ dir, checkIdentical: true });
    const ar = r.locales.find((l) => l.name === 'ar');
    assert.deepEqual(ar.identical, ['ok']);
    // identical does not by itself fail the run
    assert.equal(r.ok, true);
  } finally {
    cleanup();
  }
});

test('check: clean catalogs report ok', () => {
  const { dir, cleanup } = makeLocales({
    'en.json': { a: '1', b: '2' },
    'ar.json': { a: '١', b: '٢' },
  });
  try {
    const r = check({ dir });
    assert.equal(r.ok, true);
    assert.equal(r.totals.missing, 0);
  } finally {
    cleanup();
  }
});

test('check: --ignore skips a file', () => {
  const { dir, cleanup } = makeLocales({
    'en.json': { a: '1' },
    '_meta.json': { junk: 'ignore me' },
  });
  try {
    const r = check({ dir, ignore: '_*.json' });
    assert.equal(r.locales.length, 0); // only en remains, and it's the base
    assert.equal(r.base, 'en');
  } finally {
    cleanup();
  }
});

test('check: explicit file list works', () => {
  const { dir, cleanup } = makeLocales({
    'en.json': { a: '1', b: '2' },
    'es.json': { a: '1' },
  });
  try {
    const r = check({ files: [join(dir, 'en.json'), join(dir, 'es.json')] });
    assert.equal(r.base, 'en');
    assert.equal(r.locales.find((l) => l.name === 'es').missing.length, 1);
  } finally {
    cleanup();
  }
});

test('check: glob target discovers files', () => {
  const { dir, cleanup } = makeLocales({
    'en.json': { a: '1' },
    'ar.json': { a: '1' },
    'notes.txt.json': { skip: 'this is still json but matches' },
  });
  try {
    const r = check({ files: [join(dir, '*.json')] });
    assert.ok(r.locales.length >= 1);
  } finally {
    cleanup();
  }
});

test('loadLocales: derives locale name from filename', () => {
  const { dir, cleanup } = makeLocales({ 'pt-BR.json': { a: '1' } });
  try {
    const [locale] = loadLocales(discoverFiles([dir]));
    assert.equal(locale.name, 'pt-BR');
  } finally {
    cleanup();
  }
});

test('loadLocales: invalid JSON throws a clear error', () => {
  const { dir, cleanup } = makeLocales({ 'en.json': '{ not json' });
  try {
    assert.throws(() => loadLocales(discoverFiles([dir])), /Invalid JSON/);
  } finally {
    cleanup();
  }
});

test('check: --json shape is stable', () => {
  const { dir, cleanup } = makeLocales({
    'en.json': { a: '1', b: '2' },
    'ar.json': { a: '١' },
  });
  try {
    const r = check({ dir });
    const json = JSON.parse(JSON.stringify(r)); // serializable
    assert.equal(typeof json.ok, 'boolean');
    assert.equal(json.base, 'en');
    assert.equal(typeof json.totals.missing, 'number');
    assert.ok(Array.isArray(json.locales));
    assert.ok(Array.isArray(json.locales[0].missing));
  } finally {
    cleanup();
  }
});
