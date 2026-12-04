/**
 * People memory: the main user ("me") and the people around them.
 */

export type FieldKey =
  | 'name'
  | 'gender'
  | 'age'
  | 'birthday'
  | 'city'
  | 'occupation'
  | 'maritalStatus'
  | 'likes'
  | 'dislikes'
  | 'relation';

export type FieldValue = string | string[];

export interface FieldEntry {
  value: FieldValue | null;
  /** 'user' = corrected on the people screen; the AI never overwrites it */
  source: 'ai' | 'user';
  /** 'declined' = the user does not want to share; the AI neither fills nor asks */
  state: 'normal' | 'declined';
  updatedAt: number;
}

export interface Person {
  id: string;
  isMe: boolean;
  aliases: string[];
  fields: Partial<Record<FieldKey, FieldEntry>>;
  createdAt: number;
  updatedAt: number;
  lastMentionedAt: number | null;
}

export interface PersonNote {
  id: number;
  personId: string;
  text: string;
  source: 'ai' | 'user';
  createdAt: number;
}

export interface PersonPhoto {
  id: string;
  personId: string;
  uri: string;
  /** Crops of every clear face in the photo */
  faceUris: string[];
  /** Only one clear face, so it is certainly this person */
  singleFace: boolean;
  sourceMomentId: string | null;
  createdAt: number;
  /** 'auto': saved by the character after recognizing this person */
  source?: 'auto';
}

export const ME_ID = 'me';
