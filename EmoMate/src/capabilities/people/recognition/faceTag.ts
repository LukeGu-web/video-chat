/**
 * `X.face=fN` in the <profile> tag: the user said who the face fN in the prompt is
 * (confirming, correcting or introducing). Resolves which person gets which face.
 * `me.face=fN` (the main user) counts only for the face of the first-meeting block, so
 * someone else saying "this is me" cannot make themselves the main user.
 */
import { ME_ID } from '../types';

export interface FaceAssignment {
  personId: string;
  label: string;
}

const ENTRY = /^([^.\s=+]+)\.(face|photo)\s*=\s*(\S+)\s*$/;
const NEW_PERSON = /^new\d*$/;

/**
 * @param createdIds temp ids from this reply (new, new2) -> real person ids
 * @param knownLabels face labels that were in this turn's prompt
 * @param strangerLabels the prompt's labels of unknown faces
 * @param firstMeetLabel the face of this turn's first-meeting block (null without one)
 */
export function resolveFaceTags(
  entries: string[],
  createdIds: Record<string, string>,
  knownLabels: string[],
  strangerLabels: string[],
  firstMeetLabel: string | null
): FaceAssignment[] {
  const out: FaceAssignment[] = [];
  const withFace = new Set<string>();
  const photoMarked: string[] = [];
  const resolveId = (id: string) => (NEW_PERSON.test(id) ? createdIds[id] : id);
  const add = (personId: string | undefined, label: string) => {
    if (!personId || !knownLabels.includes(label) || out.some((a) => a.label === label)) return;
    out.push({ personId, label });
  };

  for (const raw of entries) {
    const match = raw.trim().match(ENTRY);
    if (!match) continue;
    const [, id, kind, value] = match;
    if (kind === 'face') {
      withFace.add(id);
      // The main user's face is accepted only from the first-meeting block, and that face
      // (not offered as a person) goes to nobody else
      if (resolveId(id) === ME_ID) {
        if (value === firstMeetLabel && !out.some((a) => a.label === value)) out.push({ personId: ME_ID, label: value });
        continue;
      }
      if (value === firstMeetLabel) continue;
      add(resolveId(id), value);
    } else if (NEW_PERSON.test(id)) {
      photoMarked.push(id);
    }
  }
  // "new.photo=1" with exactly one stranger in view: that stranger is the new person
  const strangers = strangerLabels.filter((l) => l !== firstMeetLabel);
  if (strangers.length === 1) {
    for (const id of photoMarked) if (!withFace.has(id)) add(resolveId(id), strangers[0]);
  }
  return out;
}

/** The person got a face crop, so this turn's photo is not attached to them */
export function photoOverridden(assignments: FaceAssignment[], personId: string): boolean {
  return assignments.some((a) => a.personId === personId);
}
