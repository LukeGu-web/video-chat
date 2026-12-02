import { filterUtterance } from './speechFilter';

const IN_WINDOW = 3000;
const OUT_OF_WINDOW = 9000;

describe('filterUtterance', () => {
  describe('empty input', () => {
    it.each(['', '   ', '。。。', '，！'])('rejects %p as empty', (text) => {
      expect(filterUtterance(text, IN_WINDOW)).toEqual({
        accepted: false,
        reason: 'empty',
      });
    });
  });

  describe('filler words (zh)', () => {
    it.each(['嗯', '啊', '呃,嗯。', '嗯，啊。'])(
      'rejects %p outside the reply window',
      (text) => {
        for (const ms of [null, OUT_OF_WINDOW]) {
          expect(filterUtterance(text, ms)).toEqual({
            accepted: false,
            reason: 'filler',
          });
        }
      }
    );

    it('rejects a filler-only combination inside the window', () => {
      expect(filterUtterance('嗯，啊。', IN_WINDOW)).toEqual({
        accepted: false,
        reason: 'filler',
      });
    });
  });

  describe('short replies (zh)', () => {
    it.each(['嗯', '好', '对', '是的', '不'])(
      'accepts %p inside the reply window',
      (text) => {
        expect(filterUtterance(text, IN_WINDOW).accepted).toBe(true);
      }
    );

    it('rejects a short reply outside the window as too-short', () => {
      expect(filterUtterance('好', OUT_OF_WINDOW)).toEqual({
        accepted: false,
        reason: 'too-short',
      });
      expect(filterUtterance('好', null)).toEqual({
        accepted: false,
        reason: 'too-short',
      });
    });
  });

  describe('meaningful sentences (zh)', () => {
    it.each(['你好', '这是什么'])('accepts %p outside the window', (text) => {
      expect(filterUtterance(text, OUT_OF_WINDOW).accepted).toBe(true);
    });

    it('accepts text that keeps 2 meaningful chars after dropping fillers', () => {
      expect(filterUtterance('嗯，好的', OUT_OF_WINDOW).accepted).toBe(true);
    });
  });

  describe('English', () => {
    it('accepts "yeah" inside the window', () => {
      expect(filterUtterance('yeah', IN_WINDOW).accepted).toBe(true);
    });

    it('rejects "uh" outside the window as filler', () => {
      expect(filterUtterance('uh', OUT_OF_WINDOW)).toEqual({
        accepted: false,
        reason: 'filler',
      });
    });

    it('accepts a full sentence outside the window', () => {
      expect(filterUtterance('what is this', OUT_OF_WINDOW).accepted).toBe(true);
    });

    it('rejects "ok" outside the window as too-short', () => {
      expect(filterUtterance('ok', OUT_OF_WINDOW)).toEqual({
        accepted: false,
        reason: 'too-short',
      });
    });
  });
});
