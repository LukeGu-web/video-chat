import { speakProactiveLine } from './proactiveSpeech';

describe('speakProactiveLine', () => {
  it('reports speaking before the line is synthesized, so listening stops first', async () => {
    const events: string[] = [];
    await speakProactiveLine('嗨', {
      onSpeaking: (s) => events.push(`speaking=${s}`),
      speak: async () => {
        events.push('speak');
      },
    });
    expect(events).toEqual(['speaking=true', 'speak', 'speaking=false']);
  });

  it('a failed playback still ends speaking: listening must not stay paused', async () => {
    const onSpeaking = jest.fn();
    await expect(
      speakProactiveLine('嗨', {
        onSpeaking,
        speak: async () => {
          throw new Error('OSStatus error 561017449');
        },
      })
    ).rejects.toThrow('561017449');
    expect(onSpeaking).toHaveBeenLastCalledWith(false, '');
  });
});
