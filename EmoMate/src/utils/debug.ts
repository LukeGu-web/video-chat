import Constants from 'expo-constants';

/**
 * Debug utilities for EmoMate.
 *
 * Debug mode is on when the app was started with SHOW_TEST_COMPONENTS=true.
 * DEBUG_TAGS (comma separated) limits debugLog / debugWarn to the listed tags;
 * without it every tag is printed except the noisy ones in DEFAULT_MUTED_TAGS.
 * debugError ignores the tag filter so failures are never hidden.
 */

/** Tags that are silent unless DEBUG_TAGS lists them */
export const DEFAULT_MUTED_TAGS = ['FrameRec'];

export const isDebugMode = (): boolean => {
  const showTestComponents = Constants.expoConfig?.extra?.showTestComponents;
  return showTestComponents === true;
};

/** Parses DEBUG_TAGS; null means "no filter". Takes unknown: the value comes from the Expo manifest */
export function parseDebugTags(raw: unknown): string[] | null {
  if (typeof raw !== 'string' || raw.length === 0) return null;
  const tags = raw
    .split(',')
    .map((t) => t.trim())
    .filter((t) => t.length > 0);
  return tags.length > 0 ? tags : null;
}

export function shouldLogTag(tag: string, tags: string[] | null): boolean {
  if (tags === null) return !DEFAULT_MUTED_TAGS.includes(tag);
  return tags.includes(tag);
}

const configuredTags = parseDebugTags(Constants.expoConfig?.extra?.debugTags);

function format(component: string, message: string): string {
  return `[${new Date().toISOString()}] [${component}] ${message}`;
}

/** Logs only in debug mode, and only for tags that pass the DEBUG_TAGS filter */
export const debugLog = (component: string, message: string, data?: any) => {
  if (!isDebugMode() || !shouldLogTag(component, configuredTags)) return;
  if (data) console.log(format(component, message), data);
  else console.log(format(component, message));
};

/** Logs an error in debug mode (not affected by DEBUG_TAGS) */
export const debugError = (component: string, message: string, error?: any) => {
  if (!isDebugMode()) return;
  if (error) console.error(format(component, `ERROR: ${message}`), error);
  else console.error(format(component, `ERROR: ${message}`));
};

/** Logs a warning in debug mode, filtered by DEBUG_TAGS like debugLog */
export const debugWarn = (component: string, message: string, data?: any) => {
  if (!isDebugMode() || !shouldLogTag(component, configuredTags)) return;
  if (data) console.warn(format(component, `WARNING: ${message}`), data);
  else console.warn(format(component, `WARNING: ${message}`));
};
