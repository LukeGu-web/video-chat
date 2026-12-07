/**
 * People memory state: loaded from SQLite, changed by the people screens (user edits)
 * and by memory extraction (via reload()).
 */
import { create } from 'zustand';
import { immer } from 'zustand/middleware/immer';
import {
  ME_ID,
  applyMemoryOps,
  mergePeople,
  migrateProfile,
  type AppliedChanges,
  type MemoryOp,
  type FieldKey,
  type FieldValue,
  type Person,
  type PersonNote,
  type PersonPhoto,
} from '../capabilities/people';
import {
  deleteNote,
  deletePersonRows,
  deletePhotoRow,
  insertNote,
  loadNotes,
  loadPeople,
  insertPhoto,
  loadPhotos,
  movePersonData,
  savePerson,
} from '../capabilities/people/peopleDatabase';
import { canDeletePhoto } from '../capabilities/people/mainAvatars';
import { deletePersonDir, deletePhotoFiles, movePhotoFiles } from '../capabilities/people/personFiles';
import { useMemoryStore } from './memoryStore';
import { debugWarn } from '../utils/debug';

interface PeopleState {
  people: Person[];
  notes: PersonNote[];
  photos: PersonPhoto[];
  /** Bumped on every change so prompt builders can re-read */
  version: number;
}

interface PeopleActions {
  load: () => void;
  reload: () => void;
  setFieldByUser: (personId: string, field: FieldKey, value: FieldValue | null) => void;
  declineField: (personId: string, field: FieldKey) => void;
  addPersonByUser: (name: string, relation: string) => string;
  addNoteByUser: (personId: string, text: string) => void;
  removeNote: (id: number) => void;
  removeAlias: (personId: string, alias: string) => void;
  removePerson: (id: string) => void;
  removePhoto: (id: string) => void;
  mergeInto: (sourceId: string, targetId: string) => void;
  /** Applies AI changes (e.g. from the <profile> tag) with the same protection as extraction */
  applyAiOps: (ops: MemoryOp[]) => Pick<AppliedChanges, 'photos' | 'createdIds'>;
}

function newPersonId(): string {
  return `p${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export const usePeopleStore = create<PeopleState & PeopleActions>()(
  immer((set, get) => {
    const updatePerson = (personId: string, change: (p: Person) => Person) => {
      const person = get().people.find((p) => p.id === personId);
      if (!person) return;
      savePerson(change(person));
      get().reload();
    };

    return {
      people: [],
      notes: [],
      photos: [],
      version: 0,

      load: () => {
        try {
          if (!loadPeople().some((p) => p.id === ME_ID)) {
            // First launch with people memory: move the old MMKV profile into "me" once
            const now = Date.now();
            const { me, notes } = migrateProfile(useMemoryStore.getState().profile, now);
            savePerson(me);
            notes.forEach((text) => insertNote({ personId: ME_ID, text, source: 'ai', createdAt: now }));
            useMemoryStore.getState().updateProfile({ name: undefined, occupation: undefined, tags: [] });
          }
          get().reload();
        } catch (error) {
          debugWarn('peopleStore', 'Failed to load people', error);
        }
      },

      reload: () => {
        const people = loadPeople();
        const notes = loadNotes();
        const photos = loadPhotos();
        set((s) => {
          s.people = people;
          s.notes = notes;
          s.photos = photos;
          s.version += 1;
        });
      },

      setFieldByUser: (personId, field, value) => {
        const now = Date.now();
        updatePerson(personId, (p) => {
          const cleared = value === null || (Array.isArray(value) ? value.length === 0 : !value.trim());
          // Clearing hands the field back to the AI; any other edit locks it
          const entry = cleared
            ? { value: null, source: 'ai' as const, state: 'normal' as const, updatedAt: now }
            : { value, source: 'user' as const, state: 'normal' as const, updatedAt: now };
          return { ...p, fields: { ...p.fields, [field]: entry }, updatedAt: now };
        });
      },

      declineField: (personId, field) => {
        const now = Date.now();
        updatePerson(personId, (p) => ({
          ...p,
          fields: { ...p.fields, [field]: { value: null, source: 'user', state: 'declined', updatedAt: now } },
          updatedAt: now,
        }));
      },

      addPersonByUser: (name, relation) => {
        const now = Date.now();
        const id = newPersonId();
        const entry = (value: string) => ({ value, source: 'user' as const, state: 'normal' as const, updatedAt: now });
        const fields: Person['fields'] = {};
        if (name.trim()) fields.name = entry(name.trim());
        if (relation.trim()) fields.relation = entry(relation.trim());
        savePerson({ id, isMe: false, aliases: [], fields, createdAt: now, updatedAt: now, lastMentionedAt: now });
        get().reload();
        return id;
      },

      addNoteByUser: (personId, text) => {
        if (!text.trim()) return;
        insertNote({ personId, text: text.trim(), source: 'user', createdAt: Date.now() });
        get().reload();
      },

      removeNote: (id) => {
        deleteNote(id);
        get().reload();
      },

      removePerson: (id) => {
        if (id === ME_ID) return;
        deletePersonRows(id);
        deletePersonDir(id);
        get().reload();
      },

      removePhoto: (id) => {
        const photo = get().photos.find((p) => p.id === id);
        // The main user always keeps one avatar, for every caller
        if (!photo || !canDeletePhoto(photo, get().photos)) return;
        deletePhotoRow(id);
        deletePhotoFiles(photo);
        get().reload();
      },

      applyAiOps: (ops) => {
        if (ops.length === 0) return { photos: [], createdIds: {} };
        const { people, notes } = get();
        const changes = applyMemoryOps(people, notes, ops, Date.now(), newPersonId);
        if (changes.people.length > 0 || changes.notes.length > 0) {
          changes.people.forEach(savePerson);
          changes.notes.forEach(insertNote);
          get().reload();
        }
        // Photos need file IO, so the caller attaches them
        return { photos: changes.photos, createdIds: changes.createdIds };
      },

      removeAlias: (personId, alias) =>
        updatePerson(personId, (p) => ({ ...p, aliases: p.aliases.filter((a) => a !== alias), updatedAt: Date.now() })),

      mergeInto: (sourceId, targetId) => {
        if (sourceId === ME_ID || sourceId === targetId) return;
        const { people, photos } = get();
        const source = people.find((p) => p.id === sourceId);
        const target = people.find((p) => p.id === targetId);
        if (!source || !target) return;
        savePerson(mergePeople(target, source, Date.now()));
        movePersonData(sourceId, targetId);
        // Keep the photo files with their new owner so deleting a person deletes its photos
        photos
          .filter((ph) => ph.personId === sourceId)
          .forEach((ph) => insertPhoto(movePhotoFiles(ph, targetId)));
        deletePersonRows(sourceId);
        deletePersonDir(sourceId);
        get().reload();
      },
    };
  })
);
