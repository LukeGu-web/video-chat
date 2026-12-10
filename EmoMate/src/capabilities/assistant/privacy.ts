/**
 * Private reads (calendar, reminders) may only be spoken in detail when nobody else can overhear.
 * null = no fresh frame (camera off or stale): nobody is known to be there, so sharing is allowed.
 * Any face that is not the user (stranger, other recognized person, user not yet bound) blocks it.
 */
export function canSharePrivate(faces: { isMe: boolean }[] | null): boolean {
  if (faces === null) return true;
  return faces.every((f) => f.isMe);
}
