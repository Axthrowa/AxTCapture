import { readFileSync } from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { encoderLabel, QUALITY_PRESETS, qualityWarnings } from './quality.js';

const texts = (options) => qualityWarnings(options).map((w) => w.text);
const lowRate = (options) => texts(options).some((t) => t.startsWith('Bit hızı'));

test('bit hızı uyarısı kodeğe göre verilir', () => {
  // docs/OLCUM.md: 1080p60, VMAF 85 sınırı H.264'te ~5,6, HEVC'de ~3,3, AV1'de ~2,6 Mbps.
  assert.ok(lowRate({ encoder: 'h264_nvenc', mbps: 5 }));
  assert.ok(!lowRate({ encoder: 'h264_nvenc', mbps: 6 }));
  assert.ok(lowRate({ encoder: 'hevc_nvenc', mbps: 3 }));
  assert.ok(!lowRate({ encoder: 'hevc_nvenc', mbps: 4 }));
  assert.ok(!lowRate({ encoder: 'av1_nvenc', mbps: 3 }));
  assert.match(texts({ encoder: 'h264_amf', mbps: 3 })[0], /en az 9 Mbps/);
  assert.match(texts({ encoder: 'hevc_qsv', mbps: 3 })[0], /en az 5 Mbps/);
});

test('yüksek bit hızı sınırı uyarı vermez: boyutu kalite belirler', () => {
  for (const encoder of ['h264_nvenc', 'hevc_nvenc', 'av1_nvenc']) assert.deepEqual(texts({ encoder, mbps: 100 }), []);
});

test('yazılım kodlayıcıda bit hızı değil işlemci uyarısı çıkar', () => {
  for (const encoder of ['libx264', 'h264_mf']) {
    assert.ok(!lowRate({ encoder, mbps: 3 }), encoder);
    assert.equal(qualityWarnings({ encoder })[0].level, 'warn', encoder);
    assert.equal(qualityWarnings({ encoder, resolution: '2560x1440' })[0].level, 'bad', encoder);
  }
});

test('kodlayıcı bilinmeden bit hızı uyarısı verilmez', () => {
  assert.deepEqual(texts({ encoder: '', mbps: 3 }), []);
});

test('hazır ayarlar kendi bit hızından uyarmaz', () => {
  for (const { id, resolution, fps, mbps } of QUALITY_PRESETS.filter((p) => p.resolution)) {
    for (const encoder of ['h264_nvenc', 'hevc_amf', 'av1_qsv']) assert.ok(!lowRate({ resolution, fps, mbps, encoder }), `${id} ${encoder}`);
  }
});

test('hazır ayarların kalitesi kayıt tarafındakiyle aynıdır', () => {
  const rust = readFileSync(new URL('../../src-tauri/src/models.rs', import.meta.url), 'utf8');
  for (const { id, cq } of QUALITY_PRESETS.filter((p) => p.cq)) assert.match(rust, new RegExp(`"${id}" => ${cq},`), id);
});

test('deneme sonucu kodlayıcı adıyla gösterilir', () => {
  assert.equal(encoderLabel('hevc_nvenc'), 'GPU · NVIDIA HEVC (NVENC)');
  assert.equal(encoderLabel('libx264'), 'CPU · Yazılım H.264');
  assert.equal(encoderLabel('h264_mf'), 'CPU · Yazılım H.264');
});
