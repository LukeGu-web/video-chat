/**
 * Debug only (SHOW_TEST_COMPONENTS): scores the MobileFaceNet embeddings
 * computed on frame crops against the avatar gallery and logs them once a second per
 * track, next to what the photo route decided for that track. Compare with the
 * FaceDiag "recognize done" lines of the photo route.
 */
import { usePeopleStore } from '../../store/peopleStore';
import { debugLog } from '../../utils/debug';
import { displayName } from '../people/fields';
import { classifyScores, scorePeople } from '../people/recognition/classify';
import { getGallery } from '../people/recognition/gallerySync';
import type { Track } from './trackReducer';
import type { FaceSample } from './types';

const TAG = 'FrameRec';
const LOG_INTERVAL_MS = 1000;
/** Embeddings averaged per track for the "multi-frame" score */
const AVG_SAMPLES = 5;

interface TrackSpike {
  recent: Float32Array[];
  lastLogAt: number;
  runs: number;
}

const byTrack = new Map<number, TrackSpike>();

function nameOf(personId: string): string {
  const p = usePeopleStore.getState().people.find((x) => x.id === personId);
  return p ? `${personId}(${displayName(p)})` : personId;
}

function describe(embedding: Float32Array): string {
  const gallery = getGallery();
  if (gallery.length === 0) return 'gallery empty';
  const scores = scorePeople(embedding, gallery);
  const verdict = classifyScores(scores);
  const top = scores
    .slice(0, 2)
    .map((s) => `${nameOf(s.personId)}:${s.score.toFixed(2)}`)
    .join(' ');
  return `${top} -> ${verdict.kind}${verdict.personId ? `(${verdict.personId})` : ''}`;
}

function average(list: Float32Array[]): Float32Array {
  const out = new Float32Array(list[0].length);
  for (const v of list) for (let i = 0; i < v.length; i++) out[i] += v[i];
  let sum = 0;
  for (let i = 0; i < out.length; i++) sum += out[i] * out[i];
  const norm = Math.sqrt(sum) || 1;
  for (let i = 0; i < out.length; i++) out[i] /= norm;
  return out;
}

export function frameRecDebug(faces: FaceSample[], tracks: Track[], now: number): void {
  for (const f of faces) {
    if (!f.embedding) continue;
    const s = byTrack.get(f.trackingId) ?? { recent: [], lastLogAt: 0, runs: 0 };
    s.recent = [...s.recent, new Float32Array(f.embedding)].slice(-AVG_SAMPLES);
    s.runs += 1;
    byTrack.set(f.trackingId, s);
    if (now - s.lastLogAt < LOG_INTERVAL_MS) continue;
    s.lastLogAt = now;
    const t = tracks.find((x) => x.trackingId === f.trackingId);
    const photoRoute = !t ? 'no track' : t.isMe ? 'me' : (t.faceLabel ?? 'unrecognized');
    debugLog(
      TAG,
      `#${f.trackingId} photoRoute=${photoRoute} roll=${f.roll.toFixed(0)} yaw=${f.yaw.toFixed(0)}` +
        ` w=${f.box.width.toFixed(2)} | single: ${describe(s.recent[s.recent.length - 1])}` +
        ` | avg${s.recent.length}: ${describe(average(s.recent))}`
    );
  }
  // Forget tracks that are gone
  const live = new Set(tracks.map((t) => t.trackingId));
  for (const id of byTrack.keys()) if (!live.has(id)) byTrack.delete(id);
}
