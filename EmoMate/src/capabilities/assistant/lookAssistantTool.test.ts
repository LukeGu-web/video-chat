import { IMAGE_RULES } from '../vision/moments/visionPrompt';
import { LOOK_ASSISTANT_TOOL } from './lookAssistantTool';
import type { ToolContext } from './types';

function ctx(look: Partial<ToolContext['look']>, onLooked = jest.fn()): ToolContext {
  return {
    now: () => new Date(),
    canSharePrivate: () => true,
    userText: '',
    look: { offered: true, capture: jest.fn(), ...look },
    onLookedMoment: onLooked,
    pickCalendar: jest.fn(),
    showDraft: jest.fn(),
  };
}

test('look tool returns an error when not offered', async () => {
  const capture = jest.fn();
  const r = await LOOK_ASSISTANT_TOOL.run({}, ctx({ offered: false, capture }));
  expect(r.isError).toBe(true);
  expect(r.content[0]).toEqual({ type: 'text', text: '现在看不了画面' });
  expect(capture).not.toHaveBeenCalled();
});

test('look tool returns the photo, people note and IMAGE_RULES, and reports the moment id', async () => {
  const onLooked = jest.fn();
  const capture = jest.fn().mockResolvedValue({ momentId: 'm1', base64: 'AAA' });
  const r = await LOOK_ASSISTANT_TOOL.run({}, ctx({ capture, peopleNote: '认出了小雨' }, onLooked));
  expect(r.isError).toBeUndefined();
  expect(r.content).toEqual([
    { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: 'AAA' } },
    { type: 'text', text: `这是你现在从摄像头看到的画面。\n认出了小雨\n${IMAGE_RULES}` },
  ]);
  expect(onLooked).toHaveBeenCalledWith('m1');
});

test('look tool omits the note line when there is no people note', async () => {
  const capture = jest.fn().mockResolvedValue({ momentId: 'm1', base64: 'AAA' });
  const r = await LOOK_ASSISTANT_TOOL.run({}, ctx({ capture }));
  expect(r.content[1]).toEqual({ type: 'text', text: `这是你现在从摄像头看到的画面。\n${IMAGE_RULES}` });
});

test.each([
  ['returns null', () => jest.fn().mockResolvedValue(null)],
  ['throws', () => jest.fn().mockRejectedValue(new Error('x'))],
])('look tool returns capture failure as an error when capture %s', async (_n, mk) => {
  const onLooked = jest.fn();
  const r = await LOOK_ASSISTANT_TOOL.run({}, ctx({ capture: mk() }, onLooked));
  expect(r.isError).toBe(true);
  expect(r.content[0]).toEqual({ type: 'text', text: '这次没拍到画面' });
  expect(onLooked).not.toHaveBeenCalled();
});
