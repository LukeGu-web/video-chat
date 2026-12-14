import { ASSISTANT_RULES, assistantCapabilityLine } from './assistantPrompt';

test('rules cover confirming inferred details, privacy wording and refusals', () => {
  expect(ASSISTANT_RULES).toContain('先问'); // inferred time → ask first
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

test('rules say text around tool calls is spoken: no plans or reasoning aloud', () => {
  expect(ASSISTANT_RULES).toContain('调用工具前');
  expect(ASSISTANT_RULES).toContain('也会被读出来');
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
