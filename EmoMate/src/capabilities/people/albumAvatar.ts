/**
 * Adding avatars from the photo library: how many may be picked, and what to tell the user.
 * Spec: docs/superpowers/specs/2026-12-04-album-avatar-design.md
 */
import { MAX_PHOTOS_PER_PERSON } from './peopleConfig';

export const ALBUM_FULL_MESSAGE = `已满 ${MAX_PHOTOS_PER_PERSON} 张,长按删除一张再添加`;

/** Photos that may still be picked for a person who has `photoCount` */
export function albumPickLimit(photoCount: number): number {
  return Math.max(0, MAX_PHOTOS_PER_PERSON - photoCount);
}

/** Message after saving a cropped library photo */
export function albumAddMessage(saved: boolean): string {
  return saved ? '添加好了' : '框里没找到清楚的正脸,换一张或把脸框大一点';
}
