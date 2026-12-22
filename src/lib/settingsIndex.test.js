import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { ADVANCED_SECTIONS, SECTION_LABEL, SETTINGS, hiddenIn, isAdvanced, searchSettings } from './settingsIndex.js';

const dir = new URL('../pages/settings/', import.meta.url);
const sources = fs.readdirSync(dir).filter((f) => f.endsWith('.jsx')).map((f) => [f, fs.readFileSync(new URL(f, dir), 'utf8')]);
const titles = (query) => searchSettings(query).map((s) => s.title);

test('ekrandaki her ayar satırı aramada bulunur', () => {
  const known = new Set(SETTINGS.map((s) => s.title));
  const missing = sources.flatMap(([file, text]) => [...text.matchAll(/<Row\s+title="([^"]*)"/g)].filter((m) => !known.has(m[1])).map((m) => `${file}: ${m[1]}`));
  assert.deepEqual(missing, []);
});

test('aramadaki her ayar ekranda vardır ve bir sayfaya gider', () => {
  const all = sources.map(([, text]) => text).join('\n');
  assert.deepEqual(SETTINGS.filter((s) => !all.includes(s.title) || !SECTION_LABEL[s.section]).map((s) => s.title), []);
});

test('Türkçe harf ve büyük-küçük farkı aramayı bozmaz', () => {
  for (const query of ['klip kısayolu', 'KLIP KISAYOLU', 'klip kisayolu', 'KLİP KISAYOLU']) assert.equal(titles(query)[0], 'Klip kısayolu', query);
});

test('ayar başka adla da bulunur, adı tutan önce gelir', () => {
  assert.ok(titles('fps').includes('Kare hızı'));
  assert.ok(titles('otomatik sil').includes('Şu kadar gün sonra sil'));
  assert.equal(titles('mikrofon')[0], 'Mikrofon');
});

test('boş ya da karşılığı olmayan arama sonuç vermez', () => {
  assert.deepEqual(titles('  '), []);
  assert.deepEqual(titles('zzzz'), []);
});

test('Basit görünüm yalnızca gelişmiş satırları saklar', () => {
  assert.equal(isAdvanced('quality', 'Kodlayıcı'), true);
  assert.equal(isAdvanced('hotkeys', 'Klip kısayolu'), false);
  assert.equal(hiddenIn('quality'), SETTINGS.filter((s) => s.section === 'quality' && s.advanced).length);
  // Tümüyle gelişmiş bir sayfa açıldığında satırları eksik görünmez.
  for (const section of ADVANCED_SECTIONS) assert.equal(hiddenIn(section), 0, section);
});
