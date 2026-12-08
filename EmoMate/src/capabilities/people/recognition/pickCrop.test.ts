import { pickCropFor, pickSoleCropFor } from './pickCrop';

/** Unit vector along axis i: different axes are unlike (cosine 0), the same axis is identical */
const vec = (i: number): Float32Array => {
  const v = new Float32Array(16);
  v[i] = 1;
  return v;
};
const crop = (cropUri: string, embedding: Float32Array, clear: boolean) => ({ cropUri, embedding, clear });

describe('pickCropFor', () => {
  it('picks the face most like the target, only if it is the same person', () => {
    const faces = [crop('a', vec(1), true), crop('b', vec(2), true)];
    expect(pickCropFor(vec(2), faces)).toBe('b');
    expect(pickCropFor(vec(9), faces)).toBeNull(); // nobody similar enough
    expect(pickCropFor(vec(2), [crop('b', vec(2), false)])).toBeNull(); // not a clear face
  });

  it('prefers the closer of two similar faces and handles a photo without faces', () => {
    const near = new Float32Array(16);
    near[2] = 0.9;
    near[3] = Math.sqrt(1 - 0.81);
    const farther = new Float32Array(16);
    farther[2] = 0.6;
    farther[3] = 0.8;
    expect(pickCropFor(vec(2), [crop('far', farther, true), crop('near', near, true)])).toBe('near');
    expect(pickCropFor(vec(2), [])).toBeNull();
  });
});

describe('pickSoleCropFor', () => {
  it('needs exactly one face in the whole photo (someone else in the photo: nothing)', () => {
    expect(pickSoleCropFor(vec(2), [crop('b', vec(2), true)])).toBe('b');
    expect(pickSoleCropFor(vec(2), [crop('a', vec(1), true), crop('b', vec(2), true)])).toBeNull();
    // A second face that is not clear still counts as another person
    expect(pickSoleCropFor(vec(2), [crop('a', vec(1), false), crop('b', vec(2), true)])).toBeNull();
    expect(pickSoleCropFor(vec(2), [])).toBeNull();
    expect(pickSoleCropFor(vec(9), [crop('b', vec(2), true)])).toBeNull();
  });
});
