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

  it('says there is no new picture when observations exist but no photo is attached', () => {
    const text = buildVisionContext({ hasImage: false, observationsText: '[o1] 14:02 一个蓝色马克杯(还没提过)' })!;
    expect(text).toContain('这一回合没有新的照片');
    expect(text).toContain('不要把上面看到过的东西当成现在的画面');
  });

  it('does not add the no-photo note when a photo is attached', () => {
    const text = buildVisionContext({ hasImage: true, observationsText: '[o1] 14:02 一个蓝色马克杯(还没提过)' })!;
    expect(text).not.toContain('这一回合没有新的照片');
  });

  it('returns undefined when there is nothing to say', () => {
    expect(buildVisionContext({ hasImage: false, observationsText: '' })).toBeUndefined();
  });
  it('adds the look instructions only when the tool is offered', () => {
    const offered = buildVisionContext({ hasImage: false, observationsText: '', lookOffered: true })!;
    expect(offered).toContain('look_at_camera');
    expect(offered).toContain('普通聊天不要调用');
    expect(buildVisionContext({ hasImage: false, observationsText: '', lookOffered: false })).toBeUndefined();
  });

  it('points to the look tool instead of "say you did not see" when the tool is offered', () => {
    const text = buildVisionContext({ hasImage: false, observationsText: '[o1] 14:02 一个蓝色马克杯(还没提过)', lookOffered: true })!;
    expect(text).toContain('这一回合没有新的照片');
    expect(text).not.toContain('就说你这次没看清');
  });
});
