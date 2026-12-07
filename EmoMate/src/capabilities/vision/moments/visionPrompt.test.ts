import { buildVisionContext } from './visionPrompt';

describe('buildVisionContext', () => {
  it('image rules no longer ask for an observation tag (it lives in the reply format)', () => {
    const withImage = buildVisionContext({ hasImage: true, observationsText: '' });
    expect(withImage).not.toContain('<observation>');
    expect(withImage).toContain('不要念参数');

    const without = buildVisionContext({ hasImage: false, observationsText: '[o1] 14:02 你在窗边(还没提过)' });
    expect(without).not.toContain('<observation>');
  });

  it('lists observations and explains the mentioned tag when there are observations', () => {
    const text = buildVisionContext({ hasImage: false, observationsText: '[o1] 14:02 你在窗边(还没提过)' });
    expect(text).toContain('[o1] 14:02 你在窗边(还没提过)');
    expect(text).toContain('<mentioned>');
    expect(text).toContain('# 最近的变化');
    expect(text).not.toContain('# 这次聊天里你看到过的');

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
    expect(offered).toContain('普通聊天:都不要调用');
    expect(buildVisionContext({ hasImage: false, observationsText: '', lookOffered: false })).toBeUndefined();
  });

  it('points to the look tool instead of "say you did not see" when the tool is offered', () => {
    const text = buildVisionContext({ hasImage: false, observationsText: '[o1] 14:02 一个蓝色马克杯(还没提过)', lookOffered: true })!;
    expect(text).toContain('这一回合没有新的照片');
    expect(text).not.toContain('就说你这次没看清');
    expect(text).toContain('问到画面现在什么样时,按下面的规则调用 look_at_camera 看一眼。');
  });

  it('look rules: current looks always need a fresh look, who and mood never do', () => {
    const text = buildVisionContext({ hasImage: false, observationsText: '', lookOffered: true })!;
    expect(text).toContain(
      '- 用户问画面里的人或东西现在什么样(穿什么、拿着什么、发型、好不好看、"这个怎么样"):一定先调用看一眼。画面随时会变,之前看到的、聊过的都不算数,刚看过也要重新看。'
    );
    expect(text).toContain(
      '- 问是谁、问表情或心情、问和画面无关的事(比如这个人最近忙不忙)、普通聊天:都不要调用。是谁和表情看上面"画面里的人"。'
    );
    expect(text).toContain('说了"我看看"就一定要调用,不要只说不看。');
  });

  it('tells her a photo of people was recognized on the phone, not that she saw nothing', () => {
    const text = buildVisionContext({
      hasImage: false,
      photoKeptOnPhone: true,
      observationsText: '[o1] 14:02 一个蓝色马克杯(还没提过)',
    })!;
    expect(text).toContain('用户这句话拍了一张照片,照片里的人已经在手机上认出来了');
    expect(text).toContain('不要说没看清或看不到');
    expect(text).not.toContain('这一回合没有新的照片');
    expect(text).not.toContain('就说你这次没看清');
  });

  it('adds the recognized-photo note even without observations', () => {
    expect(buildVisionContext({ hasImage: false, photoKeptOnPhone: true, observationsText: '' })).toContain(
      '照片里的人已经在手机上认出来了'
    );
  });

  it('does not tell her to say she did not see when recognized people are in view', () => {
    const text = buildVisionContext({
      hasImage: false,
      peopleInView: true,
      observationsText: '[o1] 14:02 一个蓝色马克杯(还没提过)',
    })!;
    expect(text).toContain('镜头里的人已经在手机上认出来了');
    expect(text).toContain('问到他们时不要说没看清或看不到');
    // The general note would also cover "who is next to me" and make her say she did not see
    expect(text).not.toContain('如果用户让你看现在的东西');
  });

  it('points people-in-view turns to the look tool when it is offered', () => {
    const text = buildVisionContext({
      hasImage: false,
      peopleInView: true,
      lookOffered: true,
      observationsText: '',
    })!;
    expect(text).toContain('是谁不需要看照片:问到他们是谁时不要说没看清或看不到');
    expect(text).toContain('问到他们现在什么样时,按下面的规则调用 look_at_camera 看一眼,不要照着之前看到的或聊过的描述回答。');
    expect(text).not.toContain('就说你这次没看清');
    // The note refers to the look rules below it
    expect(text.indexOf('按下面的规则')).toBeLessThan(text.indexOf('一定先调用看一眼'));
  });
});
