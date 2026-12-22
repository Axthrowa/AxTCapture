import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { RESULT, STATE, actionFor } from './autoClipStatus.js';

// Uygulamanın yolladığı değerler Rust tarafındaki alan açıklamasında listelenir.
const listed = (file, field) => {
  const text = fs.readFileSync(new URL(`../../src-tauri/src/${file}`, import.meta.url), 'utf8');
  return text.match(new RegExp(`/// ${field}((?:\\w+ \\| )+\\w+)`))[1].split(' | ');
};

test('uygulamanın yolladığı her durumun ekranda adı vardır', () => {
  assert.deepEqual(Object.keys(STATE).sort(), listed('auto_status.rs', '').sort());
  assert.deepEqual(Object.keys(RESULT).sort(), listed('engine/mod.rs', '.*`result`: ').sort());
});

test('eksik oyunda tek düğme doğru işe gider', () => {
  assert.equal(actionFor('gsi', 'missing'), 'install');
  assert.equal(actionFor('rl_stats', 'missing'), 'install');
  assert.equal(actionFor('warthunder', 'missing'), 'name');
  assert.equal(actionFor('screen', 'untaught'), 'teach');
  for (const state of ['working', 'ready', 'off', 'absent', 'silent']) assert.equal(actionFor('gsi', state), null, state);
});
