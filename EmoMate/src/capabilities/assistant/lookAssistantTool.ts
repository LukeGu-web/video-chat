import { IMAGE_RULES } from '../vision/moments/visionPrompt';
import { LOOK_TOOL_NAME } from '../vision/moments/lookTool';
import type { AssistantTool } from './types';

export const LOOK_ASSISTANT_TOOL: AssistantTool = {
  definition: {
    name: LOOK_TOOL_NAME,
    description: '看一眼用户摄像头现在的画面。只在回答需要知道画面现在什么样时使用。',
    strict: true,
    input_schema: { type: 'object', properties: {}, required: [], additionalProperties: false },
  },
  category: 'read',
  private: false,
  async run(_input, ctx) {
    const fail = (text: string) => ({ isError: true, content: [{ type: 'text' as const, text }] });
    if (!ctx.look.offered) return fail('现在看不了画面');
    let moment = null;
    try {
      moment = await ctx.look.capture();
    } catch {
      moment = null;
    }
    if (!moment) return fail('这次没拍到画面');
    ctx.onLookedMoment(moment.momentId);
    const note = ctx.look.peopleNote;
    return {
      content: [
        { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: moment.base64 } },
        { type: 'text', text: `这是你现在从摄像头看到的画面。\n${note ? `${note}\n` : ''}${IMAGE_RULES}` },
      ],
    };
  },
};
