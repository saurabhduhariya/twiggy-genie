import { z } from "zod";

const sampleRate = 16_000;
const maxSeconds = 30;
const headerBytes = 44;

export const voiceFormat = {
  path: "/voice/transcriptions",
  contentType: "audio/wav",
  sampleRate,
  maxSeconds,
  headerBytes,
  maxSamples: sampleRate * maxSeconds,
  maxBytes: headerBytes + sampleRate * maxSeconds * 2,
} as const;

export const VoiceTranscript = z.strictObject({ text: z.string().trim().min(1).max(2000) });
export type VoiceTranscript = z.infer<typeof VoiceTranscript>;

// Canonical WAV header for mono, 16-bit, little-endian PCM.
export function voiceWavHeader(dataBytes: number): Uint8Array<ArrayBuffer> {
  const header = new Uint8Array(headerBytes);
  const view = new DataView(header.buffer);
  header.set([82, 73, 70, 70]); // RIFF
  view.setUint32(4, dataBytes + 36, true);
  header.set([87, 65, 86, 69, 102, 109, 116, 32], 8); // WAVEfmt
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  header.set([100, 97, 116, 97], 36); // data
  view.setUint32(40, dataBytes, true);
  return header;
}
