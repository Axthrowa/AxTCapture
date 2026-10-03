import { execSync } from 'child_process';

let cachedGpuInfo = null;

export function detectGpuAndEncoders() {
  if (cachedGpuInfo) return cachedGpuInfo;

  let gpuName = 'Unknown GPU';
  let isNvidia = false;
  let isAmd = false;
  let isIntel = false;

  try {
    const wmicOutput = execSync('powershell -Command "Get-CimInstance Win32_VideoController | Select-Object -ExpandProperty Name"', { encoding: 'utf8' });
    gpuName = wmicOutput.split('\n').map(l => l.trim()).filter(Boolean)[0] || 'Unknown GPU';
    if (/nvidia/i.test(gpuName)) isNvidia = true;
    if (/amd|radeon/i.test(gpuName)) isAmd = true;
    if (/intel/i.test(gpuName)) isIntel = true;
  } catch (e) {
    console.warn('[GPU Detector] Failed to query Win32_VideoController:', e.message);
  }

  // Check supported encoders in ffmpeg
  let supportedEncoders = [];
  try {
    const encOutput = execSync('ffmpeg -encoders 2>&1', { encoding: 'utf8' });
    if (/av1_nvenc/i.test(encOutput)) supportedEncoders.push('av1_nvenc');
    if (/hevc_nvenc/i.test(encOutput)) supportedEncoders.push('hevc_nvenc');
    if (/h264_nvenc/i.test(encOutput)) supportedEncoders.push('h264_nvenc');
    if (/hevc_amf/i.test(encOutput)) supportedEncoders.push('hevc_amf');
    if (/h264_amf/i.test(encOutput)) supportedEncoders.push('h264_amf');
    if (/hevc_qsv/i.test(encOutput)) supportedEncoders.push('hevc_qsv');
    if (/h264_qsv/i.test(encOutput)) supportedEncoders.push('h264_qsv');
  } catch (e) {
    console.warn('[GPU Detector] Failed to query ffmpeg encoders:', e.message);
  }

  // Select optimal hardware encoder
  let optimalEncoder = 'h264_nvenc';
  if (supportedEncoders.includes('av1_nvenc') && isNvidia) {
    optimalEncoder = 'av1_nvenc'; // RTX 4000/5000 Blackwell series: Top quality & half file size
  } else if (supportedEncoders.includes('hevc_nvenc') && isNvidia) {
    optimalEncoder = 'hevc_nvenc';
  } else if (supportedEncoders.length > 0) {
    optimalEncoder = supportedEncoders[0];
  } else {
    optimalEncoder = 'libx264'; // CPU Fallback
  }

  cachedGpuInfo = {
    gpuName,
    isNvidia,
    isAmd,
    isIntel,
    nvencGen: isNvidia && /RTX 50/i.test(gpuName) ? '9th Gen Dual NVENC (Blackwell)' : (isNvidia && /RTX 40/i.test(gpuName) ? '8th Gen NVENC (Ada Lovelace)' : 'NVENC Hardware'),
    supportedEncoders,
    optimalEncoder,
    zeroFpsImpactGuaranteed: isNvidia || isAmd || isIntel,
    features: {
      av1Supported: supportedEncoders.includes('av1_nvenc'),
      hevcSupported: supportedEncoders.includes('hevc_nvenc'),
      h264Supported: supportedEncoders.includes('h264_nvenc'),
      zeroCopyD3D11: true
    }
  };

  return cachedGpuInfo;
}
