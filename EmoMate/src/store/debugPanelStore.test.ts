import { useDebugPanelStore } from './debugPanelStore';

beforeEach(() => useDebugPanelStore.getState().reset());

it('beginTurn clears the previous turn', () => {
  const s = useDebugPanelStore.getState();
  s.beginTurn(true);
  s.markLook();
  s.setTiming('look 100ms');
  s.recordCache(900, 10);
  s.beginTurn(false);
  expect(useDebugPanelStore.getState().lastTurn).toMatchObject({
    withPhoto: false,
    lookCalled: false,
    timing: null,
    cacheRead: null,
    cacheCreation: null,
  });
});

it('recordCache keeps only the latest request', () => {
  const s = useDebugPanelStore.getState();
  s.beginTurn(false);
  s.recordCache(0, 1200);
  s.recordCache(1200, 0);
  expect(useDebugPanelStore.getState().lastTurn).toMatchObject({ cacheRead: 1200, cacheCreation: 0 });
});

it('markLook and setTiming do nothing before a turn', () => {
  const s = useDebugPanelStore.getState();
  s.markLook();
  s.setTiming('x');
  expect(useDebugPanelStore.getState().lastTurn).toBeNull();
});

it('reset clears everything', () => {
  const s = useDebugPanelStore.getState();
  s.beginTurn(true);
  s.reset();
  expect(useDebugPanelStore.getState().lastTurn).toBeNull();
});
