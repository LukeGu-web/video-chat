import { useWorkStore } from './workStore';

beforeEach(() => useWorkStore.getState().reset());

test('add keeps entries and reset clears them', () => {
  const now = Date.now();
  useWorkStore.getState().add({ at: now, line: 'a', privateLine: 'b' });
  expect(useWorkStore.getState().entries).toHaveLength(1);
  useWorkStore.getState().reset();
  expect(useWorkStore.getState().entries).toEqual([]);
});
