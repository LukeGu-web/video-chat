import { LOOK_TOOL, shouldOfferLookTool, buildLookFollowUpMessages, lookPeopleNote } from './lookTool';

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
    expect(LOOK_TOOL.description).toBe('看一眼用户摄像头现在的画面。只在回答需要知道画面现在什么样时使用。');
    expect(LOOK_TOOL.input_schema).toEqual({ type: 'object', properties: {} });
  });
});

describe('lookPeopleNote', () => {
  it('names the recognized people so she talks to them, not about a stranger in a photo', () => {
    expect(lookPeopleNote([{ name: 'Tracy', text: 'Tracy(妻子)' }])).toBe(
      '画面里的人手机已经认出来了:Tracy(妻子)。说到画面里的人时直接用称呼(比如"Tracy 这件……"),不要把认出的人当成照片里的陌生人去描述长相。'
    );
  });
  it('lists several people and uses the first name in the example', () => {
    const note = lookPeopleNote([
      { name: 'Tracy', text: 'Tracy(妻子)' },
      { name: '老王', text: '老王(同事)' },
    ])!;
    expect(note).toContain('认出来了:Tracy(妻子)、老王(同事)。');
    expect(note).toContain('(比如"Tracy 这件……")');
  });
  it('is undefined when nobody recognized is in view', () => {
    expect(lookPeopleNote([])).toBeUndefined();
  });
});

describe('buildLookFollowUpMessages', () => {
  const history = [{ role: 'user' as const, content: '好看吗' }];

  it('puts the people note next to the photo when given', () => {
    const note = lookPeopleNote([{ name: 'Tracy', text: 'Tracy(妻子)' }])!;
    const out = buildLookFollowUpMessages(history, '我看看~', 'toolu_1', 'BASE64', note);
    const text = ((out[2].content as any[])[0].content[1].text as string);
    expect(text).toContain(note);
    expect(text.indexOf(note)).toBeLessThan(text.indexOf('不要念参数'));
  });

  it('leaves the photo text unchanged without a people note', () => {
    const plain = buildLookFollowUpMessages(history, '我看看~', 'toolu_1', 'BASE64');
    expect((plain[2].content as any[])[0].content[1].text).not.toContain('手机已经认出来了');
  });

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
    expect(result.content[1].text).toContain('这是你现在从摄像头看到的画面');
    expect(result.content[1].text).not.toContain('<observation>');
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
