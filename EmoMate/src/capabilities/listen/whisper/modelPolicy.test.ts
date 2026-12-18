import { appActiveAfter, nextModelAction } from './modelPolicy';

const base = { filesPresent: false, onWifi: true, appActive: true, userDeleted: false, status: 'missing' as const };

describe('nextModelAction', () => {
  it('loads present files', () => {
    expect(nextModelAction({ ...base, filesPresent: true })).toBe('load');
  });

  it('does not load in the background', () => {
    expect(nextModelAction({ ...base, filesPresent: true, appActive: false })).toBe('none');
  });

  it('downloads missing files on Wi-Fi in the foreground', () => {
    expect(nextModelAction(base)).toBe('download');
  });

  it('resumes a paused download', () => {
    expect(nextModelAction({ ...base, status: 'paused' })).toBe('resume');
  });

  it('pauses a download off Wi-Fi', () => {
    expect(nextModelAction({ ...base, status: 'downloading', onWifi: false })).toBe('pause');
  });

  it('pauses a download in the background', () => {
    expect(nextModelAction({ ...base, status: 'downloading', appActive: false })).toBe('pause');
  });

  it('keeps a running download going', () => {
    expect(nextModelAction({ ...base, status: 'downloading' })).toBe('none');
  });

  it('never downloads after the user deleted the model', () => {
    expect(nextModelAction({ ...base, userDeleted: true })).toBe('none');
    expect(nextModelAction({ ...base, userDeleted: true, status: 'paused' })).toBe('none');
  });

  it('does not load files the user is deleting', () => {
    expect(nextModelAction({ ...base, filesPresent: true, userDeleted: true })).toBe('none');
  });

  it('never downloads on cellular', () => {
    expect(nextModelAction({ ...base, onWifi: false })).toBe('none');
    expect(nextModelAction({ ...base, onWifi: false, status: 'paused' })).toBe('none');
  });

  it('does nothing when ready, loading or failed', () => {
    expect(nextModelAction({ ...base, filesPresent: true, status: 'ready' })).toBe('none');
    expect(nextModelAction({ ...base, filesPresent: true, status: 'loading' })).toBe('none');
    expect(nextModelAction({ ...base, status: 'failed' })).toBe('none');
    expect(nextModelAction({ ...base, filesPresent: true, status: 'failed' })).toBe('none');
  });
});

describe('appActiveAfter', () => {
  it('follows active and background', () => {
    expect(appActiveAfter(false, 'active')).toBe(true);
    expect(appActiveAfter(true, 'background')).toBe(false);
  });
  it('ignores inactive (control center, notification banner, app switcher)', () => {
    expect(appActiveAfter(true, 'inactive')).toBe(true);
    expect(appActiveAfter(false, 'inactive')).toBe(false);
  });
});
