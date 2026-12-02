import { LOOK_TOOL, shouldOfferLookTool, buildLookFollowUpMessages } from './lookTool';

describe('shouldOfferLookTool', () => {
  it('offers on the front camera when no photo is attached and the camera is ready', () => {
    expect(shouldOfferLookTool({ position: 'front', hasImage: false, cameraReady: true })).toBe(true);
  });
  it('does not offer on the back camera, with a photo attached, or without a camera', () => {
    expect(shouldOfferLookTool({ position: 'back', hasImage: false, cameraReady: true })).toBe(false);
    expect(shouldOfferLookTool({ position: 'front', hasImage: true, cameraReady: true })).toBe(false);
    expect(shouldOfferLookTool({ position: 'front', hasImage: false, cameraReady: false })).toBe(false);
  });
});

describe('LOOK_TOOL', () => {
  it('takes no input', () => {
    expect(LOOK_TOOL.name).toBe('look_at_camera');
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
