import { COCO_ZH } from './cocoLabelsZh';
import {
  OBJECT_APPEAR_WINDOW_MS,
  OBJECT_GONE_MS,
  OBJECT_MIN_SCORE,
} from './perceptionConfig';
import type { ObjectDetection, PerceptionEventDraft } from './types';

export interface ObjectState {
  /** Detector run timestamps inside the appear window */
  runs: number[];
  /** label -> hit timestamps inside the appear window */
  seen: Record<string, number[]>;
  /** label -> lastSeenAt, for labels currently considered in view */
  present: Record<string, number>;
  /** label -> time it appeared (extension of the brief, used for ordering) */
  since: Record<string, number>;
}

export const initialObjectState: ObjectState = { runs: [], seen: {}, present: {}, since: {} };

export function onObjects(
  s: ObjectState,
  detections: ObjectDetection[],
  now: number,
): { state: ObjectState; events: PerceptionEventDraft[] } {
  const inWindow = (t: number) => now - t <= OBJECT_APPEAR_WINDOW_MS;
  const runs = [...s.runs, now].filter(inWindow);

  const hits = new Set<string>();
  for (const d of detections) {
    if (d.score < OBJECT_MIN_SCORE || d.label === 'person' || !(d.label in COCO_ZH)) continue;
    hits.add(d.label);
  }

  const seen: Record<string, number[]> = {};
  for (const [label, times] of Object.entries(s.seen)) {
    const kept = times.filter(inWindow);
    if (kept.length > 0) seen[label] = kept;
  }
  for (const label of hits) seen[label] = [...(seen[label] ?? []), now];

  const present = { ...s.present };
  const since = { ...s.since };
  const events: PerceptionEventDraft[] = [];

  for (const label of hits) {
    if (label in present) {
      present[label] = now;
    } else if (seen[label].length >= 2 && seen[label].length > runs.length / 2) {
      present[label] = now;
      since[label] = now;
      events.push({
        type: 'object-appeared',
        at: now,
        subjectKey: `obj:${label}`,
        objectLabel: label,
      });
    }
  }

  for (const label of Object.keys(present)) {
    if (now - present[label] > OBJECT_GONE_MS) {
      delete present[label];
      delete since[label];
      events.push({
        type: 'object-gone',
        at: now,
        subjectKey: `obj:${label}`,
        objectLabel: label,
      });
    }
  }

  return { state: { runs, seen, present, since }, events };
}

/** Chinese names of labels currently in view, ordered by first appearance */
export function objectsInView(s: ObjectState): string[] {
  return Object.keys(s.present)
    .sort((a, b) => (s.since[a] ?? 0) - (s.since[b] ?? 0))
    .map((label) => COCO_ZH[label])
    .filter(Boolean);
}
