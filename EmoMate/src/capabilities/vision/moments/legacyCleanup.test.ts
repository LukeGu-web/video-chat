const mockClearAll = jest.fn();
const mockCreateMMKV = jest.fn((_config: { id: string }) => ({ clearAll: mockClearAll }));
jest.mock('react-native-mmkv', () => ({
  createMMKV: (config: { id: string }) => mockCreateMMKV(config),
}));

import { clearLegacyVisionStorage } from './legacyCleanup';

describe('clearLegacyVisionStorage', () => {
  beforeEach(() => {
    mockClearAll.mockClear();
    mockCreateMMKV.mockClear();
  });

  it('clears the old scene and object recognition stores', () => {
    clearLegacyVisionStorage();
    expect(mockCreateMMKV.mock.calls.map((c) => c[0].id).sort()).toEqual([
      'object-recognition-storage',
      'scene-understanding-storage',
    ]);
    expect(mockClearAll).toHaveBeenCalledTimes(2);
  });

  it('can run again without throwing', () => {
    clearLegacyVisionStorage();
    expect(() => clearLegacyVisionStorage()).not.toThrow();
  });
});
