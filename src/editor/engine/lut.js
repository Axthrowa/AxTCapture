// .cube (3D LUT) okuma. Adobe sırası: R en hızlı değişir. Değerler 0..1 float32 olarak saklanır.

export const LUT_FRAG = `uniform sampler3D uLut; uniform float uAmount; uniform float uLutSize;
void main(){
  vec4 c = unpre(texture(uTex, vUv));
  float s = max(uLutSize, 2.0);
  vec3 p = clamp(c.rgb, 0.0, 1.0) * ((s - 1.0) / s) + (0.5 / s);
  vec3 mapped = texture(uLut, p).rgb;
  outColor = pre(vec4(mix(c.rgb, mapped, clamp(uAmount, 0.0, 1.0)), c.a));
}`;

function bytesToB64(bytes) {
  let s = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    s += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(s);
}

export function b64ToBytes(data) {
  const bin = atob(data);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function parseCube(text) {
  const lines = String(text || '').split(/\r?\n/);
  let size = 0;
  let title = '';
  const values = [];
  let domainMin = [0, 0, 0];
  let domainMax = [1, 1, 1];
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const head = line.split(/\s+/)[0];
    if (head === 'TITLE') title = line.slice(5).trim().replace(/^"|"$/g, '');
    else if (head === 'LUT_3D_SIZE') size = parseInt(line.split(/\s+/)[1], 10);
    else if (head === 'LUT_1D_SIZE') throw new Error('Yalnızca 3D .cube dosyaları açılır.');
    else if (head === 'DOMAIN_MIN') domainMin = line.split(/\s+/).slice(1, 4).map(Number);
    else if (head === 'DOMAIN_MAX') domainMax = line.split(/\s+/).slice(1, 4).map(Number);
    else if (/^-?\d/.test(line)) {
      const p = line.split(/\s+/).slice(0, 3).map(Number);
      if (p.length === 3 && p.every((n) => Number.isFinite(n))) values.push(p[0], p[1], p[2]);
    }
  }
  if (!Number.isInteger(size) || size < 2 || size > 64) throw new Error('LUT boyutu 2 ile 64 arasında olmalı.');
  const off = [...domainMin, ...domainMax].some((n, i) => Math.abs(n - (i < 3 ? 0 : 1)) > 0.02);
  if (off) throw new Error('Bu LUT’un renk aralığı 0–1 değil; önce 0–1 alana çevir.');
  if (values.length !== size * size * size * 3) throw new Error('LUT tablosu eksik veya boyutuyla uyuşmuyor.');
  const floats = new Float32Array(values);
  return {
    title: title || 'LUT',
    size,
    data: bytesToB64(new Uint8Array(floats.buffer)),
  };
}
