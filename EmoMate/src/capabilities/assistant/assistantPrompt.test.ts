import { ASSISTANT_RULES, assistantCapabilityLine } from './assistantPrompt';

test('rules cover confirming inferred details, privacy wording and refusals', () => {
  expect(ASSISTANT_RULES).toContain('先问'); // inferred time → ask first
  expect(ASSISTANT_RULES).toContain('等只有你的时候'); // private result withheld
  expect(ASSISTANT_RULES).toContain('自己在日历里改'); // refused edits
});

test('capability line points at the assistant rules', () => {
  expect(assistantCapabilityLine).toBe('- 你能帮用户查、记、改日历和提醒事项(见"助手"规则)。');
});
