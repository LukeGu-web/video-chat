import { IMAGE_RULES, LOOK_RULES, PHOTO_ON_PHONE_NOTE } from './visionPrompt';

// How these combine per turn is covered by capabilities/prompt/frameBlock.test.ts
describe('vision prompt copy', () => {
  it('image rules no longer ask for an observation tag (it lives in the reply format)', () => {
    expect(IMAGE_RULES).not.toContain('<observation>');
    expect(IMAGE_RULES).toContain('不要念参数');
  });

  it('look rules: current looks always need a fresh look, who and mood never do', () => {
    expect(LOOK_RULES).toContain('look_at_camera');
    expect(LOOK_RULES).toContain(
      '- 用户问画面里的人或东西现在什么样(穿什么、拿着什么、发型、好不好看、"这个怎么样"):一定先调用看一眼。画面随时会变,之前看到的、聊过的都不算数,刚看过也要重新看。'
    );
    expect(LOOK_RULES).toContain(
      '- 问是谁、问表情或心情、问和画面无关的事(比如这个人最近忙不忙)、普通聊天:都不要调用。是谁和表情看上面"画面里的人"。'
    );
    expect(LOOK_RULES).toContain('说了"我看看"就一定要调用,不要只说不看。');
  });

  it('a photo of people kept on the phone points at the frame people section, not "say you did not see"', () => {
    expect(PHOTO_ON_PHONE_NOTE).toContain('用户这句话拍了一张照片,照片里的人已经在手机上认出来了(见上面"画面里的人")');
    expect(PHOTO_ON_PHONE_NOTE).toContain('不要说没看清或看不到');
    expect(PHOTO_ON_PHONE_NOTE).not.toContain('镜头里现在的人');
  });
});
