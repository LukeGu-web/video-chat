/**
 * One line she says on her own (silence prompts, greetings), without a Claude call.
 *
 * Speaking is reported before synthesis starts: it is what pauses continuous listening.
 * Playback must not start while the mic still records (OSStatus 561017449), so the line
 * waits for the recognizer to stop first (bounded by waitMicOff's own timeout). Speaking is
 * always reported over at the end, also when playback fails (no onItemEnd then):
 * otherwise listening stays paused.
 */
export async function speakProactiveLine(
  content: string,
  deps: {
    onSpeaking: (speaking: boolean, segment: string) => void;
    /** Resolves once the mic stopped recording (false: gave up waiting) */
    waitMicOff: () => Promise<boolean>;
    /** Synthesizes and plays the line; resolves when playback is over */
    speak: () => Promise<void>;
  }
): Promise<void> {
  deps.onSpeaking(true, content);
  try {
    await deps.waitMicOff();
    await deps.speak();
  } finally {
    deps.onSpeaking(false, '');
  }
}
