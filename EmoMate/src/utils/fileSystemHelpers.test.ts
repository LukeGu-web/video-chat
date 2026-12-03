import type { Directory } from 'expo-file-system';
import { ensureDirectoryExists } from './fileSystemHelpers';

function fakeDirectory(exists: boolean) {
  const create = jest.fn();
  return { dir: { exists, create } as unknown as Directory, create };
}

describe('ensureDirectoryExists', () => {
  it('creates missing parent folders too (e.g. Documents/people/me)', () => {
    const { dir, create } = fakeDirectory(false);
    ensureDirectoryExists(dir);
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ intermediates: true }));
  });

  it('leaves an existing folder alone', () => {
    const { dir, create } = fakeDirectory(true);
    ensureDirectoryExists(dir);
    expect(create).not.toHaveBeenCalled();
  });
});
