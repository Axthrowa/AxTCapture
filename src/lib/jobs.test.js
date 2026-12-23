import test from 'node:test';
import assert from 'node:assert/strict';
import { overall, sortJobs, stateText } from './jobs.js';

const job = (id, state, value = null, detail = '') => ({ id, kind: 'export', title: `iş ${id}`, state, value, detail });

test('süren işler üstte, bitenler yeniden eskiye', () => {
  const list = [job(1, 'done', 1), job(2, 'running'), job(3, 'failed'), job(4, 'running')];
  assert.deepEqual(sortJobs(list).map((j) => j.id), [2, 4, 3, 1]);
});

test('genel ilerleme süresi bilinen işlerin ortalaması; hiçbiri bilinmiyorsa yok', () => {
  assert.equal(overall([job(1, 'running', 0.2), job(2, 'running', 0.6), job(3, 'running'), job(4, 'done', 1)]), 0.4);
  assert.equal(overall([job(1, 'running')]), null);
  assert.equal(overall([job(1, 'done', 1)]), null);
});

test('iş durumu yazıyla söylenir', () => {
  assert.equal(stateText(job(1, 'running', 0.426)), '%43');
  assert.equal(stateText(job(1, 'running')), 'Sürüyor');
  assert.equal(stateText(job(1, 'done', 1)), 'Bitti');
  assert.equal(stateText(job(1, 'cancelled', 0.3)), 'İptal edildi');
  assert.equal(stateText(job(1, 'failed', 0.3, 'disk dolu')), 'Başarısız');
});
