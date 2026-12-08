import { parseDebugTags, shouldLogTag } from './debug';

jest.mock('expo-constants', () => ({ expoConfig: { extra: {} } }));

describe('parseDebugTags', () => {
  it('returns null when unset or empty', () => {
    expect(parseDebugTags(undefined)).toBeNull();
    expect(parseDebugTags('')).toBeNull();
    expect(parseDebugTags(' , ')).toBeNull();
  });

  it('returns null for non-string values (Expo serializes a null extra as {})', () => {
    expect(parseDebugTags({})).toBeNull();
    expect(parseDebugTags(42)).toBeNull();
  });

  it('trims and drops empty items', () => {
    expect(parseDebugTags(' FaceDiag, ,VisionTiming ')).toEqual(['FaceDiag', 'VisionTiming']);
  });
});

describe('shouldLogTag', () => {
  it('logs everything but muted tags when no filter', () => {
    expect(shouldLogTag('FaceDiag', null)).toBe(true);
    expect(shouldLogTag('FrameRec', null)).toBe(false);
  });

  it('logs only listed tags when filtered', () => {
    expect(shouldLogTag('FaceDiag', ['FaceDiag'])).toBe(true);
    expect(shouldLogTag('ChatAI', ['FaceDiag'])).toBe(false);
    expect(shouldLogTag('FrameRec', ['FrameRec'])).toBe(true);
  });
});
