export const PCM_SAMPLE_RATE = 24000;
export const PCM_NUM_CHANNELS = 1;
export const PCM_BITS_PER_SAMPLE = 16;

export function base64ToUint8Array(base64: string): Uint8Array {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function uint8ArrayToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

/**
 * Wraps raw 24kHz mono 16-bit little-endian PCM bytes in a standard 44-byte RIFF WAV header.
 */
export function wrapPcmInWav(
  pcmBytes: Uint8Array,
  sampleRate = PCM_SAMPLE_RATE,
  numChannels = PCM_NUM_CHANNELS,
  bitsPerSample = PCM_BITS_PER_SAMPLE
): Uint8Array {
  const byteRate = (sampleRate * numChannels * bitsPerSample) / 8;
  const blockAlign = (numChannels * bitsPerSample) / 8;
  const dataSize = pcmBytes.byteLength;
  const wav = new Uint8Array(44 + dataSize);
  const view = new DataView(wav.buffer);

  writeAscii(view, 0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  writeAscii(view, 8, "WAVE");
  writeAscii(view, 12, "fmt ");
  view.setUint32(16, 16, true); // PCM subchunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
  writeAscii(view, 36, "data");
  view.setUint32(40, dataSize, true);
  wav.set(pcmBytes, 44);

  return wav;
}

function writeAscii(view: DataView, offset: number, text: string) {
  for (let i = 0; i < text.length; i++) {
    view.setUint8(offset + i, text.charCodeAt(i));
  }
}

export interface WavAnalysis {
  durationSec: number;
  peaks: number[];
  sampleRate: number;
  byteSize: number;
}

/**
 * Parses a RIFF WAV buffer directly to extract duration and normalized waveform peaks
 * without requiring an active AudioContext decode pass.
 */
export function analyzeWavBytes(wavBytes: Uint8Array, barCount = 96): WavAnalysis {
  const byteSize = wavBytes.byteLength;
  if (byteSize < 44) {
    return {
      durationSec: 0,
      peaks: new Array(barCount).fill(0.08),
      sampleRate: PCM_SAMPLE_RATE,
      byteSize,
    };
  }

  const view = new DataView(
    wavBytes.buffer,
    wavBytes.byteOffset,
    wavBytes.byteLength
  );

  // Locate 'data' chunk in case extra metadata chunks exist
  let sampleRate = PCM_SAMPLE_RATE;
  let numChannels = 1;
  let bitsPerSample = 16;
  let dataOffset = 44;
  let dataLength = byteSize - 44;

  const isRiff =
    wavBytes[0] === 0x52 &&
    wavBytes[1] === 0x49 &&
    wavBytes[2] === 0x46 &&
    wavBytes[3] === 0x46;

  if (isRiff) {
    let offset = 12;
    while (offset + 8 <= byteSize) {
      const chunkId = String.fromCharCode(
        wavBytes[offset],
        wavBytes[offset + 1],
        wavBytes[offset + 2],
        wavBytes[offset + 3]
      );
      const chunkSize = view.getUint32(offset + 4, true);

      if (chunkId === "fmt " && offset + 24 <= byteSize) {
        numChannels = view.getUint16(offset + 10, true) || 1;
        sampleRate = view.getUint32(offset + 12, true) || PCM_SAMPLE_RATE;
        bitsPerSample = view.getUint16(offset + 22, true) || 16;
      } else if (chunkId === "data") {
        dataOffset = offset + 8;
        dataLength = Math.min(chunkSize, byteSize - dataOffset);
        break;
      }

      offset += 8 + chunkSize + (chunkSize % 2);
    }
  }

  const bytesPerSample = Math.max(1, bitsPerSample / 8);
  const totalFrames = Math.floor(dataLength / (bytesPerSample * numChannels));
  const durationSec = sampleRate > 0 ? totalFrames / sampleRate : 0;

  if (totalFrames <= 0 || bitsPerSample !== 16) {
    return {
      durationSec,
      peaks: new Array(barCount).fill(0.12),
      sampleRate,
      byteSize,
    };
  }

  const rawPeaks = new Array<number>(barCount).fill(0);
  const framesPerBar = Math.max(1, Math.floor(totalFrames / barCount));
  const stride = Math.max(1, Math.floor(framesPerBar / 60));

  for (let b = 0; b < barCount; b++) {
    const startFrame = b * framesPerBar;
    const endFrame = Math.min(totalFrames, startFrame + framesPerBar);
    let maxAmp = 0;

    for (let f = startFrame; f < endFrame; f += stride) {
      const bytePos = dataOffset + f * numChannels * 2;
      if (bytePos + 2 <= byteSize) {
        const sample = Math.abs(view.getInt16(bytePos, true)) / 32768;
        if (sample > maxAmp) maxAmp = sample;
      }
    }
    rawPeaks[b] = maxAmp;
  }

  const maxOverall = Math.max(0.05, ...rawPeaks);
  const peaks = rawPeaks.map((v) =>
    Math.max(0.06, Math.min(1, v / maxOverall))
  );

  return { durationSec, peaks, sampleRate, byteSize };
}

export function formatTimecode(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "00:00.0";
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  const tenths = Math.floor((seconds % 1) * 10);
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(
    2,
    "0"
  )}.${tenths}`;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function downloadWavBytes(wavBytes: Uint8Array, filename: string) {
  const copy = new Uint8Array(wavBytes.byteLength);
  copy.set(wavBytes);
  const blob = new Blob([copy], { type: "audio/wav" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename.endsWith(".wav") ? filename : `${filename}.wav`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Progressive Web Audio PCM streamer for 24kHz mono 16-bit LE chunks.
 */
export class PcmStreamPlayer {
  private ctx: AudioContext;
  private nextStartTime = 0;
  private closed = false;
  private activeSources = new Set<AudioBufferSourceNode>();

  constructor(sampleRate = PCM_SAMPLE_RATE) {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext })
        .webkitAudioContext;
    this.ctx = new AudioCtx({ sampleRate });
    this.nextStartTime = this.ctx.currentTime + 0.05;
  }

  async ensureRunning() {
    if (this.ctx.state === "suspended") {
      await this.ctx.resume();
    }
  }

  enqueuePcmChunk(pcmBytes: Uint8Array) {
    if (this.closed || pcmBytes.byteLength < 2) return;
    const sampleCount = Math.floor(pcmBytes.byteLength / 2);
    const float32 = new Float32Array(sampleCount);
    const view = new DataView(
      pcmBytes.buffer,
      pcmBytes.byteOffset,
      pcmBytes.byteLength
    );

    for (let i = 0; i < sampleCount; i++) {
      float32[i] = view.getInt16(i * 2, true) / 32768;
    }

    const audioBuffer = this.ctx.createBuffer(
      1,
      sampleCount,
      PCM_SAMPLE_RATE
    );
    audioBuffer.copyToChannel(float32, 0);

    const source = this.ctx.createBufferSource();
    source.buffer = audioBuffer;
    source.connect(this.ctx.destination);

    const startAt = Math.max(this.ctx.currentTime + 0.02, this.nextStartTime);
    source.start(startAt);
    this.nextStartTime = startAt + audioBuffer.duration;

    this.activeSources.add(source);
    source.onended = () => {
      this.activeSources.delete(source);
    };
  }

  stop() {
    this.closed = true;
    for (const src of this.activeSources) {
      try {
        src.stop();
      } catch {
        // ignore already stopped
      }
    }
    this.activeSources.clear();
    if (this.ctx.state !== "closed") {
      this.ctx.close().catch(() => {});
    }
  }
}
