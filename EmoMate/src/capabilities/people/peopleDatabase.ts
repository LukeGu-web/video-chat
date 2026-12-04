/**
 * SQLite storage for people, their notes and avatar photos (same database as episodes and facts).
 */
import { getDatabase } from '../../store/memoryDatabase';
import type { Person, PersonNote, PersonPhoto } from './types';
import { toCurrentDocumentUri } from '../../utils/fileSystemHelpers';

let schemaReady = false;

function db() {
  const database = getDatabase();
  if (!schemaReady) {
    database.execSync(`
      CREATE TABLE IF NOT EXISTS people (
        id                TEXT PRIMARY KEY,
        is_me             INTEGER NOT NULL DEFAULT 0,
        aliases           TEXT NOT NULL DEFAULT '[]',
        fields            TEXT NOT NULL DEFAULT '{}',
        created_at        INTEGER NOT NULL,
        updated_at        INTEGER NOT NULL,
        last_mentioned_at INTEGER
      );
      CREATE TABLE IF NOT EXISTS person_notes (
        id         INTEGER PRIMARY KEY AUTOINCREMENT,
        person_id  TEXT NOT NULL,
        text       TEXT NOT NULL,
        source     TEXT NOT NULL DEFAULT 'ai',
        created_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS person_photos (
        id               TEXT PRIMARY KEY,
        person_id        TEXT NOT NULL,
        uri              TEXT NOT NULL,
        face_uris        TEXT NOT NULL DEFAULT '[]',
        single_face      INTEGER NOT NULL DEFAULT 0,
        source_moment_id TEXT,
        created_at       INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_person_notes_person ON person_notes(person_id);
      CREATE INDEX IF NOT EXISTS idx_person_photos_person ON person_photos(person_id);
    `);
    schemaReady = true;
  }
  return database;
}

function parseJSON<T>(raw: string | null, fallback: T): T {
  try {
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

type PersonRow = {
  id: string;
  is_me: number;
  aliases: string;
  fields: string;
  created_at: number;
  updated_at: number;
  last_mentioned_at: number | null;
};

export function loadPeople(): Person[] {
  return db()
    .getAllSync<PersonRow>('SELECT * FROM people ORDER BY updated_at DESC')
    .map((r) => ({
      id: r.id,
      isMe: r.is_me === 1,
      aliases: parseJSON<string[]>(r.aliases, []),
      fields: parseJSON<Person['fields']>(r.fields, {}),
      createdAt: r.created_at,
      updatedAt: r.updated_at,
      lastMentionedAt: r.last_mentioned_at,
    }));
}

export function savePerson(p: Person): void {
  db().runSync(
    `INSERT OR REPLACE INTO people (id, is_me, aliases, fields, created_at, updated_at, last_mentioned_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [p.id, p.isMe ? 1 : 0, JSON.stringify(p.aliases), JSON.stringify(p.fields), p.createdAt, p.updatedAt, p.lastMentionedAt]
  );
}

export function deletePersonRows(id: string): void {
  const database = db();
  database.runSync('DELETE FROM person_notes WHERE person_id = ?', [id]);
  database.runSync('DELETE FROM person_photos WHERE person_id = ?', [id]);
  database.runSync('DELETE FROM people WHERE id = ?', [id]);
}

type NoteRow = { id: number; person_id: string; text: string; source: string; created_at: number };

export function loadNotes(): PersonNote[] {
  return db()
    .getAllSync<NoteRow>('SELECT * FROM person_notes ORDER BY created_at DESC')
    .map((r) => ({
      id: r.id,
      personId: r.person_id,
      text: r.text,
      source: r.source === 'user' ? 'user' : 'ai',
      createdAt: r.created_at,
    }));
}

export function insertNote(n: Omit<PersonNote, 'id'>): void {
  db().runSync('INSERT INTO person_notes (person_id, text, source, created_at) VALUES (?, ?, ?, ?)', [
    n.personId,
    n.text,
    n.source,
    n.createdAt,
  ]);
}

export function deleteNote(id: number): void {
  db().runSync('DELETE FROM person_notes WHERE id = ?', [id]);
}

/** Moves notes and photo rows from one person to another (used by merge) */
export function movePersonData(fromId: string, toId: string): void {
  const database = db();
  database.runSync('UPDATE person_notes SET person_id = ? WHERE person_id = ?', [toId, fromId]);
  database.runSync('UPDATE person_photos SET person_id = ? WHERE person_id = ?', [toId, fromId]);
}

type PhotoRow = {
  id: string;
  person_id: string;
  uri: string;
  face_uris: string;
  single_face: number;
  source_moment_id: string | null;
  created_at: number;
};

export function loadPhotos(): PersonPhoto[] {
  return db()
    .getAllSync<PhotoRow>('SELECT * FROM person_photos ORDER BY created_at DESC')
    .map((r) => ({
      id: r.id,
      personId: r.person_id,
      uri: toCurrentDocumentUri(r.uri),
      faceUris: parseJSON<string[]>(r.face_uris, []).map(toCurrentDocumentUri),
      singleFace: r.single_face === 1,
      sourceMomentId: r.source_moment_id,
      createdAt: r.created_at,
    }));
}

export function insertPhoto(p: PersonPhoto): void {
  db().runSync(
    `INSERT OR REPLACE INTO person_photos (id, person_id, uri, face_uris, single_face, source_moment_id, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [p.id, p.personId, p.uri, JSON.stringify(p.faceUris), p.singleFace ? 1 : 0, p.sourceMomentId, p.createdAt]
  );
}

export function deletePhotoRow(id: string): void {
  db().runSync('DELETE FROM person_photos WHERE id = ?', [id]);
}
