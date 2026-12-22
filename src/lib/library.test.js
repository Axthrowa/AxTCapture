import test from 'node:test';
import assert from 'node:assert/strict';
import { clipKinds, tally, visibleRows } from './library.js';

const marker = (kind) => ({ seconds: 1, kind, label: '' });

test('klibin olay türü hem kendi olayından hem işaretlerinden bulunur', () => {
  assert.deepEqual([...clipKinds({ eventType: 'death', markers: [marker('kill'), marker('kill')] })].sort(), ['death', 'kill']);
});

test('ace, clutch ve headshot öldürme sayılır', () => {
  for (const kind of ['ace', 'clutch', 'headshot']) assert.deepEqual([...clipKinds({ eventType: kind })], ['kill']);
});

test('elle alınan klipte ve yer iminde olay türü yoktur', () => {
  assert.equal(clipKinds({ eventType: 'manual', markers: [marker('bookmark')] }).size, 0);
  assert.equal(clipKinds({}).size, 0);
});

test('sayım çoktan aza sıralanır, boş değer sayılmaz', () => {
  const clips = [{ game: 'A' }, { game: 'B' }, { game: 'B' }, { game: '' }];
  assert.deepEqual(tally(clips, (c) => [c.game]), [['B', 2], ['A', 1]]);
});

test('yalnızca görünen satırlar ve payı çizilir', () => {
  assert.deepEqual(visibleRows({ top: 0, height: 900, rowHeight: 200, rows: 1000, extra: 2 }), [0, 7]);
  assert.deepEqual(visibleRows({ top: 10000, height: 900, rowHeight: 200, rows: 1000, extra: 2 }), [48, 57]);
});

test('listenin dışına kaydırılınca aralık listenin içinde kalır', () => {
  assert.deepEqual(visibleRows({ top: -5000, height: 900, rowHeight: 200, rows: 1000, extra: 2 }), [0, 1]);
  assert.deepEqual(visibleRows({ top: 9e6, height: 900, rowHeight: 200, rows: 1000, extra: 2 }), [999, 1000]);
  assert.deepEqual(visibleRows({ top: 0, height: 900, rowHeight: 200, rows: 3, extra: 2 }), [0, 3]);
});
