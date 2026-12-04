import { ALBUM_FULL_MESSAGE, albumAddMessage, albumPickLimit } from './albumAvatar';

describe('albumPickLimit', () => {
  it('allows picking up to the free slots', () => {
    expect(albumPickLimit(0)).toBe(5);
    expect(albumPickLimit(3)).toBe(2);
  });

  it('is zero when the person is full or over', () => {
    expect(albumPickLimit(5)).toBe(0);
    expect(albumPickLimit(7)).toBe(0);
  });
});

describe('albumAddMessage', () => {
  it('confirms a saved photo', () => {
    expect(albumAddMessage(true)).toBe('添加好了');
  });

  it('asks for another crop when no clear face was found', () => {
    expect(albumAddMessage(false)).toBe('框里没找到清楚的正脸,换一张或把脸框大一点');
  });
});

describe('ALBUM_FULL_MESSAGE', () => {
  it('tells the user to delete one first', () => {
    expect(ALBUM_FULL_MESSAGE).toBe('已满 5 张,长按删除一张再添加');
  });
});
