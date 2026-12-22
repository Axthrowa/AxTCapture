// Gizli pencere bir süre sonra kapatılır (bellek boşalır), açılınca yeniden kurulur.
// Kaybolacak bir iş varken kapanmaz: kaydedilmemiş girdi ya da süren komut.

let busy = 0;

// Pencereyi açık tutar; dönen işlev bırakır.
export function hold() {
  let held = true;
  busy += 1;
  return () => {
    if (held) busy -= 1;
    held = false;
  };
}

// Komut bitene kadar pencereyi açık tutar.
export function track(promise) {
  const done = hold();
  promise.then(done, done);
  return promise;
}

export function releaseWhenIdle({ ms, isShown, onShown, release }) {
  let timer;
  const arm = () => {
    clearTimeout(timer);
    if (!isShown()) timer = setTimeout(tick, ms);
  };
  const tick = () => {
    if (!busy) release();
    arm(); // meşgulse ya da pencere kapanmadıysa sonra yeniden dener
  };
  const stop = onShown(arm);
  return () => { clearTimeout(timer); stop(); };
}
