import { useCallback, useLayoutEffect, useRef, useState } from "react";
import type { TwiggyTransport } from "@twiggy/contracts";
import { voiceFormat, voiceWavHeader } from "@twiggy/contracts/voice";
import { normalizeError } from "../auth/errors";

type VoiceState = "idle" | "requesting" | "recording" | "transcribing";
type Recording = {
  abort: AbortController;
  stream?: MediaStream;
  recorder?: MediaRecorder;
  timer?: ReturnType<typeof setTimeout>;
  stopping?: boolean;
};

function stopTracks(stream?: MediaStream) {
  for (const track of stream?.getTracks() ?? []) track.stop();
}

async function encodeWav(recorded: Blob, signal: AbortSignal) {
  const decoder = new OfflineAudioContext(1, 1, voiceFormat.sampleRate);
  const data = await recorded.arrayBuffer();
  signal.throwIfAborted();
  const audio = await decoder.decodeAudioData(data);
  signal.throwIfAborted();
  const samples = Math.min(audio.length, voiceFormat.maxSamples);
  if (samples === 0) throw new Error("Empty recording");
  const channels = Array.from({ length: audio.numberOfChannels }, (_, i) =>
    audio.getChannelData(i),
  );
  const pcm = new DataView(new ArrayBuffer(samples * 2));
  for (let sample = 0; sample < samples; sample++) {
    let sum = 0;
    for (const channel of channels) sum += channel[sample] ?? 0;
    const level = Math.max(-1, Math.min(1, sum / channels.length));
    pcm.setInt16(sample * 2, Math.round(level * (level < 0 ? 32768 : 32767)), true);
  }
  return new Blob([voiceWavHeader(pcm.byteLength), pcm.buffer], { type: voiceFormat.contentType });
}

export function useVoiceInput(
  transcribe: TwiggyTransport["transcribeVoice"],
  conversationId: string | null,
  disabled: boolean,
  onTranscript: (text: string) => void,
) {
  const [state, setState] = useState<VoiceState>("idle");
  const [message, setMessage] = useState("");
  const active = useRef<Recording | null>(null);
  const supported =
    typeof MediaRecorder !== "undefined" &&
    typeof OfflineAudioContext !== "undefined" &&
    Boolean(navigator.mediaDevices?.getUserMedia);

  const discard = useCallback(() => {
    const recording = active.current;
    if (!recording) return;
    active.current = null;
    recording.abort.abort();
    clearTimeout(recording.timer);
    const recorder = recording.recorder;
    if (recorder) {
      recorder.ondataavailable = recorder.onstop = recorder.onerror = null;
      if (recorder.state !== "inactive") recorder.stop();
    }
    stopTracks(recording.stream);
  }, []);

  const previous = useRef({ conversationId, disabled, transcribe });
  useLayoutEffect(() => {
    const last = previous.current;
    if (
      last.conversationId === conversationId &&
      last.disabled === disabled &&
      last.transcribe === transcribe
    )
      return;
    previous.current = { conversationId, disabled, transcribe };
    discard();
    setState("idle");
    setMessage("");
  }, [conversationId, disabled, discard, transcribe]);
  useLayoutEffect(() => discard, [discard]);

  function cancel() {
    discard();
    setState("idle");
    setMessage("Recording cancelled.");
  }

  function fail(message: string) {
    discard();
    setState("idle");
    setMessage(message);
  }

  function stop() {
    const recording = active.current;
    if (recording?.recorder?.state !== "recording") return;
    recording.stopping = true;
    clearTimeout(recording.timer);
    recording.recorder.stop();
    stopTracks(recording.stream);
    delete recording.stream;
    setState("transcribing");
  }

  async function start() {
    if (!transcribe || !supported || disabled || active.current) return;
    const recording: Recording = { abort: new AbortController() };
    active.current = recording;
    setState("requesting");
    setMessage("");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1 } });
      if (active.current !== recording) {
        stopTracks(stream);
        return;
      }
      recording.stream = stream;
      const mimeType = ["audio/webm;codecs=opus", "audio/ogg;codecs=opus", "audio/mp4"].find(
        (type) => MediaRecorder.isTypeSupported(type),
      );
      const recorder = new MediaRecorder(stream, {
        audioBitsPerSecond: 32_000,
        ...(mimeType ? { mimeType } : {}),
      });
      recording.recorder = recorder;
      const chunks: Blob[] = [];
      let bytes = 0;
      recorder.ondataavailable = ({ data }) => {
        if (active.current !== recording || !data.size) return;
        bytes += data.size;
        if (bytes > voiceFormat.maxBytes) {
          fail("Recording is too large. Try a shorter clip.");
          return;
        }
        chunks.push(data);
      };
      recorder.onerror = () => fail("Recording failed. Check your microphone and try again.");
      recorder.onstop = async () => {
        if (active.current !== recording) return;
        if (!recording.stopping || chunks.length === 0) {
          fail("No audio was recorded. Check your microphone and try again.");
          return;
        }
        const clip = new Blob(chunks, { type: recorder.mimeType });
        chunks.length = 0;
        const signal = recording.abort.signal;
        try {
          const audio = await encodeWav(clip, signal);
          const transcript = await transcribe(audio, signal);
          if (active.current !== recording) return;
          onTranscript(transcript.text);
          discard();
          setState("idle");
          setMessage("Transcript added. Review it before sending.");
        } catch (error) {
          if (active.current !== recording) return;
          const failure = normalizeError(error);
          const message =
            failure.kind === "api" && ["NO_SPEECH", "RATE_LIMITED"].includes(failure.code)
              ? failure.message
              : "Could not transcribe the recording. Try again or type your message.";
          fail(message);
        }
      };
      recorder.start(250);
      recording.timer = setTimeout(stop, voiceFormat.maxSeconds * 1000);
      setState("recording");
    } catch (error) {
      if (active.current !== recording) return;
      const denied = error instanceof DOMException && error.name === "NotAllowedError";
      fail(
        denied
          ? "Microphone access was denied. Allow it in your browser settings to record."
          : "Could not start recording. Check that a microphone is connected.",
      );
    }
  }

  return { state, message, supported, start, stop, cancel };
}
