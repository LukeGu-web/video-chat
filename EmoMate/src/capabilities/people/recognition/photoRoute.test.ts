import { photoNeedsVision } from './photoRoute';

describe('photoNeedsVision', () => {
  it('keeps a photo of other people on the phone', () => {
    expect(photoNeedsVision({ trigger: 'back-camera-utterance', text: '这是我老婆', otherFaces: 1 })).toBe(false);
    expect(photoNeedsVision({ trigger: 'flip', text: '你好呀', otherFaces: 2 })).toBe(false);
    expect(photoNeedsVision({ trigger: 'introduce', text: '这是我朋友小王', otherFaces: 1 })).toBe(false);
    // Old persisted trigger: no longer special
    expect(photoNeedsVision({ trigger: 'occlusion', text: '嘿嘿', otherFaces: 1 })).toBe(false);
  });

  it('sends a photo with no one else in it', () => {
    expect(photoNeedsVision({ trigger: 'back-camera-utterance', text: '你看这风景', otherFaces: 0 })).toBe(true);
  });

  it('sends the photo when recognition did not finish in time', () => {
    expect(photoNeedsVision({ trigger: 'flip', text: '你好', otherFaces: null })).toBe(true);
  });

  it('sends the photo when the user asks her to look at something', () => {
    expect(photoNeedsVision({ trigger: 'keyword', text: '这是什么', otherFaces: 1 })).toBe(true);
    expect(photoNeedsVision({ trigger: 'back-camera-utterance', text: '你看我手里拿的是啥', otherFaces: 1 })).toBe(true);
  });

  it('never sends an introduce photo: it only becomes the person\'s avatar', () => {
    expect(photoNeedsVision({ trigger: 'introduce', text: '这是我朋友小王', otherFaces: null })).toBe(false);
    expect(photoNeedsVision({ trigger: 'introduce', text: '这是我朋友小王', otherFaces: 0 })).toBe(false);
    expect(photoNeedsVision({ trigger: 'introduce', text: '看看这个,这是我朋友小李', otherFaces: 1 })).toBe(false);
  });
});
