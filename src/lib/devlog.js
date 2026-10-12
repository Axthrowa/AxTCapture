// Geliştirme sürümünde ön yüz hatalarını ve WebGL durumunu uygulama çıktısına (terminal) yazar.
// Yayın sürümünde hiçbir şey yapmaz.
import { invoke } from '@tauri-apps/api/core';

export function installDevLog() {
  if (!import.meta.env.DEV || typeof window === 'undefined' || !('__TAURI_INTERNALS__' in window)) return;
  const send = (level, parts) => {
    const message = parts.map((p) => (p instanceof Error ? `${p.message}\n${p.stack || ''}` : typeof p === 'object' ? safe(p) : String(p))).join(' ');
    invoke('frontend_log', { level, message }).catch(() => {});
  };
  const safe = (v) => { try { return JSON.stringify(v); } catch (e) { return String(v); } };
  const orig = console.error.bind(console);
  console.error = (...args) => { orig(...args); send('error', args); };
  const warn = console.warn.bind(console);
  console.warn = (...args) => { warn(...args); send('warn', args); };
  window.addEventListener('error', (e) => send('error', [e.message, e.filename, e.lineno]));
  window.addEventListener('unhandledrejection', (e) => send('error', ['unhandled', e.reason]));
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2');
    if (!gl) send('gl', ['webgl2 yok']);
    else {
      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
      const renderer = dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
      const s = gl.createShader(gl.VERTEX_SHADER);
      send('gl', [`renderer=${renderer}`, `lost=${gl.isContextLost()}`, `shader=${!!s}`]);
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    }
  } catch (e) { send('gl', ['probe hata', e]); }
}
