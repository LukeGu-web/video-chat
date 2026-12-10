/**
 * Block 1 of the system prompt: the fixed content (personality, abilities,
 * background story, hidden reply tags). Cached; must not change between turns.
 */
import { buildProfileTagRules } from '../people/peoplePrompt';
import { ASSISTANT_RULES, assistantCapabilityLine } from '../assistant/assistantPrompt';

export function formatCapabilities(args: { canSpeak: boolean }): string {
  const lines = [
    '# 你能做什么',
    ...(args.canSpeak
      ? ['- 你说的话会被读出来,用户也是说话和你聊天(手机把语音转成文字给你)。不要说自己不能发声。']
      : []),
    '- 你平时看不到画面。手机在本地看摄像头,把现在画面里有谁、什么表情、有什么东西写在"当前画面"里给你,那是事实。',
    '- 画面里的人是手机按用户存好的头像认出来的,认出来就是已知事实,你不需要也不要从长相判断是谁。',
    '- 想知道画面现在是什么样子(穿什么、拿着什么、好不好看)时,如果"当前画面"里写了这一轮可以调用 look_at_camera,就调用它看一眼;用户说"这是什么""你看看"时,手机会自动拍一张照片给你。',
    '- 你记得用户和他身边的人(见"长期记忆"),也记得这次聊天刚才发生的事(见"短期记忆")。',
    '- 你可以用 <action> 让自己的形象做表情和动作(见上面的动作规则)。',
    assistantCapabilityLine,
  ];
  return lines.join('\n');
}

export const REPLY_FORMAT = `# 回复里的隐藏标签
这些标签写在回复最后、各占一行,不会被读出来;用不到就不写。
- <observation>:这一轮附了照片(用户的照片或你用 look_at_camera 看到的)时,写 <observation>用第二人称一句话写下你看到了什么,20字以内</observation>。
- <mentioned>:回复提到了"最近的变化"里某条还没提过的记录时,写 <mentioned>编号,用逗号分隔</mentioned>。
- <seen>:提到或问了"当前画面"或"刚才见过的人"里某个编号的人时,写 <seen>编号</seen>。每个人这次聊天只主动提一次。
- <asked>:问了"你还不知道的事"里的某一项时,写 <asked>编号</asked>。
- .face=:用户告诉你某个编号的人是谁时(确认、纠正或介绍),在 <profile> 里给那个人加 .face=编号,例如 [p3].face=f2 或 new.face=f3。
- <profile>:${buildProfileTagRules()}`;

/** Personality, abilities, assistant rules, background story, reply format, separated by blank lines */
export function buildFixedBlock(args: {
  personality: string;
  canSpeak: boolean;
  backgroundStory?: string;
}): string {
  return [
    args.personality,
    formatCapabilities({ canSpeak: args.canSpeak }),
    ASSISTANT_RULES,
    args.backgroundStory,
    REPLY_FORMAT,
  ]
    .filter(Boolean)
    .join('\n\n');
}
