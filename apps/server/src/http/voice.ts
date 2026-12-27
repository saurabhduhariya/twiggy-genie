import express from "express";
import type { RequestHandler } from "express";
import { voiceFormat, voiceWavHeader, VoiceTranscript } from "@twiggy/contracts/voice";
import type { Principal } from "../auth/principal.ts";
import { requireScope } from "../auth/principal.ts";
import { HttpError, unavailable } from "./errors.ts";

const minute = 60_000;
const day = 24 * 60 * minute;
const globalMinuteLimit = 8;
const globalDailyLimit = 80;
const userMinuteLimit = 3;
const userDailyLimit = 20;
const maxInFlight = 4;
const rateLimited = () => new HttpError(429, "RATE_LIMITED", "Voice is busy. Try again later.", true);
const invalidAudio = () => new HttpError(400, "INVALID_REQUEST", "Invalid voice recording");

export function groqTranscriber(apiKey: string, fetchAudio: typeof fetch = fetch) {
  return async (audio: Uint8Array<ArrayBuffer>, signal: AbortSignal): Promise<VoiceTranscript> => {
    const body = new FormData();
    body.set("file", new Blob([audio], { type: voiceFormat.contentType }), "recording.wav");
    body.set("model", "whisper-large-v3-turbo");
    body.set("response_format", "json");
    // Language is auto-detected, including recordings with English and Hindi mixed together.
    const response = await fetchAudio("https://api.groq.com/openai/v1/audio/transcriptions", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, Accept: "application/json" },
      body,
      signal: AbortSignal.any([signal, AbortSignal.timeout(12_000)]),
      redirect: "error",
    }).catch(() => {
      throw unavailable();
    });
    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      throw response.status === 429 ? rateLimited() : unavailable();
    }
    const payload: unknown = await response.json().catch(() => {
      throw unavailable();
    });
    const value = payload && typeof payload === "object" && "text" in payload ? payload.text : null;
    if (typeof value === "string" && !value.trim()) {
      throw new HttpError(422, "NO_SPEECH", "No speech was detected. Try recording again.");
    }
    const transcript = VoiceTranscript.safeParse({ text: value });
    if (!transcript.success) throw unavailable();
    return transcript.data;
  };
}

export function voiceRoute(transcribe: ReturnType<typeof groqTranscriber> | undefined): RequestHandler {
  const raw = express.raw({ type: voiceFormat.contentType, limit: voiceFormat.maxBytes, inflate: false });
  let attempts: { actor: string; at: number }[] = [];
  let inFlight = 0;

  function reserve(actor: string) {
    const now = Date.now();
    attempts = attempts.filter(({ at }) => at > now - day);
    const recent = attempts.filter(({ at }) => at > now - minute);
    if (
      recent.length >= globalMinuteLimit ||
      attempts.length >= globalDailyLimit ||
      recent.filter((entry) => entry.actor === actor).length >= userMinuteLimit ||
      attempts.filter((entry) => entry.actor === actor).length >= userDailyLimit
    ) throw rateLimited();
    attempts.push({ actor, at: now });
  }

  return async (req, res) => {
    const principal = res.locals.principal as Principal;
    requireScope(principal, "chat");
    if (Object.keys(req.query).length > 0) throw invalidAudio();
    if (
      req.headersDistinct["content-type"]?.length !== 1 ||
      req.get("Content-Type")?.toLowerCase() !== voiceFormat.contentType ||
      (req.get("Content-Encoding") ?? "identity").toLowerCase() !== "identity"
    ) throw new HttpError(415, "INVALID_REQUEST", "Expected an uncompressed WAV recording");
    if (Number(req.get("Content-Length")) > voiceFormat.maxBytes) {
      throw new HttpError(413, "INVALID_REQUEST", "Request body too large");
    }
    if (!transcribe) throw unavailable();
    if (res.destroyed) return;
    if (inFlight >= maxInFlight) throw rateLimited();

    const pending = new AbortController();
    const disconnect = () => pending.abort();
    res.once("close", disconnect);
    inFlight++;
    const uploadDeadline = setTimeout(() => req.destroy(), 10_000);
    try {
      await new Promise<void>((resolve, reject) =>
        raw(req, res, (error?: unknown) => error ? reject(error) : resolve()),
      );
      clearTimeout(uploadDeadline);
      if (pending.signal.aborted) return;
      const bytes: unknown = req.body;
      if (!Buffer.isBuffer(bytes)) throw invalidAudio();
      const dataBytes = bytes.length - voiceFormat.headerBytes;
      if (
        dataBytes <= 0 || dataBytes % 2 !== 0 ||
        !voiceWavHeader(dataBytes).every((byte, index) => byte === bytes[index])
      ) throw invalidAudio();
      reserve(principal.userId);
      const result = await transcribe(Uint8Array.from(bytes), pending.signal);
      if (!pending.signal.aborted) res.json(result);
    } catch (error) {
      if (!res.destroyed && !pending.signal.aborted) throw error;
    } finally {
      clearTimeout(uploadDeadline);
      res.off("close", disconnect);
      inFlight--;
    }
  };
}
