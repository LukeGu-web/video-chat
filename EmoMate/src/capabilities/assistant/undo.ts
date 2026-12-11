// Undo dispatcher: Gmail draft deletion here, every other step goes to the calendar executor.
import type { UndoStep } from './actionLog';
import { executeUndo as executeCalendarUndo } from './calendar/undoExecutor';
import { gmailApi } from './gmail/gmailApi';

/** Returns the new id for recreate steps, otherwise undefined. */
export async function executeUndo(step: UndoStep): Promise<string | undefined> {
  if (step.op === 'deleteDraft') {
    await gmailApi.deleteDraft(step.draftId);
    return undefined;
  }
  return executeCalendarUndo(step);
}
