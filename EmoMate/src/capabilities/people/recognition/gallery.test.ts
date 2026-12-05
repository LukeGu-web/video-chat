import type { PersonPhoto } from '../types';
import { assignGroupFaces, syncPlan } from './gallery';

const photo = (id: string, personId = 'p1'): PersonPhoto => ({
  id,
  personId,
  uri: `file:///docs/${id}.jpg`,
  faceUris: [],
  singleFace: true,
  sourceMomentId: null,
  createdAt: 0,
});

describe('syncPlan', () => {
  it('computes photos without stored embeddings', () => {
    const plan = syncPlan([photo('a'), photo('b')], [{ photoId: 'a', faceIndex: 0, modelVersion: 'v1' }], 'v1');
    expect(plan.toCompute).toEqual(['b']);
    expect(plan.toDelete).toEqual([]);
  });

  it('recomputes everything after a model change and drops the old rows', () => {
    const plan = syncPlan([photo('a')], [{ photoId: 'a', faceIndex: 0, modelVersion: 'v0' }], 'v1');
    expect(plan.toCompute).toEqual(['a']);
    expect(plan.toDelete).toEqual([{ photoId: 'a', faceIndex: 0 }]);
  });

  it('drops embeddings of deleted photos', () => {
    const plan = syncPlan([], [{ photoId: 'gone', faceIndex: 1, modelVersion: 'v1' }], 'v1');
    expect(plan.toDelete).toEqual([{ photoId: 'gone', faceIndex: 1 }]);
  });
});

describe('assignGroupFaces', () => {
  it('gives recognized faces to their people and the one left to the photo owner', () => {
    expect(assignGroupFaces('p1', [{ personId: 'me', score: 0.6, second: 0.1 }, null])).toEqual(['me', 'p1']);
  });

  it('leaves faces unknown when nobody is recognized', () => {
    expect(assignGroupFaces('p1', [null, null])).toEqual([null, null]);
  });

  it('does not give the owner a second face', () => {
    expect(
      assignGroupFaces('p1', [{ personId: 'p1', score: 0.6, second: 0.1 }, { personId: 'me', score: 0.2, second: 0.1 }])
    ).toEqual(['p1', null]);
  });

  it('needs a clear lead to count a face as recognized', () => {
    expect(assignGroupFaces('p1', [{ personId: 'me', score: 0.5, second: 0.45 }, null])).toEqual([null, null]);
  });
});
