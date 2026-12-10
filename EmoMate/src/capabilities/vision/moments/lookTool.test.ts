import { shouldOfferLookTool, lookPeopleNote } from './lookTool';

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
