import { canSharePrivate } from './privacy';

test.each([
  [null, true],
  [[], true],
  [[{ isMe: true }], true],
  [[{ isMe: false }], false],
  [[{ isMe: true }, { isMe: false }], false],
])('canSharePrivate(%j) = %s', (faces, ok) => {
  expect(canSharePrivate(faces)).toBe(ok);
});
