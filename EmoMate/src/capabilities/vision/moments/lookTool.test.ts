import { LOOK_TOOL, shouldOfferLookTool, buildLookFollowUpMessages } from './lookTool';

describe('shouldOfferLookTool', () => {
  it('offered on any camera when nobody else is in view', () => {
    expect(shouldOfferLookTool({ hasImage: false, cameraReady: true, peopleBlockLook: false, sceneFresh: true })).toBe(true);
  });
  it('not offered when the people in view block it', () => {
    expect(shouldOfferLookTool({ hasImage: false, cameraReady: true, peopleBlockLook: true, sceneFresh: true })).toBe(false);
  });
  it('not offered when the scene is stale', () => {
    // Without a recent frame nobody knows who is in view
    expect(shouldOfferLookTool({ hasImage: false, cameraReady: true, peopleBlockLook: false, sceneFresh: false })).toBe(false);
  });
  it('not offered with a photo attached or without a camera', () => {
    expect(shouldOfferLookTool({ hasImage: true, cameraReady: true, peopleBlockLook: false, sceneFresh: true })).toBe(false);
    expect(shouldOfferLookTool({ hasImage: false, cameraReady: false, peopleBlockLook: false, sceneFresh: true })).toBe(false);
  });
});

describe('LOOK_TOOL', () => {
  it('takes no input', () => {
    expect(LOOK_TOOL.name).toBe('look_at_camera');
    expect(LOOK_TOOL.description).toBe('看一眼用户摄像头现在的画面。只在回答需要看到用户正在展示的东西时使用。');
    expect(LOOK_TOOL.input_schema).toEqual({ type: 'object', properties: {} });
  });
});

describe('buildLookFollowUpMessages', () => {
  const history = [{ role: 'user' as const, content: '好看吗' }];

  it('appends the assistant text, the tool call and a tool result with the photo', () => {
    const out = buildLookFollowUpMessages(history, '我看看~', 'toolu_1', 'BASE64');
    expect(out.slice(0, 1)).toEqual(history);
    expect(out[1]).toEqual({
      role: 'assistant',
      content: [
        { type: 'text', text: '我看看~' },
        { type: 'tool_use', id: 'toolu_1', name: 'look_at_camera', input: {} },
      ],
    });
    const result = (out[2].content as any[])[0];
    expect(out[2].role).toBe('user');
    expect(result.type).toBe('tool_result');
    expect(result.tool_use_id).toBe('toolu_1');
    expect(result.content[0]).toEqual({
      type: 'image',
      source: { type: 'base64', media_type: 'image/jpeg', data: 'BASE64' },
    });
    expect(result.content[1].text).toContain('<observation>');
    expect(result.is_error).toBeUndefined();
  });

  it('omits an empty assistant text block', () => {
    const out = buildLookFollowUpMessages(history, '  ', 'toolu_1', 'BASE64');
    expect(out[1].content).toEqual([{ type: 'tool_use', id: 'toolu_1', name: 'look_at_camera', input: {} }]);
  });

  it('marks a failed capture as an error the model can talk about', () => {
    const out = buildLookFollowUpMessages(history, '', 'toolu_1', null);
    const result = (out[2].content as any[])[0];
    expect(result.is_error).toBe(true);
    expect(result.content).toEqual([{ type: 'text', text: '这次没拍到画面' }]);
  });

  it('does not change the input array', () => {
    buildLookFollowUpMessages(history, '我看看', 'toolu_1', 'B');
    expect(history).toHaveLength(1);
  });
});
