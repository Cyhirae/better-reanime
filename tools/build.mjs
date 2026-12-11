#!/usr/bin/env node
/* Build the shippable extension folders and zips.
 *
 *   node tools/build.mjs            # both targets
 *   node tools/build.mjs firefox    # just the Firefox one
 *
 * One source of truth: the repository root IS the Chromium extension, and the
 * Firefox build is that same tree with `firefox/manifest.json` swapped in and
 * `firefox/themes/firefox.css` added. Shared files are copied, never edited, so
 * the two builds cannot drift apart.
 *
 * Output: dist/<target>/ (loadable unpacked) + dist/better-reanime-<target>-<version>.zip
 * Both are gitignored — releases attach the zip, the repo keeps the sources.
 */

import { readFileSync, writeFileSync, mkdirSync, rmSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, dirname, relative, sep, posix } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateRawSync } from 'node:zlib';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DIST = join(ROOT, 'dist');

/* Files/dirs the extension actually needs at runtime. Deliberately an
 * allowlist: tests, screenshots, the preview harness and the icon masters stay
 * out of the package. */
const SHARED = [
  'manifest.json',
  'background.js',
  'settings.html',
  'settings.js',
  'settings.css',
  'settings-host.js',
  'settings-host.css',
  'random.js',
  'random.css',
  'queue.js',
  'queue.css',
  'lib',
  'themes',
  'icons/icon16.png',
  'icons/icon32.png',
  'icons/icon48.png',
  'icons/icon128.png',
  'LICENSE'
];

const TARGETS = {
  chrome: {
    overlay: [],                       // root manifest.json is the Chromium one
    label: 'Chromium (Chrome, Edge, Brave, Vivaldi)'
  },
  firefox: {
    overlay: [
      ['firefox/manifest.json', 'manifest.json'],
      ['firefox/themes/firefox.css', 'themes/firefox.css']
    ],
    label: 'Firefox (and forks: Zen, LibreWolf, Floorp)'
  }
};

/* ------------------------------------------------------------------ copying */

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const abs = join(dir, name);
    if (statSync(abs).isDirectory()) walk(abs, out);
    else out.push(abs);
  }
  return out;
}

function copyTree(src, dest) {
  for (const abs of walk(src)) {
    const rel = relative(src, abs);
    const target = join(dest, rel);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, readFileSync(abs));
  }
}

function copyInto(rel, outDir) {
  const src = join(ROOT, rel);
  if (!existsSync(src)) throw new Error(`missing source: ${rel}`);
  const dest = join(outDir, rel);
  if (statSync(src).isDirectory()) {
    copyTree(src, dest);
  } else {
    mkdirSync(dirname(dest), { recursive: true });
    writeFileSync(dest, readFileSync(src));
  }
}

/* --------------------------------------------------------------- validating */

/* Every file the manifest points at must exist in the built folder — a typo in
 * a content-script path ships a silently dead feature otherwise. */
function validateManifest(dir) {
  const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'));
  const refs = new Set();

  for (const entry of manifest.content_scripts || []) {
    for (const f of [...(entry.js || []), ...(entry.css || [])]) refs.add(f);
  }
  for (const group of manifest.web_accessible_resources || []) {
    for (const r of group.resources || []) if (!r.includes('*')) refs.add(r);
  }
  const addIcons = (icons) => {
    for (const path of Object.values(icons || {})) refs.add(path);
  };
  addIcons(manifest.icons);
  addIcons(manifest.action && manifest.action.default_icon);
  if (manifest.action && manifest.action.default_popup) refs.add(manifest.action.default_popup);
  /* settings.html is loaded as a document in the overlay; its own/css/js are
   * linked from it and do not need separate entries. */

  const missing = [...refs].filter((r) => !existsSync(join(dir, r)));
  if (missing.length) throw new Error(`manifest references missing files: ${missing.join(', ')}`);

  /* Wildcard resources: at least one file has to match, or the skins lose their
   * art without a single error at runtime. */
  for (const group of manifest.web_accessible_resources || []) {
    for (const pattern of group.resources || []) {
      if (!pattern.includes('*')) continue;
      const rx = new RegExp('^' + pattern.split('*').map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.+') + '$');
      const any = walk(dir).some((abs) => rx.test(relative(dir, abs).split(sep).join('/')));
      if (!any) throw new Error(`web_accessible_resources pattern matches nothing: ${pattern}`);
    }
  }

  return manifest;
}

/* ---------------------------------------------------------------------- zip */

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/* Fixed timestamp so the same sources produce the same archive — releases stay
   comparable and AMO sees no spurious diffs. */
const DOS_TIME = 0;
const DOS_DATE = ((2026 - 1980) << 9) | (12 << 5) | 4;

function zip(files) {
  const chunks = [];
  const central = [];
  let offset = 0;

  for (const { name, data } of files) {
    const nameBuf = Buffer.from(name, 'utf8');
    const crc = crc32(data);
    const deflated = deflateRawSync(data, { level: 9 });
    const stored = deflated.length >= data.length;
    const body = stored ? data : deflated;
    const method = stored ? 0 : 8;

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);          // version needed
    local.writeUInt16LE(0x0800, 6);      // UTF-8 names
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(DOS_TIME, 10);
    local.writeUInt16LE(DOS_DATE, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);

    chunks.push(local, nameBuf, body);

    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(20, 4);          // version made by
    entry.writeUInt16LE(20, 6);          // version needed
    entry.writeUInt16LE(0x0800, 8);
    entry.writeUInt16LE(method, 10);
    entry.writeUInt16LE(DOS_TIME, 12);
    entry.writeUInt16LE(DOS_DATE, 14);
    entry.writeUInt32LE(crc, 16);
    entry.writeUInt32LE(body.length, 20);
    entry.writeUInt32LE(data.length, 24);
    entry.writeUInt16LE(nameBuf.length, 28);
    entry.writeUInt16LE(0, 30);          // extra
    entry.writeUInt16LE(0, 32);          // comment
    entry.writeUInt16LE(0, 34);          // disk
    entry.writeUInt16LE(0, 36);          // internal attrs
    entry.writeUInt32LE(0, 38);          // external attrs
    entry.writeUInt32LE(offset, 42);
    central.push(entry, nameBuf);

    offset += local.length + nameBuf.length + body.length;
  }

  const centralBuf = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(centralBuf.length, 12);
  end.writeUInt32LE(offset, 16);
  end.writeUInt16LE(0, 20);

  return Buffer.concat([...chunks, centralBuf, end]);
}

/* -------------------------------------------------------------------- build */

function build(target) {
  const spec = TARGETS[target];
  if (!spec) throw new Error(`unknown target: ${target} (expected ${Object.keys(TARGETS).join(' or ')})`);

  const outDir = join(DIST, target);
  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(outDir, { recursive: true });

  for (const rel of SHARED) copyInto(rel, outDir);

  for (const [from, to] of spec.overlay) {
    const dest = join(outDir, to);
    mkdirSync(dirname(dest), { recursive: true });
    writeFileSync(dest, readFileSync(join(ROOT, from)));
  }

  const manifest = validateManifest(outDir);

  /* manifest.json first, then everything else alphabetically: unpacking the zip
   * gives a folder that is immediately loadable. */
  const files = walk(outDir)
    .map((abs) => ({ name: relative(outDir, abs).split(sep).join('/'), data: readFileSync(abs) }))
    .sort((a, b) => (a.name === 'manifest.json' ? -1 : b.name === 'manifest.json' ? 1 : a.name.localeCompare(b.name)));

  const zipName = `better-reanime-${target}-${manifest.version}.zip`;
  const zipPath = join(DIST, zipName);
  writeFileSync(zipPath, zip(files));

  /* An .xpi is the same archive; about:debugging's file picker filters on that
   * extension, so ship the twin instead of asking the user to rename a zip. */
  if (target === 'firefox') writeFileSync(join(DIST, zipName.replace(/\.zip$/, '.xpi')), readFileSync(zipPath));

  console.log(`${target.padEnd(8)} v${manifest.version}  ${files.length} files  ${spec.label}`);
  console.log(`         folder  ${relative(ROOT, outDir)}${sep}`);
  console.log(`         zip     ${relative(ROOT, zipPath)}  (${(statSync(zipPath).size / 1024).toFixed(1)} KB)`);
}

const arg = process.argv[2];
const wanted = !arg || arg === 'all' ? Object.keys(TARGETS) : [arg];
for (const target of wanted) build(target);
