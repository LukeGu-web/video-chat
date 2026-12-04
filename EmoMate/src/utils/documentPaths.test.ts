import { rebaseDocumentUri } from './documentPaths';

const NOW_DOCS = 'file:///var/mobile/Containers/Data/Application/NEW-UUID/Documents/';

describe('rebaseDocumentUri', () => {
  it('moves a uri from an old app container to the current documents folder', () => {
    const old = 'file:///var/mobile/Containers/Data/Application/OLD-UUID/Documents/people/me/ph1.jpg';
    expect(rebaseDocumentUri(old, NOW_DOCS)).toBe(`${NOW_DOCS}people/me/ph1.jpg`);
  });

  it('keeps a uri that is already in the current documents folder', () => {
    const uri = `${NOW_DOCS}observations/m1.jpg`;
    expect(rebaseDocumentUri(uri, NOW_DOCS)).toBe(uri);
  });

  it('accepts a documents uri without a trailing slash', () => {
    const old = 'file:///var/mobile/Containers/Data/Application/OLD/Documents/observations/m1.jpg';
    expect(rebaseDocumentUri(old, NOW_DOCS.slice(0, -1))).toBe(`${NOW_DOCS}observations/m1.jpg`);
  });

  it('leaves uris outside a Documents folder alone', () => {
    const tmp = 'file:///var/mobile/Containers/Data/Application/OLD/tmp/x.jpg';
    expect(rebaseDocumentUri(tmp, NOW_DOCS)).toBe(tmp);
  });

  it('uses the last Documents segment when the path contains it twice', () => {
    const old = 'file:///private/Documents/var/Application/OLD/Documents/people/a.jpg';
    expect(rebaseDocumentUri(old, NOW_DOCS)).toBe(`${NOW_DOCS}people/a.jpg`);
  });
});
