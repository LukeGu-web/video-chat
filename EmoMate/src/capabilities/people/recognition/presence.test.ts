import { emptyPresence, onPresenceFaceCount, recordFrontRecognition } from './presence';

describe('presence on the front camera', () => {
  it('holds the people from the last front recognition', () => {
    expect(recordFrontRecognition(['f1'], 2).labels).toEqual(['f1']);
  });

  it('keeps them while the face count does not drop', () => {
    const p = recordFrontRecognition(['f1'], 2);
    expect(onPresenceFaceCount(p, 2).labels).toEqual(['f1']);
    expect(onPresenceFaceCount(p, 3).labels).toEqual(['f1']);
  });

  it('forgets them once someone leaves the picture', () => {
    expect(onPresenceFaceCount(recordFrontRecognition(['f1'], 2), 1)).toEqual(emptyPresence);
  });

  it('holds nobody when the photo had no one but the user', () => {
    expect(recordFrontRecognition([], 1)).toEqual(emptyPresence);
  });
});
