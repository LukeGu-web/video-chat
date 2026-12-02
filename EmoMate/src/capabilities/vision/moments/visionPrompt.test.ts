import { buildVisionContext } from './visionPrompt';

describe('buildVisionContext', () => {
  it('asks for an observation tag only when a photo is attached', () => {
    const withImage = buildVisionContext({ hasImage: true, observationsText: '' });
    expect(withImage).toContain('<observation>');
    expect(withImage).toContain('不要念参数');

    const without = buildVisionContext({ hasImage: false, observationsText: '[o1] 14:02 你在窗边(还没提过)' });
    expect(without).not.toContain('<observation>');
  });

  it('lists observations and explains the mentioned tag when there are observations', () => {
    const text = buildVisionContext({ hasImage: false, observationsText: '[o1] 14:02 你在窗边(还没提过)' });
    expect(text).toContain('[o1] 14:02 你在窗边(还没提过)');
    expect(text).toContain('<mentioned>');

    expect(buildVisionContext({ hasImage: true, observationsText: '' })).not.toContain('<mentioned>');
  });

  it('returns undefined when there is nothing to say', () => {
    expect(buildVisionContext({ hasImage: false, observationsText: '' })).toBeUndefined();
  });
});
