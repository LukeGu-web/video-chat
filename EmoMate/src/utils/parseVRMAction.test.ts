import { findPartialTagStart, parseHiddenTags, parseVRMAction } from './parseVRMAction';
import { stripToolCallText } from './stripToolCallText';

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

describe('hidden observation tags', () => {
  test('strips observation and mentioned tags from spoken text', () => {
    expect(parseVRMAction('好可爱!<observation>蓝色猫咪马克杯</observation>').cleanText).toBe('好可爱!');
    expect(parseVRMAction('嗯<mentioned>o1</mentioned>').cleanText).toBe('嗯');
  });

  // Review Focus 3: tags split across stream chunks never leak into speech
  test('holds back partial hidden tags', () => {
    expect(parseVRMAction('好可爱<obser')).toMatchObject({ cleanText: '好可爱', hasPartialTag: true });
    expect(parseVRMAction('好可爱<observation>蓝色')).toMatchObject({
      cleanText: '好可爱',
      hasPartialTag: true,
    });
    expect(parseVRMAction('嗯<mentioned>o')).toMatchObject({ cleanText: '嗯', hasPartialTag: true });
    expect(findPartialTagStart('abc<menti')).toBe(3);
  });

  test('parseHiddenTags extracts the observation and mentioned labels', () => {
    expect(
      parseHiddenTags('x<observation> 蓝色马克杯 </observation><mentioned>o1, o3,o1</mentioned>')
    ).toEqual({ observation: '蓝色马克杯', mentionedLabels: ['o1', 'o3'], askedKeys: [], profileEntries: [], seenLabels: [] });
    expect(parseHiddenTags('没有标签')).toEqual({ observation: null, mentionedLabels: [], askedKeys: [], profileEntries: [], seenLabels: [] });
  });

  test('reads asked keys', () => {
    expect(parseHiddenTags('你是做什么的呀?<asked>me.occupation</asked>').askedKeys).toEqual(['me.occupation']);
  });

  test('strips the asked tag from spoken text', () => {
    expect(parseVRMAction('你是做什么的呀?<asked>me.occupation</asked>').cleanText).toBe('你是做什么的呀?');
    expect(parseVRMAction('你是做什么的呀?<asked>me.occ')).toMatchObject({ cleanText: '你是做什么的呀?', hasPartialTag: true });
  });

  test('reads profile entries', () => {
    expect(
      parseHiddenTags('好的Luke!<profile>me.name=Luke； me.likes+=猫\nme.city = 悉尼;</profile>').profileEntries
    ).toEqual(['me.name=Luke', 'me.likes+=猫', 'me.city = 悉尼']);
  });

  test('strips the profile tag, and holds back a cut-off one', () => {
    expect(parseVRMAction('好的Luke!<profile>me.name=Luke</profile>').cleanText).toBe('好的Luke!');
    expect(parseVRMAction('好的Luke!<profile>me.na')).toMatchObject({ cleanText: '好的Luke!', hasPartialTag: true });
    expect(parseHiddenTags('好的<profile>me.name=Luke').profileEntries).toEqual([]);
  });
});

describe('seen tag', () => {
  it('reads the face labels the reply talked about', () => {
    expect(parseHiddenTags('小雨来啦<seen>f1, f2，f1</seen>').seenLabels).toEqual(['f1', 'f2']);
  });

  it('is stripped from the spoken text', () => {
    expect(parseVRMAction('小雨来啦<seen>f1</seen>').cleanText).toBe('小雨来啦');
  });

  it('holds back a partly streamed seen tag', () => {
    expect(findPartialTagStart('小雨来啦<se')).toBe(4);
  });
});

describe('tool-call text written as plain text', () => {
  const call =
    '<function_calls>\n<invoke name="look_at_camera">\n<parameter name="x">1</parameter>\n</invoke>\n</function_calls>';

  test('stripToolCallText removes complete blocks and an unterminated tail', () => {
    expect(stripToolCallText(`我看看~${call}好的。`)).toBe('我看看~好的。');
    expect(stripToolCallText('先看<invoke name="look_at_camera">')).toBe('先看');
    expect(stripToolCallText('a<parameter name="q">x</parameter>b')).toBe('ab');
    expect(stripToolCallText('a</invoke>b')).toBe('ab');
  });

  test('parseVRMAction removes tool-call text and reports it as partial while open', () => {
    expect(parseVRMAction(`好~${call}`).cleanText).toBe('好~');
    const open = parseVRMAction('我看看~<invoke name="look_at_camera">');
    expect(open.cleanText).toBe('我看看~');
    expect(open.hasPartialTag).toBe(true);
  });

  test('never leaks any part of a tool call at any chunk split position', () => {
    const full = `我看看~${call}`;
    for (let i = 1; i <= full.length; i++) {
      const { cleanText } = parseVRMAction(full.slice(0, i));
      expect(cleanText).not.toMatch(/<|invoke|parameter|function_calls/);
    }
  });
});
