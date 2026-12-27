import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { IconButton } from "../components";

export function useVoicePlayback(conversationId: string | null) {
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const active = useRef<SpeechSynthesisUtterance | null>(null);

  const cancel = useCallback(() => {
    if (!active.current) return;
    active.current = null;
    window.speechSynthesis.cancel();
  }, []);

  const previousConversation = useRef(conversationId);
  useLayoutEffect(() => {
    window.speechSynthesis?.getVoices();
    if (previousConversation.current === conversationId) return cancel;
    previousConversation.current = conversationId;
    setSpeakingId(null);
    setMessage("");
    return cancel;
  }, [cancel, conversationId]);

  function stop() {
    cancel();
    setSpeakingId(null);
    setMessage("");
  }

  function toggle(id: string, text: string) {
    stop();
    if (speakingId === id) return;
    const engine = window.speechSynthesis;
    if (!engine || typeof SpeechSynthesisUtterance === "undefined") {
      setMessage("Read aloud is unavailable in this browser.");
      return;
    }
    const language = /\p{Script=Devanagari}/u.test(text) ? "hi" : "en";
    const voices = engine.getVoices().filter((voice) =>
      voice.localService && voice.lang.toLowerCase().split(/[-_]/)[0] === language,
    );
    const voice = voices.find((voice) => voice.lang.toLowerCase() === `${language}-in`) ?? voices[0];
    if (!voice) {
      setMessage(`No local ${language === "hi" ? "Hindi" : "English"} voice is available for read aloud.`);
      return;
    }
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.voice = voice;
    utterance.lang = voice.lang;
    utterance.onend = () => {
      if (active.current === utterance) stop();
    };
    utterance.onerror = () => {
      if (active.current !== utterance) return;
      stop();
      setMessage("Could not read this response aloud.");
    };
    active.current = utterance;
    setSpeakingId(id);
    try {
      engine.speak(utterance);
    } catch {
      stop();
      setMessage("Could not read this response aloud.");
    }
  }

  return { speakingId, message, toggle, stop };
}

export function VoiceIcon({ kind }: { kind: "microphone" | "speaker" | "stop" }) {
  return (
    <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      {kind === "microphone" ? (
        <>
          <rect x="9" y="3" width="6" height="12" rx="3" />
          <path d="M5 11a7 7 0 0 0 14 0M12 18v3m-3 0h6" />
        </>
      ) : kind === "speaker" ? (
        <path d="M3 9v6h4l5 4V5L7 9H3Zm13 0a4 4 0 0 1 0 6m2.5-8.5a7.7 7.7 0 0 1 0 11" />
      ) : (
        <rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor" />
      )}
    </svg>
  );
}

export function ReadAloudButton({
  speaking, disabled, onToggle,
}: { speaking: boolean; disabled: boolean; onToggle: () => void }) {
  return (
    <IconButton
      label={speaking ? "Stop speaking" : "Read response aloud"}
      variant="ghost"
      disabled={disabled}
      onClick={onToggle}
    >
      <VoiceIcon kind={speaking ? "stop" : "speaker"} />
    </IconButton>
  );
}
