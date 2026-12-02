import { attachImageToLastUserMessage } from './attachImage';

describe('attachImageToLastUserMessage', () => {
  it('turns the last user message into an image and text block', () => {
    const out = attachImageToLastUserMessage(
      [
        { role: 'assistant', content: 'a' },
        { role: 'user', content: '(刚才) 你看' },
      ],
      'B64'
    );
    expect(out[0]).toEqual({ role: 'assistant', content: 'a' });
    expect(out[1].content).toEqual([
      { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: 'B64' } },
      { type: 'text', text: '(刚才) 你看' },
    ]);
  });

  it('keeps other fields on the message', () => {
    const kept = attachImageToLastUserMessage(
      [{ role: 'user', content: 'x', cache_control: { type: 'ephemeral' } }],
      'B'
    );
    expect(kept[0]).toHaveProperty('cache_control');
  });

  it('leaves the messages alone when the last one is not from the user', () => {
    expect(attachImageToLastUserMessage([{ role: 'assistant', content: 'a' }], 'B')).toEqual([
      { role: 'assistant', content: 'a' },
    ]);
  });
});
