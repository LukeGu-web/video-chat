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

/** Result message after saving picked photos */
export function albumAddSummary(saved: number, failed: number): string {
  if (saved === 0) return `${failed} 张都没找到清楚的正脸`;
  return failed > 0 ? `添加了 ${saved} 张,${failed} 张没找到清楚的正脸` : `添加了 ${saved} 张`;
}
