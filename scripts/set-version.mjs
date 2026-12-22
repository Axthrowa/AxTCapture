// Uygulama sürümünü tek komutla her yerde günceller ya da denetler.
//
//   node scripts/set-version.mjs 2.8.0          sürümü yaz
//   node scripts/set-version.mjs --check        tüm dosyalar aynı sürümde mi
//   node scripts/set-version.mjs --check 2.8.0  ...ve bu sürüm mü (release.yml etiketle karşılaştırır)
//
// Dosyalar metin olarak, yalnızca sürüm alanı değiştirilerek yazılır; biçim ve satır sonları korunur.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SEMVER = /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/;

// Her alan: dosya, sürümü yakalayan desen (1. grup önek, 2. grup sürüm). Desen tam bir kez eşleşmeli.
const FIELDS = [
  ['package.json', /^(\{\s*"name":\s*"[^"]*",\s*"version":\s*")([^"]+)/],
  ['package-lock.json', /^(\{\s*"name":\s*"[^"]*",\s*"version":\s*")([^"]+)/, true],
  ['package-lock.json', /("":\s*\{\s*"name":\s*"[^"]*",\s*"version":\s*")([^"]+)/, true],
  ['src-tauri/Cargo.toml', /(\[package\]\r?\nname = "[^"]*"\r?\nversion = ")([^"]+)/],
  ['src-tauri/Cargo.lock', /(\nname = "axt-capture"\r?\nversion = ")([^"]+)/],
  ['src-tauri/tauri.conf.json', /^(\{[^{]*?"version":\s*")([^"]+)/],
];

function read(file, optional) {
  const full = path.join(root, file);
  if (!fs.existsSync(full)) {
    if (optional) return null;
    throw new Error(`${file} bulunamadı`);
  }
  return fs.readFileSync(full, 'utf8');
}

function current() {
  return FIELDS.flatMap(([file, pattern, optional]) => {
    const text = read(file, optional);
    if (text === null) return [];
    const match = text.match(pattern);
    if (!match) throw new Error(`${file}: sürüm alanı bulunamadı`);
    return [[file, match[2]]];
  });
}

function write(version) {
  const texts = new Map();
  for (const [file, pattern, optional] of FIELDS) {
    const text = texts.get(file) ?? read(file, optional);
    if (text === null) continue;
    if (!pattern.test(text)) throw new Error(`${file}: sürüm alanı bulunamadı`);
    texts.set(file, text.replace(pattern, `$1${version}`));
  }
  // Önce hepsi hazırlanır, sonra yazılır: bir desen tutmazsa hiçbir dosya yarım kalmaz.
  for (const [file, text] of texts) fs.writeFileSync(path.join(root, file), text);
}

const args = process.argv.slice(2);
try {
  if (args[0] === '--check') {
    const want = args[1];
    if (want !== undefined && !SEMVER.test(want)) throw new Error(`geçersiz sürüm: ${want}`);
    const found = current();
    const expected = want ?? found[0][1];
    const wrong = found.filter(([, v]) => v !== expected);
    for (const [file, v] of found) console.log(`${v === expected ? 'ok ' : 'FARKLI'} ${file}: ${v}`);
    if (wrong.length) throw new Error(`sürümler ${expected} ile uyuşmuyor`);
    console.log(`Sürüm: ${expected}`);
  } else if (args.length === 1 && SEMVER.test(args[0])) {
    write(args[0]);
    for (const [file, v] of current()) console.log(`${file}: ${v}`);
  } else {
    throw new Error('kullanım: node scripts/set-version.mjs <x.y.z> | --check [x.y.z]');
  }
} catch (err) {
  console.error(`set-version: ${err.message}`);
  process.exit(1);
}
