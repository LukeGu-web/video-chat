import { findPartialTagStart, parseVRMAction } from './parseVRMAction';

describe('parseVRMAction', () => {
  test('parses an emotion tag', () => {
    const result = parseVRMAction('hi<action>{"emotion":"laugh"}</action>');
    expect(result.intent).toEqual({ type: 'emotion', emotion: 'laugh' });
    expect(result.cleanText).toBe('hi');
    expect(result.hasPartialTag).toBe(false);
  });

  test('parses a motion tag', () => {
    const result = parseVRMAction('hello<action>{"motion":"greeting"}</action>');
    expect(result.intent).toEqual({ type: 'motion', motion: 'greeting' });
    expect(result.cleanText).toBe('hello');
  });

  test('ignores unknown emotion and malformed JSON but still strips the tag', () => {
    const unknown = parseVRMAction('a<action>{"emotion":"nope"}</action>b');
    expect(unknown.intent).toBeNull();
    expect(unknown.cleanText).toBe('ab');

    const malformed = parseVRMAction('a<action>{oops</action>b');
    expect(malformed.intent).toBeNull();
    expect(malformed.cleanText).toBe('ab');
  });

  test('never leaks any part of a tag at any chunk split position', () => {
    const full = '好的<action>{"emotion":"joy"}</action>';
    for (let i = 1; i <= full.length; i++) {
      const { cleanText } = parseVRMAction(full.slice(0, i));
      expect(cleanText).not.toContain('<');
      expect(cleanText).not.toContain('action');
      if (i >= 2) expect(cleanText).toBe('好的');
    }
  });
});

describe('findPartialTagStart', () => {
  test('returns -1 for plain text', () => {
    expect(findPartialTagStart('just text')).toBe(-1);
  });

  test('returns the index of an unclosed action block', () => {
    expect(findPartialTagStart('ab<action>{"emo')).toBe(2);
  });

  test('returns length - 4 for text ending in a partial opening tag', () => {
    const text = 'hi<act';
    expect(findPartialTagStart(text)).toBe(text.length - 4);
  });
});
