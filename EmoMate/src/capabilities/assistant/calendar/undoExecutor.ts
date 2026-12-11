// Maps an UndoStep to calendarApi calls. Throws when the target is gone.
import type { UndoStep } from '../actionLog';
import { calendarApi } from './calendarApi';

const toEventFields = (f: Extract<UndoStep, { op: 'restoreEvent' }>['fields']) => ({
  ...f,
  start: new Date(f.start),
  end: new Date(f.end),
});

/** Returns the new id for recreate steps, otherwise undefined. */
export async function executeUndo(step: UndoStep): Promise<string | undefined> {
  switch (step.op) {
    case 'deleteEvent':
      await calendarApi.deleteEvent(step.id);
      return undefined;
    case 'restoreEvent':
      await calendarApi.updateEvent(
        step.id,
        step.occurrenceStart ? new Date(step.occurrenceStart) : null,
        toEventFields(step.fields)
      );
      return undefined;
    case 'recreateEvent':
      return calendarApi.createEvent(step.calendarId, toEventFields(step.fields));
    case 'deleteReminder':
      await calendarApi.deleteReminder(step.id);
      return undefined;
    case 'uncompleteReminder':
      await calendarApi.setReminderCompleted(step.id, false);
      return undefined;
    case 'recreateReminder':
      return calendarApi.createReminder(step.listId, {
        ...step.fields,
        due: step.fields.due ? new Date(step.fields.due) : null,
      });
  }
}
