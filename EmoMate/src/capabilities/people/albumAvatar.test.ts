import { ALBUM_FULL_MESSAGE, albumAddSummary, albumPickLimit } from './albumAvatar';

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

describe('albumAddSummary', () => {
  it('says how many were added', () => {
    expect(albumAddSummary(2, 0)).toBe('添加了 2 张');
  });

  it('mentions the photos without a clear face', () => {
    expect(albumAddSummary(1, 1)).toBe('添加了 1 张,1 张没找到清楚的正脸');
  });

  it('says when none could be used', () => {
    expect(albumAddSummary(0, 2)).toBe('2 张都没找到清楚的正脸');
  });
});

describe('ALBUM_FULL_MESSAGE', () => {
  it('tells the user to delete one first', () => {
    expect(ALBUM_FULL_MESSAGE).toBe('已满 5 张,长按删除一张再添加');
  });
});
