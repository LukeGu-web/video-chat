/**
 * Deletes the files the app wrote under the Documents directory:
 * person avatar photos, observation photos, the TTS audio cache and leftover TTS temp files.
 */
import { Directory, Paths } from 'expo-file-system';

const DATA_DIRECTORIES = ['people', 'observations', 'tts_cache'];
const TEMP_FILE_PREFIX = 'fishaudio_';

export async function clearAppFiles(): Promise<void> {
  const failures: unknown[] = [];

  for (const name of DATA_DIRECTORIES) {
    try {
      const dir = new Directory(Paths.document, name);
      if (dir.exists) dir.delete();
    } catch (error) {
      failures.push(error);
    }
  }

  try {
    for (const entry of new Directory(Paths.document).list()) {
      if (!entry.name.startsWith(TEMP_FILE_PREFIX)) continue;
      try {
        entry.delete();
      } catch (error) {
        failures.push(error);
      }
    }
  } catch (error) {
    failures.push(error);
  }

  if (failures.length > 0) throw failures[0];
}
