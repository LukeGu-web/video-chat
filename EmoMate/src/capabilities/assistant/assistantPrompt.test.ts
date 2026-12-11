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
