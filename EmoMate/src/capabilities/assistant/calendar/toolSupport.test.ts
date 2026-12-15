import { PRIVATE_COUNT_NOTE, privateDone } from './toolSupport';

// Privacy is decided by faces she cannot match to the user, not only by other people:
// the user's own face is unmatched for a few frames after turning away. The notes must
// give her the real reason so she does not invent one (device test: "那条是别人发来的").
describe('privacy notes', () => {
  test('count-only note gives the real reason and what the user can do', () => {
    expect(PRIVATE_COUNT_NOTE).toContain('认不出');
    expect(PRIVATE_COUNT_NOTE).toContain('正对镜头');
    expect(PRIVATE_COUNT_NOTE).toContain('只能说数量');
    expect(PRIVATE_COUNT_NOTE).not.toContain('有别人在场');
    expect(PRIVATE_COUNT_NOTE).toContain('不要说成是日历或邮件本身的原因');
  });

  test('done note gives the same reason and still hides the details', () => {
    const t = privateDone('建');
    expect(t).toContain('已经建好了');
    expect(t).toContain('认不出');
    expect(t).toContain('不要念标题、时间和地点');
    expect(t).not.toContain('有别人在场');
  });
});
