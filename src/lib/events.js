import { listen } from '@tauri-apps/api/event';

// Dinleyiciyi bırakan işlevi hemen döner. `listen` sonucunu beklemeden bırakılırsa da dinleyici geride kalmaz.
export function onEvent(name, handler) {
  const off = listen(name, handler);
  return () => { off.then((stop) => stop()).catch(() => {}); };
}
