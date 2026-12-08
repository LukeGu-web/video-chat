/**
 * `X.face=fN` in the <profile> tag: the user said who the face fN in the prompt is
 * (confirming, correcting or introducing). Resolves which person gets which face.
 * `me.face=fN` (the main user) is always ignored: the main user is set up only by the
 * background first-meeting avatar, so someone saying "this is me" cannot become the main user.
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
 */
export function resolveFaceTags(
  entries: string[],
  createdIds: Record<string, string>,
  knownLabels: string[],
  strangerLabels: string[]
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
      // The main user's face never comes from a reply
      if (resolveId(id) === ME_ID) continue;
      add(resolveId(id), value);
    } else if (NEW_PERSON.test(id)) {
      photoMarked.push(id);
    }
  }
  // "new.photo=1" with exactly one stranger in view: that stranger is the new person
  if (strangerLabels.length === 1) {
    for (const id of photoMarked) if (!withFace.has(id)) add(resolveId(id), strangerLabels[0]);
  }
  return out;
}

/** The person got a face crop, so this turn's photo is not attached to them */
export function photoOverridden(assignments: FaceAssignment[], personId: string): boolean {
  return assignments.some((a) => a.personId === personId);
}
