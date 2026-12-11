import { speakProactiveLine } from './proactiveSpeech';

describe('speakProactiveLine', () => {
  it('reports speaking, waits for the mic to stop, then speaks', async () => {
    const events: string[] = [];
    await speakProactiveLine('嗨', {
      onSpeaking: (s) => events.push(`speaking=${s}`),
      waitMicOff: async () => {
        events.push('mic off');
        return true;
      },
      speak: async () => {
        events.push('speak');
      },
    });
    expect(events).toEqual(['speaking=true', 'mic off', 'speak', 'speaking=false']);
  });

  it('a failed playback still ends speaking: listening must not stay paused', async () => {
    const onSpeaking = jest.fn();
    await expect(
      speakProactiveLine('嗨', {
        onSpeaking,
        waitMicOff: async () => true,
        speak: async () => {
          throw new Error('OSStatus error 561017449');
        },
      })
    ).rejects.toThrow('561017449');
    expect(onSpeaking).toHaveBeenLastCalledWith(false, '');
  });
});
