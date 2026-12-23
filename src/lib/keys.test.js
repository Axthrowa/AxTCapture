import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { gridMove, slideKey } from './keys.js';

test('ok tuşları ızgarada komşu klibe gider, kenarda durur', () => {
  // 4 sütun, 10 klip: son satırda iki klip var.
  assert.equal(gridMove('ArrowRight', 3, 4, 10), 4);
  assert.equal(gridMove('ArrowLeft', 4, 4, 10), 3);
  assert.equal(gridMove('ArrowDown', 1, 4, 10), 5);
  assert.equal(gridMove('ArrowUp', 5, 4, 10), 1);
  assert.equal(gridMove('ArrowDown', 7, 4, 10), 9, 'alt satır kısaysa son klip');
  for (const [key, at] of [['ArrowLeft', 0], ['ArrowUp', 2], ['ArrowRight', 9], ['ArrowDown', 8]]) assert.equal(gridMove(key, at, 4, 10), null, key);
  assert.equal(gridMove('Enter', 1, 4, 10), null);
});

test('kaydırıcı tuşları sınırların içinde kalır', () => {
  const range = { min: 2, max: 10, step: 0.5, page: 5 };
  assert.equal(slideKey('ArrowRight', 4, range), 4.5);
  assert.equal(slideKey('ArrowLeft', 2.2, range), 2);
  assert.equal(slideKey('PageUp', 8, range), 10);
  assert.equal(slideKey('PageDown', 8, range), 3);
  assert.deepEqual([slideKey('Home', 5, range), slideKey('End', 5, range)], [2, 10]);
  assert.equal(slideKey('a', 5, range), null);
});

const channel = (v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const light = (rgb) => rgb.reduce((sum, v, i) => sum + channel(v / 255) * [0.2126, 0.7152, 0.0722][i], 0);
const contrast = (a, b) => (Math.max(light(a), light(b)) + 0.05) / (Math.min(light(a), light(b)) + 0.05);
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));

test('en soluk yazılar koyu yüzeylerde okunur (4,5:1) ve daha soluğu kullanılmaz', () => {
  for (const surface of ['#0e0e10', '#18181b', '#1c1c1f']) {
    const back = hex(surface);
    assert.ok(contrast(hex('#9898a0'), back) >= 4.5, `gray-400 ${surface}`);
    assert.ok(contrast(back.map((v) => v * 0.5 + 255 * 0.5), back) >= 4.5, `white/50 ${surface}`);
  }
  // white/20 ve /25 yalnızca süstür (yer tutucu simge, ayraç).
  const root = new URL('../', import.meta.url);
  const faint = fs.readdirSync(root, { recursive: true }).filter((f) => f.endsWith('.jsx')).flatMap((f) =>
    (fs.readFileSync(new URL(f.replaceAll('\\', '/'), root), 'utf8').match(/text-(white\/(30|35|40|45)|gray-(500|600|700))\b/g) || []).map((c) => `${f}: ${c}`));
  assert.deepEqual(faint, []);
});
