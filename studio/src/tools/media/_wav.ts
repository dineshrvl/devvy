/** WAV writer (16-bit, 24-bit and 32-bit float) and a small reader used for file details and tests. */
import type { Pcm } from './_dsp';

export type WavDepth = 16 | 24 | 32;

/** Interleave the channels and write a RIFF/WAVE file: 16 or 24-bit PCM, or 32-bit float. Values outside -1..1 are clipped for PCM. */
export function encodeWav(p: Pcm, depth: WavDepth = 16): Uint8Array {
  const channels = p.channels.length;
  if (!channels) throw new Error('There is no audio to save.');
  const n = p.channels[0].length, bytes = depth / 8;
  const dataBytes = n * channels * bytes;
  if (dataBytes > 0xffffffff - 44) throw new Error('This audio is too long for a WAV file (4 GB limit).');
  const buf = new ArrayBuffer(44 + dataBytes);
  const v = new DataView(buf);
  const ascii = (at: number, s: string) => { for (let i = 0; i < s.length; i++) v.setUint8(at + i, s.charCodeAt(i)); };
  const rate = Math.round(p.sampleRate);
  ascii(0, 'RIFF'); v.setUint32(4, 36 + dataBytes, true); ascii(8, 'WAVE');
  ascii(12, 'fmt '); v.setUint32(16, 16, true);
  v.setUint16(20, depth === 32 ? 3 : 1, true);    // 1 = PCM, 3 = IEEE float
  v.setUint16(22, channels, true);
  v.setUint32(24, rate, true);
  v.setUint32(28, rate * channels * bytes, true); // bytes per second
  v.setUint16(32, channels * bytes, true);        // bytes per frame
  v.setUint16(34, depth, true);
  ascii(36, 'data'); v.setUint32(40, dataBytes, true);
  if (depth === 32) {
    const out = new Float32Array(buf, 44, n * channels);
    for (let ch = 0; ch < channels; ch++) { const src = p.channels[ch]; for (let i = 0, o = ch; i < n; i++, o += channels) out[o] = src[i] || 0; }
  } else if (depth === 24) {
    const out = new Uint8Array(buf, 44);
    for (let ch = 0; ch < channels; ch++) {
      const src = p.channels[ch];
      for (let i = 0, o = ch * 3; i < n; i++, o += channels * 3) {
        const s = src[i] < -1 ? -1 : src[i] > 1 ? 1 : src[i] || 0;
        const q = s < 0 ? Math.round(s * 8388608) : Math.round(s * 8388607);
        out[o] = q & 255; out[o + 1] = (q >> 8) & 255; out[o + 2] = (q >> 16) & 255;
      }
    }
  } else {
    const out = new Int16Array(buf, 44, n * channels);
    for (let ch = 0; ch < channels; ch++) {
      const src = p.channels[ch];
      for (let i = 0, o = ch; i < n; i++, o += channels) {
        const s = src[i] < -1 ? -1 : src[i] > 1 ? 1 : src[i] || 0;
        out[o] = s < 0 ? Math.round(s * 32768) : Math.round(s * 32767);
      }
    }
  }
  return new Uint8Array(buf);
}

export const wavBlob = (p: Pcm, depth: WavDepth = 16): Blob => new Blob([encodeWav(p, depth) as BlobPart], { type: 'audio/wav' });

export interface WavInfo { format: number; channels: number; sampleRate: number; bitsPerSample: number; dataOffset: number; dataBytes: number }

/** Read the header of a WAV file, or null when the bytes are not a WAV file. */
export function wavInfo(bytes: Uint8Array): WavInfo | null {
  if (bytes.length < 12) return null;
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = (at: number) => String.fromCharCode(bytes[at], bytes[at + 1], bytes[at + 2], bytes[at + 3]);
  if (tag(0) !== 'RIFF' || tag(8) !== 'WAVE') return null;
  let info: Omit<WavInfo, 'dataOffset' | 'dataBytes'> | null = null;
  for (let at = 12; at + 8 <= bytes.length;) {
    const id = tag(at), size = v.getUint32(at + 4, true);
    if (id === 'fmt ' && at + 24 <= bytes.length) {
      info = { format: v.getUint16(at + 8, true), channels: v.getUint16(at + 10, true), sampleRate: v.getUint32(at + 12, true), bitsPerSample: v.getUint16(at + 22, true) };
    } else if (id === 'data') {
      return info ? { ...info, dataOffset: at + 8, dataBytes: Math.min(size, bytes.length - at - 8) } : null;
    }
    at += 8 + size + (size & 1);
  }
  return info ? { ...info, dataOffset: bytes.length, dataBytes: 0 } : null;
}

/** Decode a 16-bit PCM WAV file. Other WAV flavours are left to the browser's decoder. */
export function decodeWav16(bytes: Uint8Array): Pcm {
  const info = wavInfo(bytes);
  if (!info || info.format !== 1 || info.bitsPerSample !== 16 || !info.channels) throw new Error('Not a 16-bit PCM WAV file.');
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const n = Math.floor(info.dataBytes / (2 * info.channels));
  const channels = Array.from({ length: info.channels }, () => new Float32Array(n));
  for (let i = 0, at = info.dataOffset; i < n; i++) for (let ch = 0; ch < info.channels; ch++, at += 2) channels[ch][i] = v.getInt16(at, true) / 32768;
  return { sampleRate: info.sampleRate, channels };
}
