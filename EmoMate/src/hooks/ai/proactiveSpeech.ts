/**
 * One line she says on her own (silence prompts, greetings), without a Claude call.
 *
 * Speaking is reported before synthesis starts: it is what pauses continuous listening,
 * and playback must not start while the mic still records. It is always reported over at
 * the end, also when playback fails (no onItemEnd then): otherwise listening stays paused.
 */
export async function speakProactiveLine(
  content: string,
  deps: {
    onSpeaking: (speaking: boolean, segment: string) => void;
    /** Synthesizes and plays the line; resolves when playback is over */
    speak: () => Promise<void>;
  }
): Promise<void> {
  deps.onSpeaking(true, content);
  try {
    await deps.speak();
  } finally {
    deps.onSpeaking(false, '');
  }
}
