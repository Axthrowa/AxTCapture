import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { hold, releaseWhenIdle, track } from './idle.js';

function win() {
  let shown = true;
  const watchers = new Set();
  const seen = { released: 0 };
  const stop = releaseWhenIdle({
    ms: 1000,
    isShown: () => shown,
    onShown: (fn) => { watchers.add(fn); return () => watchers.delete(fn); },
    release: () => { seen.released += 1; },
  });
  return { seen, stop, show: (next) => { shown = next; watchers.forEach((fn) => fn(next)); } };
}

test('gizli pencere bekleme süresi dolunca bırakılır, açılırsa bırakılmaz', (t) => {
  mock.timers.enable({ apis: ['setTimeout'] });
  t.after(() => mock.timers.reset());
  const { seen, show, stop } = win();
  mock.timers.tick(5000);
  assert.equal(seen.released, 0);
  show(false);
  mock.timers.tick(900);
  show(true);
  mock.timers.tick(5000);
  assert.equal(seen.released, 0);
  show(false);
  mock.timers.tick(1000);
  assert.equal(seen.released, 1);
  stop();
  mock.timers.tick(5000);
  assert.equal(seen.released, 1);
});

test('kaydedilmemiş iş ya da süren komut varken pencere bırakılmaz', async (t) => {
  mock.timers.enable({ apis: ['setTimeout'] });
  t.after(() => mock.timers.reset());
  const { seen, show, stop } = win();
  t.after(stop);
  const done = hold();
  let finish;
  const job = track(new Promise((_, reject) => { finish = reject; }));
  show(false);
  mock.timers.tick(3000);
  done();
  done(); // ikinci çağrı başka bir işin kaydını silmez
  mock.timers.tick(3000);
  assert.equal(seen.released, 0);
  finish(new Error('olmadı'));
  await assert.rejects(job);
  mock.timers.tick(1000);
  assert.equal(seen.released, 1);
});
