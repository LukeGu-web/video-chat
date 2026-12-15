import { ASSISTANT_RULES, assistantCapabilityLine } from './assistantPrompt';

test('rules: act on instructions without asking back, fill in times, privacy wording and refusals', () => {
  expect(ASSISTANT_RULES).toContain('直接做'); // the user gave the instruction: no "对吗"
  expect(ASSISTANT_RULES).toContain('中午 12 点'); // a time of day is filled in
  expect(ASSISTANT_RULES).toContain('实在补不出来才问'); // asks only when it cannot be filled in
  expect(ASSISTANT_RULES).toContain('照样建或改'); // a conflict does not block
  expect(ASSISTANT_RULES).toContain('等只有你的时候'); // private result withheld
  expect(ASSISTANT_RULES).toContain('自己在日历里改'); // refused edits
});

test('capability line points at the assistant rules', () => {
  expect(assistantCapabilityLine).toBe('- 你能帮用户查、记、改、删日历和提醒事项(见"助手"规则)。');
});

test('rules and capability line say she can delete', () => {
  expect(assistantCapabilityLine).toContain('删');
  expect(ASSISTANT_RULES).toContain('删');
  expect(ASSISTANT_RULES).toContain('取消');
  expect(ASSISTANT_RULES).toContain('完成');
  expect(ASSISTANT_RULES).toContain('calendar_search');
  expect(ASSISTANT_RULES).toContain('calendar_delete');
});

test('rules say to call tools without writing first: the app says the filler, no plans', () => {
  expect(ASSISTANT_RULES).toContain('直接调用');
  expect(ASSISTANT_RULES).toContain('app 会替你说');
  expect(ASSISTANT_RULES).toContain('不要写你的计划');
});

describe('email rules follow gmailEnabled', () => {
  const load = (enabled: boolean) => {
    let mod!: typeof import('./assistantPrompt');
    jest.isolateModules(() => {
      jest.doMock('./gmail/gmailConfig', () => ({ gmailEnabled: () => enabled }));
      mod = require('./assistantPrompt');
    });
    jest.dontMock('./gmail/gmailConfig');
    return mod;
  };

  test('enabled: rules mention <email> and drafts only; capability line mentions mail', () => {
    const m = load(true);
    expect(m.ASSISTANT_RULES).toContain('<email>');
    expect(m.ASSISTANT_RULES).toContain('发不了');
    expect(m.assistantCapabilityLine).toContain('找、读邮件,在 Gmail 里存回复或新邮件草稿');
  });

  test('disabled: no email text', () => {
    const m = load(false);
    expect(m.ASSISTANT_RULES).not.toContain('<email>');
    expect(m.ASSISTANT_RULES).not.toContain('发不了');
    expect(m.assistantCapabilityLine).not.toContain('邮件');
  });
});

test('rules: claim a change only after the tool succeeded; the work record decides what was done', () => {
  expect(ASSISTANT_RULES).toContain('工具返回成功');
  expect(ASSISTANT_RULES).toContain('刚才帮用户做过的事');
});

test('rules: the history carries tool calls, so no line may say it cannot see them', () => {
  expect(ASSISTANT_RULES).toContain('聊天记录里留着你之前的工具调用');
  expect(ASSISTANT_RULES).not.toContain('看不到工具调用');
});

test('rules: a misheard name is used directly for create and update, but a delete asks first', () => {
  expect(ASSISTANT_RULES).toContain('建或改时,查到的日程里只有一个对得上意思');
  expect(ASSISTANT_RULES).toContain('删除不一样');
});
